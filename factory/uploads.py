"""User-initiated uploads in the MCP Chrome profile or an existing per-channel profile."""

import contextlib
import hashlib
import json
import logging
import os
import re
import shutil
import subprocess
import threading
import time
import unicodedata
from pathlib import Path
from urllib.parse import urlsplit

from .browser_env import browser_environment
from . import affiliates, autopost, growth, publication, series

HOSTS = {
    "youtube": {"youtube.com", "www.youtube.com", "youtu.be", "studio.youtube.com"},
    "facebook": {"facebook.com", "www.facebook.com", "fb.watch", "m.facebook.com"},
    "tiktok": {"www.tiktok.com", "tiktok.com", "vm.tiktok.com", "vt.tiktok.com"},
}
PRE = ("OPENING", "CHOOSE", "READY")
PENDING = ("SCHEDULED", "DUE", "BLOCKED")


def fingerprint(path):
    sha = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            sha.update(block)
    return sha.hexdigest()


def migrate(db):
    db.executescript("""
    CREATE TABLE IF NOT EXISTS destinations(
      id INTEGER PRIMARY KEY,platform TEXT NOT NULL,name TEXT NOT NULL,handle TEXT NOT NULL,
      identity TEXT UNIQUE NOT NULL,active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS uploads(
      id INTEGER PRIMARY KEY,job INTEGER NOT NULL,destination INTEGER NOT NULL,
      platform TEXT NOT NULL,name TEXT NOT NULL,handle TEXT NOT NULL,
      title TEXT NOT NULL,caption TEXT NOT NULL,state TEXT NOT NULL,
      created INTEGER NOT NULL,updated INTEGER NOT NULL,detail TEXT DEFAULT '',url TEXT DEFAULT '');
    CREATE INDEX IF NOT EXISTS upload_job ON uploads(job,destination);
    CREATE UNIQUE INDEX IF NOT EXISTS no_repeat ON uploads(job,destination)
        WHERE state NOT IN ('FAILED','CANCELLED');
    CREATE TABLE IF NOT EXISTS youtube_reviews(
      job INTEGER PRIMARY KEY,batch INTEGER,result TEXT,digest TEXT);
    CREATE TABLE IF NOT EXISTS upload_events(
      id INTEGER PRIMARY KEY,upload INTEGER NOT NULL,ts INTEGER NOT NULL,state TEXT NOT NULL,detail TEXT);
    CREATE INDEX IF NOT EXISTS upload_event_state ON upload_events(upload,state,ts);
    CREATE TRIGGER IF NOT EXISTS upload_log_start AFTER INSERT ON uploads BEGIN
      INSERT INTO upload_events(upload,ts,state,detail) VALUES(NEW.id,NEW.updated,NEW.state,NEW.detail);
    END;
    CREATE TRIGGER IF NOT EXISTS upload_log AFTER UPDATE OF state ON uploads WHEN OLD.state!=NEW.state BEGIN
      INSERT INTO upload_events(upload,ts,state,detail) VALUES(NEW.id,NEW.updated,NEW.state,NEW.detail);
    END;
    """)

    fields = {r[1] for r in db.execute("PRAGMA table_info(uploads)")}
    for name, definition in {
        "policy": "INTEGER NOT NULL DEFAULT 0",
        "scheduled": "INTEGER NOT NULL DEFAULT 0",
        "mode": "TEXT NOT NULL DEFAULT 'MANUAL'",
        "digest": "TEXT",
        "audience": "TEXT NOT NULL DEFAULT ''",
        "published": "INTEGER NOT NULL DEFAULT 0",
        "youtube_url": "TEXT NOT NULL DEFAULT ''",
        "youtube_attempts": "INTEGER NOT NULL DEFAULT 0",
        "youtube_due": "INTEGER NOT NULL DEFAULT 0",
    }.items():
        if name not in fields:
            db.execute(f"ALTER TABLE uploads ADD COLUMN {name} {definition}")
    db.execute("UPDATE uploads SET published=updated WHERE state='PUBLISHED' AND published=0")
    db.execute("CREATE INDEX IF NOT EXISTS upcoming_uploads ON uploads(state,scheduled,id)")
    db.execute("""CREATE UNIQUE INDEX IF NOT EXISTS no_repeat_file ON uploads(digest,destination)
                  WHERE digest IS NOT NULL AND state NOT IN ('FAILED','CANCELLED')""")
    if "mcp" not in {r[1] for r in db.execute("PRAGMA table_info(destinations)")}:
        db.execute("ALTER TABLE destinations ADD COLUMN mcp INTEGER NOT NULL DEFAULT 0")


def destination(engine, platform, name, handle, mcp=False):
    name = " ".join(name.split())
    handle = unicodedata.normalize("NFC", handle.strip().removeprefix("@"))
    if (
        platform not in HOSTS
        or not 1 <= len(name) <= 100
        or not 1 <= len(handle) <= 100
        or handle in (".", "..")
        or any(c not in "._-" and unicodedata.category(c)[0] not in "LMN" for c in handle)
    ):
        raise ValueError("ใส่ชื่อช่องและ @ชื่อบัญชี หรือรหัสช่อง ไม่ต้องใส่ลิงก์")
    identity = (
        platform
        + ":"
        + (
            handle
            if platform == "youtube" and re.fullmatch("UC[0-9a-zA-Z_-]{22}", handle)
            else handle.casefold()
        )
    )
    with engine.db() as db:
        db.execute(
            """INSERT INTO destinations(platform,name,handle,identity,mcp) VALUES(?,?,?,?,?)
            ON CONFLICT(identity) DO UPDATE SET name=excluded.name,
            active=CASE WHEN excluded.mcp AND destinations.mcp THEN destinations.active ELSE 1 END,
            mcp=max(destinations.mcp,excluded.mcp)""",
            (platform, name, handle, identity, int(mcp)),
        )
        return {
            "id": db.execute("SELECT id FROM destinations WHERE identity=?", (identity,)).fetchone()[0]
        }


def snapshot(db):
    return {
        "affiliates": affiliates.links(db),
        "destinations": [
            dict(r)
            for r in db.execute(
                "SELECT id,platform,name,handle,mcp FROM destinations WHERE active ORDER BY id"
            )
        ],
        "uploads": [
            dict(r)
            for r in db.execute(
                """SELECT u.id,u.job,u.destination,u.platform,u.name,u.handle,u.title,u.state,u.detail,
                u.created,u.updated,u.url,u.scheduled,u.mode,u.published,u.policy,u.youtube_url,
                EXISTS(SELECT 1 FROM upload_events e WHERE e.upload=u.id AND e.state='PUBLISHING') AS publish_started,
                a.name affiliate_name,a.reason affiliate_reason,m.batch affiliate_batch,b.state affiliate_state
                FROM uploads u LEFT JOIN upload_affiliates a ON a.upload=u.id
                LEFT JOIN affiliate_matches m ON m.key=a.key LEFT JOIN jobs b ON b.id=m.batch
                ORDER BY u.id DESC"""
            )
        ],
    }


def clip_info(engine, db, job):
    version = db.execute(
        """SELECT v.series,v.number,v.lang,v.plan FROM series_versions v
       JOIN jobs j ON j.id=v.render WHERE j.id=? AND j.kind='ANIMATE' AND j.state='COMPLETED'""",
        (job,),
    ).fetchone()
    if version:
        plan = json.loads(version["plan"])
        path = series.asset(engine, version["series"], version["number"], "clip.mp4", version["lang"])
        tags = " ".join("#" + t.lstrip("#") for t in plan.get("hashtags", []))
        return path, {"title": plan["title"], "caption": (plan["summary"] + "\n\n" + tags).strip()}

    row = db.execute(
        "SELECT pid,params FROM jobs WHERE id=? AND kind='RENDER' AND state='COMPLETED'", (job,)
    ).fetchone()
    if not row or not re.fullmatch("[a-f0-9]{32}", row["pid"]):
        raise ValueError("ไม่พบงานตัดต่อที่เสร็จแล้ว")
    pid = row["pid"]
    folder = engine.root / pid / f"out-{job}"
    path = folder / "clip.mp4"
    if (
        folder.parent.is_symlink()
        or folder.is_symlink()
        or path.is_symlink()
        or not path.is_file()
        or not path.stat().st_size
        or not any(o["path"] == folder.name for o in engine.get(pid)["outputs"])
    ):
        raise ValueError("ไม่พบไฟล์คลิปที่ตัดแล้ว")
    h = json.loads(row["params"])["highlight"]
    tags = " ".join("#" + t.lstrip("#") for t in h.get("hashtags", []))
    return path, {
        "title": (h.get("seo_title") or h["title"])[:100],
        "caption": (h.get("caption", "") + "\n\n" + tags).strip()[:5000],
    }


def check_link(platform, url):
    parts = urlsplit(url)
    if (
        parts.scheme != "https"
        or parts.netloc.lower() not in HOSTS[platform]
        or not parts.path.strip("/")
        or "\\" in url
        or any(c.isspace() for c in url)
    ):
        raise ValueError("ใส่ลิงก์ HTTPS ของโพสต์จากแพลตฟอร์มที่เลือก")
    return url


class Publisher:
    def __init__(self, engine, browser=None):
        self.browser = browser
        self.engine = engine
        self.procs = {}
        self.stop = threading.Event()
        self.thread = None
        self.next_plan = 0
        with engine.db() as db:
            migrate(db)
            db.execute(
                """UPDATE uploads SET state=CASE WHEN state IN ('SENDING','ATTACHED','PUBLISHING') THEN 'CHECK' WHEN scheduled>0 THEN 'BLOCKED' ELSE 'CANCELLED' END,
                updated=?, detail='โปรแกรมเริ่มใหม่ ตรวจสอบที่แพลตฟอร์มก่อนส่งซ้ำ'
                WHERE state IN ('OPENING','CHOOSE','READY','SENDING','ATTACHED','PUBLISHING')""",
                (int(time.time()),),
            )

    def reserve(self, job, target, title, caption, scheduled, mode, audience="", *, policy=0):
        if not title.strip() or mode not in ("AUTO", "MANUAL"):
            raise ValueError("ตรวจชื่อคลิปและวิธีอัปโหลด")
        with self.engine.db() as db:
            path, _ = clip_info(self.engine, db, job)
        digest = fingerprint(path)
        if policy:
            with self.engine.db() as db:
                db.execute("UPDATE youtube_reviews SET digest=? WHERE job=?", (digest, job))
        with self.engine.db() as db:
            db.execute("BEGIN IMMEDIATE")
            clip_info(self.engine, db, job)
            series.check_destination(db, job, target)
            d = db.execute("SELECT * FROM destinations WHERE id=? AND active", (target,)).fetchone()
            if not d:
                raise ValueError("ไม่พบช่องปลายทางที่เปิดใช้งาน")
            if mode == "AUTO" and d["platform"] == "youtube" and audience not in ("KIDS", "GENERAL"):
                raise ValueError("กรุณาระบุว่าคลิปนี้สร้างมาเพื่อเด็กหรือไม่")
            if mode == "AUTO" and not d["mcp"]:
                raise ValueError("เชื่อมต่อบัญชีผ่าน MCP ก่อนใช้ Auto Upload")
            if db.execute(
                """SELECT 1 FROM uploads WHERE (job=? OR digest=?) AND destination=?
                AND state NOT IN ('FAILED','CANCELLED')""",
                (job, digest, target),
            ).fetchone():
                raise ValueError("คลิปนี้มีในคิวหรือเคยส่งไปช่องนี้แล้ว")
            now = int(time.time())
            if policy:
                rule = autopost.current(db, d["platform"])
                review = db.execute("SELECT result FROM youtube_reviews WHERE job=?", (job,)).fetchone()
                if not review or not review[0]:
                    raise ValueError("ยังไม่มีผลคัดคลิป")
                if rule.get("growth"):
                    growth.index(db)
                    reason = growth.conflict(
                        db, job, growth.booked(db, target), autopost.midnight(scheduled)
                    )
                    if reason:
                        raise ValueError(reason)
                period = autopost.period_for(json.loads(review[0]))
                if (
                    rule["version"] != policy
                    or rule["mode"] != "AUTO"
                    or rule["destination"] != target
                    or not autopost.channel(db, target, d["platform"])
                    or scheduled not in autopost.slots(db, rule, now, period)
                ):
                    raise ValueError("การตั้งค่าหรือช่วงเวลามีการเปลี่ยนแปลง")
            if scheduled < 0 or scheduled > 253402214399:
                raise ValueError("เวลาไม่ถูกต้อง")
            uid = db.execute(
                """INSERT INTO uploads(job,destination,platform,name,handle,title,caption,state,created,updated,scheduled,mode,digest,audience,detail,policy)
                VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (
                    job,
                    target,
                    d["platform"],
                    d["name"],
                    d["handle"],
                    title.strip(),
                    caption,
                    "SCHEDULED" if scheduled else "DUE",
                    now,
                    now,
                    scheduled,
                    mode,
                    digest,
                    audience,
                    "จัดคิวตามเกณฑ์ " + autopost.PLATFORMS[d["platform"]]
                    if policy
                    else "ตั้งเวลาอัปโหลดแล้ว"
                    if scheduled
                    else "รอเปิด Chrome",
                    policy,
                ),
            ).lastrowid
            if mode == "AUTO" and not policy:
                affiliates.sync(self.engine, db)
            return uid

    def schedule(self, job, target, title, caption, scheduled, mode, audience=""):
        now = int(time.time())
        if scheduled and scheduled <= now:
            raise ValueError("เลือกเวลาในอนาคต หรือเลือกอัปโหลดทันที")
        uid = self.reserve(job, target, title, caption, scheduled or now, mode, audience)
        return {"id": uid}

    def start(self, job, target, title, caption):
        uid = self.reserve(job, target, title, caption, 0, "MANUAL")
        try:
            return self.launch(uid, False)
        except Exception:
            self.pending_error(uid, "เปิดหน้าต่างอัปโหลดไม่ได้", "FAILED")
            raise

    def pending_error(self, uid, detail, state="BLOCKED"):
        with self.engine.db() as db:
            db.execute(
                """UPDATE uploads SET state=?,detail=?,updated=? WHERE id=? AND state IN
              ('SCHEDULED','DUE','BLOCKED')""",
                (state, detail, int(time.time()), uid),
            )

    def change(self, uid, op, scheduled=0):
        now = int(time.time())
        with self.engine.db() as db:
            row = db.execute("SELECT * FROM uploads WHERE id=?", (uid,)).fetchone()
            if not row or row["state"] not in PENDING:
                raise ValueError("สถานะคิวเปลี่ยนแล้ว")
            if op == "move":
                if not now < scheduled <= 253402214399:
                    raise ValueError("กรุณาเลือกเวลาในอนาคต")
                if row["policy"]:
                    rule = autopost.current(db, row["platform"])
                    taken = autopost.occupied(db, row["destination"], autopost.midnight(scheduled), uid)
                    if len(taken) >= len(rule["times"]) or any(
                        slot // 60 == scheduled // 60 for slot in taken
                    ):
                        raise ValueError("วันนั้นเต็มแล้วหรือมีคิวในนาทีเดียวกัน")
                db.execute(
                    """UPDATE uploads SET scheduled=?,state='SCHEDULED',detail='เปลี่ยนเวลานัดหมายแล้ว',updated=? WHERE id=?""",
                    (scheduled, now, uid),
                )
                return {"id": uid}
            if op != "manual":
                raise ValueError("คำสั่งไม่ถูกต้อง")
        return self.launch(uid, False)

    def tick(self):
        now = int(time.time())
        with self.engine.db() as db:
            db.execute(
                """UPDATE uploads SET state='DUE',updated=?,detail='ถึงเวลาลงคลิปเองแล้ว'
                WHERE state='SCHEDULED' AND mode='MANUAL' AND scheduled<=?""",
                (now, now),
            )
            if self.procs or self.stop.is_set():
                return
            affiliates.sync(self.engine, db)
            next_job = db.execute(
                """SELECT id FROM uploads WHERE state='SCHEDULED'
                AND mode='AUTO' AND scheduled<=? AND NOT EXISTS (
                SELECT 1 FROM upload_affiliates a WHERE a.upload=uploads.id AND a.name IS NULL
                ) ORDER BY scheduled,id LIMIT 1""",
                (now,),
            ).fetchone()
        if next_job:
            uid = next_job[0]
            try:
                self.launch(uid, True)
            except (ValueError, OSError) as exc:
                self.pending_error(
                    uid, str(exc) if isinstance(exc, ValueError) else "ไม่สามารถเปิด Chrome ได้"
                )

    def monitor(self):
        def loop():
            while not self.stop.is_set():
                try:
                    with self.engine.activity() as allowed:
                        if allowed:
                            self.tick()
                            if time.monotonic() >= self.next_plan:
                                self.next_plan = time.monotonic() + 20
                                autopost.fill(self)
                except Exception:
                    logging.getLogger("uvicorn.error").exception("Upload scheduler failed")
                self.stop.wait(3)

        self.thread = threading.Thread(target=loop, name="factory-upload", daemon=True)
        self.thread.start()

    def launch(self, uid, auto):
        with self.engine.db() as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT * FROM uploads WHERE id=?", (uid,)).fetchone()
            if not row or row["state"] not in PENDING:
                raise ValueError("งานไม่ได้อยู่ในคิวแล้ว")
            if auto and (
                row["mode"] != "AUTO"
                or row["state"] != "SCHEDULED"
                or row["scheduled"] > int(time.time())
                or self.procs
                or self.stop.is_set()
            ):
                return
            if (
                auto
                and db.execute(
                    "SELECT 1 FROM upload_affiliates WHERE upload=? AND name IS NULL", (uid,)
                ).fetchone()
            ):
                return
            target = row["destination"]
            if auto and row["policy"]:
                rule = autopost.current(db, row["platform"])
                now = int(time.time())
                day = autopost.midnight(now)
                if (
                    rule["mode"] != "AUTO"
                    or rule["version"] != row["policy"]
                    or target != rule["destination"]
                ):
                    raise ValueError("การตั้งค่าส่วนกลางเปลี่ยนแล้ว")
                if rule.get("growth"):
                    growth.index(db)
                    previous = [r for r in growth.booked(db, target, uid) if r[3] <= row["scheduled"]]
                    reason = growth.conflict(db, row["job"], previous, day)
                    if reason:
                        raise ValueError(reason)
                if row["scheduled"] < day:
                    raise ValueError("ข้ามวันแล้ว กรุณาเลือกเวลาใหม่")
                # Give existing one-off bookings priority. Count earlier policy slots first.
                taken = db.execute(
                    """SELECT COUNT(*) FROM uploads WHERE id!=? AND destination=?
                    AND state NOT IN ('FAILED','CANCELLED')
                    AND coalesce(nullif(published,0),nullif(scheduled,0),created) >= ?
                    AND coalesce(nullif(published,0),nullif(scheduled,0),created) < ?
                    AND (policy=0 OR state!='SCHEDULED' OR scheduled<?)""",
                    (uid, target, day, day + 86400, row["scheduled"]),
                ).fetchone()[0]
                if taken >= len(rule["times"]):
                    raise ValueError("ครบจำนวนคลิปของวันนี้แล้ว")
            d = db.execute("SELECT * FROM destinations WHERE id=? AND active", (target,)).fetchone()
            if not d or d["platform"] != row["platform"] or d["handle"] != row["handle"]:
                raise ValueError("ตรวจสอบบัญชีปลายทางหรือช่องที่ซ่อนไว้")
            if any(dest == target and proc.poll() is None for dest, proc in self.procs.values()):
                raise ValueError("ปิดหน้าต่างอัปโหลดเดิมของช่องนี้ก่อนเปิดงานใหม่")
            series.check_destination(db, row["job"], target)
            clip_info(self.engine, db, row["job"])
            if auto and (not self.browser or not d["mcp"]):
                raise ValueError("กรุณาเชื่อมต่อบัญชีผ่าน MCP")
            if auto and self.browser.connected and self.browser.visible:
                raise ValueError("กำลังใช้งาน Chrome อยู่ กดตัดการเชื่อมต่อใน Browser MCP แล้วเลื่อนเวลาหรือลงเอง")
            db.execute(
                """UPDATE uploads SET state='OPENING',mode=?,updated=?,detail='กำลังเปิด Chrome' WHERE id=?""",
                ("AUTO" if auto else "MANUAL", int(time.time()), uid),
            )
            node = shutil.which("node")
            root = self.engine.root / "upload-profiles"
            profile = root / str(target)
            if not node or root.is_symlink() or profile.is_symlink():
                raise ValueError("ตรวจสอบ Node.js และโปรไฟล์ Chrome")
            env = browser_environment()
            proc = subprocess.Popen(
                [node, str(Path(__file__).with_name("upload.cjs"))],
                stdin=-1,
                stdout=-1,
                stderr=subprocess.DEVNULL,
                text=True,
                encoding="utf-8",
                env=env,
                start_new_session=os.name != "nt",
            )
            try:
                if d["mcp"]:
                    if not self.browser:
                        raise ValueError("ไม่พบโปรไฟล์ MCP")
                    profile = self.browser.lend_profile(proc)
                self.send(
                    proc,
                    {
                        "platform": d["platform"],
                        "handle": d["handle"],
                        "profile": str(profile),
                        **({"name": d["name"]} if auto and d["platform"] == "facebook" else {}),
                        **({"auto": True, "audience": row["audience"]} if auto else {}),
                    },
                )
            except Exception:
                proc.terminate()
                proc.wait()
                raise
            self.procs[uid] = (target, proc)
        threading.Thread(target=self.listen, args=(uid, proc), daemon=True).start()
        return {"id": uid}

    @staticmethod
    def send(proc, data):
        try:
            proc.stdin.write(json.dumps(data) + "\n")
            proc.stdin.flush()
        except (OSError, ValueError) as exc:
            raise ValueError("หน้าต่าง Chrome ปิดแล้ว") from exc

    def listen(self, uid, proc):
        try:
            for line in proc.stdout:
                msg = json.loads(line)
                self.event(uid, msg["state"], msg.get("detail", "")[:250], msg.get("url", ""))
                if msg["state"] == "READY":
                    with self.engine.db() as db:
                        auto = db.execute(
                            "SELECT 1 FROM uploads WHERE id=? AND mode='AUTO' AND state='READY'", (uid,)
                        ).fetchone()
                    if auto:
                        try:
                            self.command(uid, "attach")
                        except (OSError, ValueError):
                            self.event(uid, "FAILED", "ยืนยันไฟล์หรือช่องไม่ได้ โปรดตรวจสอบคิว")
                            with contextlib.suppress(ValueError):
                                self.send(proc, {"close": True})
        finally:
            with self.engine.lock:
                self.procs.pop(uid, None)
                self.event(uid, "CLOSED", "ปิด Chrome แล้ว")
            proc.wait()
            proc.stdin.close()
            proc.stdout.close()

    def event(self, uid, state, detail, url=""):
        with self.engine.db() as db:
            old, mode, platform, candidate = db.execute(
                "SELECT state,mode,platform,youtube_url FROM uploads WHERE id=?", (uid,)
            ).fetchone()
            if (
                platform == "youtube"
                and old == "ATTACHED"
                and state in ("PUBLISHING", "ATTACHED", "UPLOADED")
                and publication.video_id(url)
            ):
                db.execute("UPDATE uploads SET youtube_url=? WHERE id=?", (url, uid))
            if (
                state == "PUBLISHED"
                and old == "PUBLISHING"
                and mode == "AUTO"
                and platform == "youtube"
                and (
                    not publication.video_id(url)
                    or (candidate and publication.video_id(url) != publication.video_id(candidate))
                )
            ):
                state, detail = "CHECK", "ยังยืนยันลิงก์ไม่ได้ ระบบจะตรวจคลิปสาธารณะบน YouTube อีกครั้ง"
            if state == "PUBLISHED" and old == "PUBLISHING" and mode == "AUTO":
                if url:
                    try:
                        url = check_link(platform, url)
                    except ValueError:
                        url = ""
                now = int(time.time())
                db.execute(
                    "UPDATE uploads SET state='PUBLISHED',detail=?,published=?,updated=?,url=? WHERE id=?",
                    (detail, now, now, url, uid),
                )
                return
            if state == "CLOSED":
                if old in PRE:
                    state = "FAILED" if old == "OPENING" else "CANCELLED"
                elif old in ("SENDING", "ATTACHED", "PUBLISHING"):
                    state = "CHECK"
                    detail = "ปิด Chrome แล้ว โปรดตรวจสอบผลที่แพลตฟอร์มก่อนยืนยัน"
                else:
                    return
            elif (old, state) not in {
                ("OPENING", "CHOOSE"),
                ("CHOOSE", "READY"),
                ("READY", "CHOOSE"),
                ("SENDING", "ATTACHED"),
                ("SENDING", "CHECK"),
                ("ATTACHED", "ATTACHED"),
                ("ATTACHED", "UPLOADED"),
                ("ATTACHED", "CHECK"),
                ("ATTACHED", "PUBLISHING"),
                ("PUBLISHING", "CHECK"),
            } and not (old in PRE and state == "FAILED"):
                return
            if mode == "AUTO" and old in PRE and state in ("CANCELLED", "FAILED"):
                policy = db.execute("SELECT policy FROM uploads WHERE id=?", (uid,)).fetchone()[0]
                if policy and policy != autopost.current(db, platform)["version"]:
                    db.execute("UPDATE uploads SET policy=0 WHERE id=?", (uid,))
                    state, detail = "CANCELLED", "เปลี่ยนการตั้งค่าก่อนส่งไฟล์"
                else:
                    state = "BLOCKED"
            db.execute(
                "UPDATE uploads SET state=?,detail=?,updated=? WHERE id=?",
                (state, detail, int(time.time()), uid),
            )

    def command(self, uid, op, url=""):
        with self.engine.db() as db:
            row = db.execute("SELECT * FROM uploads WHERE id=?", (uid,)).fetchone()
            if not row:
                raise ValueError("ไม่พบประวัติอัปโหลด")
            old = row["state"]
            proc = self.procs.get(uid, (None, None))[1]
            if row["mode"] == "AUTO" and old in ("ATTACHED", "PUBLISHING") and proc:
                raise ValueError("รอผลการเผยแพร่อัตโนมัติก่อน")
            if op == "attach" and old == "READY" and proc:
                if (
                    row["mode"] == "AUTO"
                    and row["policy"]
                    and autopost.current(db, row["platform"])["version"] != row["policy"]
                ):
                    raise ValueError("เปลี่ยนเกณฑ์ก่อนส่งไฟล์แล้ว")
                series.check_destination(db, row["job"], row["destination"])
                path, _ = clip_info(self.engine, db, row["job"])
                if row["digest"] and fingerprint(path) != row["digest"]:
                    raise ValueError("ไฟล์คลิปเปลี่ยนหลังตั้งคิว กรุณายกเลิกและตรวจไฟล์")
                state, detail = "SENDING", "กำลังแนบไฟล์ใน Chrome"
                payload = {"attach": str(path), "title": row["title"], "caption": row["caption"]}
            elif op == "cancel" and old in PRE + PENDING:
                state, detail = "CANCELLED", "ยกเลิกก่อนส่งไฟล์"
                if proc:
                    self.send(proc, {"close": True})
            elif op == "uploaded" and old in ("CHECK", "ATTACHED"):
                state, detail = "UPLOADED", "ผู้ใช้ยืนยันว่าอัปโหลดสำเร็จ"
            elif op == "published" and old in ("CHECK", "ATTACHED", "UPLOADED", *PENDING):
                url = check_link(row["platform"], url.strip())
                db.execute("UPDATE uploads SET published=? WHERE id=?", (int(time.time()), uid))
                state, detail = "PUBLISHED", "ผู้ใช้ยืนยันการเผยแพร่พร้อมลิงก์"
            elif op == "failed" and old in ("CHECK", "ATTACHED"):
                state, detail = "FAILED", "ผู้ใช้ตรวจแล้วว่าอัปโหลดไม่สำเร็จ"
            else:
                raise ValueError("สถานะเปลี่ยนแล้ว เปิดรายละเอียดอีกครั้ง")
            db.execute(
                "UPDATE uploads SET state=?,detail=?,updated=?,url=? WHERE id=?",
                (state, detail, int(time.time()), url if op == "published" else "", uid),
            )
        # Persist the in-flight state before releasing any file. On interruption
        # the next boot must ask for verification rather than allow a blind retry.
        if state == "SENDING":
            try:
                self.send(proc, payload)
            except ValueError:
                self.event(uid, "CHECK", "ขาดการเชื่อมต่อกับ Chrome กรุณาตรวจผลก่อนลองใหม่")
                return {"state": "CHECK"}
        return {"state": state}

    def close(self):
        self.stop.set()
        if self.thread:
            self.thread.join(5)
        for _, proc in list(self.procs.values()):
            with contextlib.suppress(ValueError):
                self.send(proc, {"close": True})
