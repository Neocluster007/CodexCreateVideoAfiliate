"""Confirm YouTube releases from public channel/video pages without opening an uploader."""

import json
import logging
import re
import threading
import time
import unicodedata
from datetime import datetime
from http.client import HTTPException
from urllib.parse import parse_qs, urlsplit

from . import feeds

RETRY = (60, 300, 900, 3600, 10800)
PLAYER = re.compile(r'(?:var\s+ytInitialPlayerResponse|window\["ytInitialPlayerResponse"\])\s*=\s*')
NETWORK_ERRORS = (
    OSError,
    HTTPException,
    ValueError,
    TypeError,
    KeyError,
    IndexError,
    RecursionError,
    OverflowError,
    AttributeError,
)


def video_id(url):
    try:
        parts = urlsplit(url)
    except ValueError:
        return ""
    if parts.scheme != "https":
        return ""
    vid = ""
    if parts.netloc == "youtu.be":
        vid = parts.path[1:]
    elif parts.netloc in ("youtube.com", "www.youtube.com", "m.youtube.com"):
        if parts.path == "/watch":
            ids = parse_qs(parts.query).get("v", [])
            if len(ids) == 1:
                vid = ids[0]
        elif parts.path.startswith("/shorts/"):
            vid = parts.path[8:]
    return vid if feeds.VIDEO.fullmatch(vid) else ""


def normalized(title):
    return unicodedata.normalize("NFC", " ".join(title.split()))


def public_time(data, row, vid):
    page = data.decode("utf-8")
    marker = PLAYER.search(page)
    if not marker:
        return None
    player, _ = json.JSONDecoder().raw_decode(page, marker.end())
    details = player["videoDetails"]
    meta = player["microformat"]["playerMicroformatRenderer"]
    if (
        player["playabilityStatus"]["status"] != "OK"
        or details["videoId"] != vid
        or details["channelId"] != row["handle"]
        or normalized(details["title"]) != normalized(row["title"])
        or details["isPrivate"] is not False
        or meta["isUnlisted"] is not False
        or details.get("isUpcoming")
        or details.get("isLiveContent")
    ):
        return None
    stamp = datetime.fromisoformat(meta["publishDate"].replace("Z", "+00:00"))
    if not stamp.tzinfo:
        return None
    published = int(stamp.timestamp())
    # Older records have no Studio ID. They need both a unique title and a close publication time.
    window = 86400 if row["youtube_url"] else 1800
    if row["started"] - 120 <= published <= min(row["started"] + window, int(time.time()) + 60):
        return published
    return None


def lookup(row, channels):
    channel = row["handle"]
    if not feeds.CHANNEL.fullmatch(channel) or not row["started"]:
        return None
    if row["youtube_url"]:
        vid = video_id(row["youtube_url"])
        if not vid:
            return None
        short = "/shorts/" in row["youtube_url"]
    else:
        if channel not in channels:
            channels[channel] = []
            channels[channel] = feeds.upload_links(
                feeds.download("/playlist?list=UU" + channel[2:], 6_000_000), channel
            )
        matches = [
            (v, short)
            for v, title, short in channels[channel]
            if normalized(title) == normalized(row["title"])
        ]
        if len(matches) != 1:
            return None
        vid, short = matches[0]
    for path in ("/watch?v=" + vid, "/shorts/" + vid):
        try:
            published = public_time(feeds.download(path, 6_000_000), row, vid)
        except NETWORK_ERRORS:
            continue
        if published:
            return feeds.YOUTUBE + ("/shorts/" if short else "/watch?v=") + vid, published
    return None


class Verifier:
    def __init__(self, engine):
        self.engine = engine
        self.lock = threading.Lock()
        self.stop = threading.Event()
        self.thread = None

    def check(self, uid=0, *, automatic=False):
        if not self.lock.acquire(blocking=False):
            raise ValueError("กำลังตรวจผล YouTube อยู่ โปรดรอสักครู่")
        try:
            with self.engine.db() as db:
                rows = db.execute(
                    """SELECT u.*,
                    (SELECT max(ts) FROM upload_events WHERE upload=u.id AND (state='PUBLISHING'
                    OR (u.mode='MANUAL' AND u.youtube_url!='' AND state='ATTACHED'))) AS started
                    FROM uploads u WHERE u.platform='youtube'
                    AND (u.state IN ('CHECK','UPLOADED') OR (u.state='PUBLISHED' AND u.url=''))
                    AND (?=0 OR u.id=?)
                    AND (?=0 OR (u.youtube_due<=? AND u.youtube_attempts<=? AND u.mode='AUTO'))
                    AND started IS NOT NULL
                    ORDER BY u.youtube_due,u.id DESC LIMIT 25""",
                    (uid, uid, automatic, int(time.time()), len(RETRY)),
                ).fetchall()
            channels = {}
            confirmed = 0
            for row in rows:
                if self.stop.is_set():
                    break
                try:
                    result = lookup(row, channels)
                except NETWORK_ERRORS:
                    result = None
                if self.stop.is_set():
                    break
                with self.engine.db() as db:
                    db.execute("BEGIN IMMEDIATE")
                    current = db.execute(
                        "SELECT state,url,youtube_url FROM uploads WHERE id=?", (row["id"],)
                    ).fetchone()
                    if not current or tuple(current) != (row["state"], row["url"], row["youtube_url"]):
                        continue
                    if result and not any(
                        video_id(r[0]) == video_id(result[0])
                        for r in db.execute(
                            "SELECT url FROM uploads WHERE id<>? AND platform='youtube' AND url!=''",
                            (row["id"],),
                        )
                    ):
                        db.execute(
                            """UPDATE uploads SET state='PUBLISHED',url=?,published=?,updated=?,
                        detail='ยืนยันคลิปสาธารณะจากช่องและเวลาเผยแพร่บน YouTube แล้ว' WHERE id=?""",
                            (*result, int(time.time()), row["id"]),
                        )
                        confirmed += 1
                    elif automatic:
                        tries = row["youtube_attempts"]
                        delay = RETRY[tries] if tries < len(RETRY) else 0
                        db.execute(
                            "UPDATE uploads SET youtube_attempts=youtube_attempts+1,youtube_due=? WHERE id=?",
                            (int(time.time()) + delay, row["id"]),
                        )
            return {"checked": len(rows), "confirmed": confirmed}
        finally:
            self.lock.release()

    def monitor(self):
        def loop():
            while not self.stop.wait(15):
                try:
                    with self.engine.activity() as allowed:
                        if allowed and not self.lock.locked():
                            self.check(automatic=True)
                except Exception:
                    logging.getLogger("uvicorn.error").exception("YouTube result check failed")

        self.thread = threading.Thread(target=loop, name="factory-publication", daemon=True)
        self.thread.start()

    def close(self):
        self.stop.set()
        if self.thread:
            self.thread.join(3)
