"""Read public YouTube channel metadata and Atom feeds without a browser or AI."""

import json
import re
import time
import unicodedata
import uuid
from datetime import datetime
from html.parser import HTMLParser
from http.client import HTTPException
from urllib.error import HTTPError, URLError
from urllib.parse import quote, unquote, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from xml.etree.ElementTree import ParseError

from defusedxml import ElementTree
from defusedxml.common import DefusedXmlException

INTERVAL = 15 * 60
YOUTUBE = "https://www.youtube.com"
CHANNEL = re.compile(r"UC[A-Za-z0-9_-]{22}")
VIDEO = re.compile(r"[A-Za-z0-9_-]{11}")
BAD_INPUT = "กรอกลิงก์ช่อง YouTube, @ชื่อช่อง หรือ Channel ID ที่ขึ้นต้นด้วย UC"


def now():
    return int(time.time())


def migrate(db):
    # Existing subscriptions and previously collected links stay intact.
    fields = {
        "handle": "TEXT DEFAULT ''",
        "name": "TEXT DEFAULT ''",
        "stage": "TEXT DEFAULT ''",
        "http": "INTEGER",
        "success": "INTEGER DEFAULT 0",
        "entries": "INTEGER",
        "added": "INTEGER",
        "next_check": "INTEGER DEFAULT 0",
        "generation": "TEXT DEFAULT ''",
    }
    existing = {r[1] for r in db.execute("PRAGMA table_info(feeds)")}
    for name, definition in fields.items():
        if name not in existing:
            db.execute(f"ALTER TABLE feeds ADD COLUMN {name} {definition}")
    if "published" not in {r[1] for r in db.execute("PRAGMA table_info(inbox)")}:
        db.execute("ALTER TABLE inbox ADD COLUMN published INTEGER")


def normalize(value):
    value = value.strip()
    if not value or len(value) > 1024:
        raise ValueError(BAD_INPUT)
    if CHANNEL.fullmatch(value):
        return value
    if not value.startswith("@"):
        url = urlsplit(value if "://" in value else "https://" + value)
        if url.scheme not in ("http", "https") or url.netloc.lower() not in (
            "www.youtube.com",
            "youtube.com",
            "m.youtube.com",
        ):
            raise ValueError(BAD_INPUT)
        path = unquote(url.path).strip("/").split("/")
        if len(path) > 1 and path[-1] in (
            "featured",
            "videos",
            "streams",
            "shorts",
            "playlists",
            "about",
            "community",
            "posts",
        ):
            path.pop()
        if len(path) == 2 and path[0] == "channel" and CHANNEL.fullmatch(path[1]):
            return path[1]
        if len(path) != 1:
            raise ValueError(BAD_INPUT)
        value = path[0]
    value = unicodedata.normalize("NFC", value)
    if (
        not value.startswith("@")
        or not 1 <= len(value[1:]) <= 100
        or any(c not in "._-·" and unicodedata.category(c)[0] not in "LMN" for c in value[1:])
    ):
        raise ValueError(BAD_INPUT)
    return value.lower()


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def download(path, limit):
    # Only paths constructed here are used. Never fetch a URL supplied by a user or a page.
    request = Request(
        YOUTUBE + path,
        headers={
            "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
            "Accept-Language": "th,en;q=0.5",
        },
    )
    with build_opener(NoRedirect).open(request, timeout=12) as response:
        if response.status != 200:
            raise ValueError(f"YouTube ส่งสถานะ HTTP {response.status}")
        return response.read(limit)


class ChannelPage(HTMLParser):
    channel = ""
    title = ""

    def handle_starttag(self, tag, attrs):
        props = dict(attrs)
        if tag == "meta" and props.get("property") == "og:title":
            self.title = (props.get("content") or "")[:200]
        if (
            tag == "link"
            and props.get("rel") == "canonical"
            or tag == "meta"
            and props.get("property") == "og:url"
        ):
            match = re.fullmatch(
                r"https://(?:www\.)?youtube\.com/channel/(UC[A-Za-z0-9_-]{22})/?",
                props.get("href") or props.get("content") or "",
            )
            if match:
                self.channel = match[1]


def resolve(handle):
    html = download("/" + quote(handle, safe="@"), 5_000_000).decode("utf-8", "replace")
    page = ChannelPage()
    # YouTube may stream canonical metadata after the closing head tag.
    page.feed(html)
    if not page.channel:
        raise ValueError("ไม่พบ Channel ID ในหน้าช่อง ลองตรวจชื่อช่องหรือใช้ลิงก์ /channel/UC…")
    return page.channel, page.title


def read_feed(data, channel=None):
    root = ElementTree.fromstring(data)
    if root.tag != "{http://www.w3.org/2005/Atom}feed":
        raise ValueError("ข้อมูลที่ได้รับไม่ใช่ฟีด YouTube Atom")
    if channel and root.findtext("{*}channelId") not in (channel, channel[2:]):
        raise ValueError("รหัสช่องในฟีดไม่ตรงกับช่องที่ติดตาม")
    items = []
    for entry in root.findall("{*}entry"):
        vid = entry.findtext("{*}videoId") or ""
        if not VIDEO.fullmatch(vid):
            raise ValueError("ฟีดมีรหัสวิดีโอที่อ่านไม่ได้")
        info = entry.findtext("{*}published") or ""
        try:
            published = int(datetime.fromisoformat(info.replace("Z", "+00:00")).timestamp())
        except (ValueError, OverflowError, OSError):
            published = None
        items.append((vid, (entry.findtext("{*}title") or vid)[:500], published))
    return (root.findtext("{*}title") or "")[:200], items


def parse(data):
    return [(vid, title) for vid, title, _ in read_feed(data)[1]]


def read_uploads(data, channel):
    return [(vid, title, None) for vid, title, _ in upload_links(data, channel)[:15]]


def upload_links(data, channel):
    """Read only the verified channel's uploads list, never recommendations or scripts."""
    page = data.decode("utf-8")
    marker = re.search(r'(?:var\s+ytInitialData|window\["ytInitialData"\])\s*=\s*', page)
    if not marker:
        raise ValueError("ไม่พบรายการอัปโหลด")
    try:
        payload, _ = json.JSONDecoder().raw_decode(page, marker.end())
        header = payload["header"]["playlistHeaderRenderer"]
        if (
            header["playlistId"] != "UU" + channel[2:]
            or header["ownerEndpoint"]["browseEndpoint"]["browseId"] != channel
        ):
            raise ValueError("รายการอัปโหลดไม่ตรงกับช่องที่ติดตาม")
        tabs = payload["contents"]["twoColumnBrowseResultsRenderer"]["tabs"]
        sections = tabs[0]["tabRenderer"]["content"]["sectionListRenderer"]["contents"]
        rows = sections[0]["itemSectionRenderer"]["contents"]
        if rows and "richGridRenderer" in rows[0]:
            grid = rows[0]["richGridRenderer"]["contents"]
            rows = [r["richItemRenderer"]["content"] for r in grid if "richItemRenderer" in r]
        items = {}
        for row in rows:
            if "continuationItemRenderer" in row:
                break
            short = "shortsLockupViewModel" in row
            if short:
                video = row["shortsLockupViewModel"]
                command = video["onTap"]["innertubeCommand"]
                url = command["commandMetadata"]["webCommandMetadata"]["url"]
                match = re.fullmatch(r"/shorts/([A-Za-z0-9_-]{11})(?:\?.*)?", url)
                if not match:
                    raise ValueError("ลิงก์ Shorts ไม่ถูกต้อง")
                vid = match[1]
                title = video["overlayMetadata"]["primaryText"]["content"]
            elif "lockupViewModel" in row:
                video = row["lockupViewModel"]
                if video["contentType"] != "LOCKUP_CONTENT_TYPE_VIDEO":
                    continue
                vid = video["contentId"]
                title = video["metadata"]["lockupMetadataViewModel"]["title"]["content"]
            else:
                continue
            if not VIDEO.fullmatch(vid) or not isinstance(title, str) or not title.strip():
                raise ValueError("ข้อมูลวิดีโอไม่ครบ")
            items[vid] = (vid, title[:500], short)
            if len(items) == 100:
                break
    except (KeyError, IndexError, TypeError, RecursionError) as exc:
        raise ValueError("รูปแบบรายการอัปโหลดไม่ถูกต้อง") from exc
    if not items:
        raise ValueError("ไม่พบวิดีโอในรายการอัปโหลด")
    return list(items.values())


def manage(engine, op, value):
    key = normalize(value)
    with engine.db() as db:
        row = db.execute("SELECT channel FROM feeds WHERE channel=? OR handle=?", (key, key)).fetchone()
        if op == "add":
            if row:
                return {"ok": True, "duplicate": True, "channel": row[0]}
            db.execute(
                "INSERT INTO feeds(channel,handle,generation) VALUES(?,?,?)",
                (key, key if key.startswith("@") else "", uuid.uuid4().hex),
            )
        elif not row:
            raise ValueError("ไม่พบช่องที่ติดตาม")
        elif op == "remove":
            if db.execute(
                """SELECT 1 FROM inbox i JOIN downloads d ON d.video=i.id
                       JOIN jobs j ON j.id=d.job WHERE i.channel=? AND j.state IN ('QUEUED','RUNNING')""",
                (row[0],),
            ).fetchone():
                raise ValueError("รอให้ดาวน์โหลดเสร็จหรือยกเลิกงานของช่องนี้ก่อนเลิกติดตาม")
            db.execute("DELETE FROM feeds WHERE channel=?", (row[0],))
            db.execute("DELETE FROM inbox WHERE channel=?", (row[0],))
        elif op == "check":
            db.execute("UPDATE feeds SET next_check=0 WHERE channel=?", (row[0],))
        else:
            raise ValueError("ไม่รองรับคำสั่งนี้")
    engine.feed_wake.set()
    return {"ok": True, "channel": key}


def poll(engine, channel):
    with engine.db() as db:
        row = db.execute("SELECT * FROM feeds WHERE channel=?", (channel,)).fetchone()
        if not row:
            return
        engine.current_feed = channel
    target = channel
    name = row["name"]
    stage = "resolve" if channel.startswith("@") else "fetch"
    status = None
    entries = []
    error = ""
    try:
        if stage == "resolve":
            target, name = resolve(channel)
        stage = "fetch"
        xml = download("/feeds/videos.xml?channel_id=" + target, 2_000_000)
        status = 200
        stage = "parse"
        title, entries = read_feed(xml, target)
        name = title or name
        stage = "ok"
    except HTTPError as exc:
        status = exc.code
        message = {
            404: "ไม่พบช่องหรือฟีดสาธารณะ ตรวจสอบลิงก์ช่อง",
            429: "YouTube จำกัดการตรวจชั่วคราว รอตรวจรอบถัดไป",
            403: "YouTube ปฏิเสธการเข้าถึงฟีดหรือหน้าช่อง",
        }.get(status, "YouTube ไม่สามารถให้ข้อมูลได้ในขณะนี้")
        error = f"{message} (HTTP {status})"
        exc.close()
        if stage == "fetch" and status in (500, 502, 503, 504) and CHANNEL.fullmatch(target):
            # Try the public uploads page once. Keep the original RSS status for diagnostics.
            try:
                page = download("/playlist?list=UU" + target[2:], 5_000_000)
                entries = read_uploads(page, target)
            except HTTPError as fallback:
                error += f" · รายการอัปโหลดตอบ HTTP {fallback.code}"
                fallback.close()
            except (OSError, HTTPException, ValueError):
                error += " · อ่านรายการอัปโหลดสำรองไม่ได้"
            else:
                stage = "uploads"
                error = ""
    except (URLError, OSError, HTTPException):
        error = "เชื่อมต่อ YouTube ไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตหรือรอลองใหม่"
    except (ParseError, DefusedXmlException):
        error = "อ่าน XML ไม่สำเร็จ ฟีดอาจไม่สมบูรณ์"
    except ValueError as exc:
        error = str(exc)[:200]
    checked = now()
    with engine.db() as db:
        engine.current_feed = None
        # A user may remove and re-add the same channel during network I/O.
        if not db.execute(
            "SELECT 1 FROM feeds WHERE channel=? AND generation=?", (channel, row["generation"])
        ).fetchone():
            return
        if target != channel and db.execute("SELECT 1 FROM feeds WHERE channel=?", (target,)).fetchone():
            db.execute("DELETE FROM feeds WHERE channel=?", (channel,))
            db.execute("UPDATE feeds SET handle=? WHERE channel=?", (channel, target))
            channel = target
        added = 0
        if not error:
            for vid, title, published in entries:
                added += db.execute(
                    "INSERT OR IGNORE INTO inbox(id,channel,title,ts,published) VALUES(?,?,?,?,?)",
                    (vid, target, title, checked, published),
                ).rowcount
                if published is not None:
                    db.execute(
                        "UPDATE inbox SET published=? WHERE id=? AND channel=? AND published IS NULL",
                        (published, vid, target),
                    )
        db.execute(
            """UPDATE feeds SET channel=?,name=coalesce(nullif(?,''),name),last=?,next_check=?,
                  stage=?,http=?,entries=?,added=?,error=?,success=CASE WHEN ? IN ('ok','uploads') THEN ? ELSE success END
                  WHERE channel=?""",
            (
                target,
                name,
                checked,
                checked + INTERVAL,
                stage,
                status,
                None if error else len(entries),
                None if error else added,
                error,
                stage,
                checked,
                channel,
            ),
        )

    if added:
        engine.metadata_wake.set()


def monitor(engine):
    while not engine.halt.is_set():
        engine.feed_wake.clear()
        with engine.db() as db:
            row = db.execute(
                "SELECT channel,next_check FROM feeds ORDER BY next_check,rowid LIMIT 1"
            ).fetchone()
        delay = row["next_check"] - now() if row else INTERVAL
        if delay > 0:
            engine.feed_wake.wait(min(delay, 60))
        else:
            with engine.activity() as allowed:
                if allowed:
                    poll(engine, row["channel"])
                else:
                    engine.feed_wake.wait(60)
