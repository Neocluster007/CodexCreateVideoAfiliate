"""Feed metadata and rule-based downloads. No AI or browser credentials."""

import hashlib
import json
import logging
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from http.client import HTTPException
from importlib.util import find_spec
from pathlib import Path

from . import captions, director, feeds, media, progress
from .codex import Cancelled, stop


class LowSpace(Exception):
    pass


SPACE_MESSAGE = "รอพื้นที่ว่างสำหรับดาวน์โหลด · สำรองไว้ 2 GiB สำหรับตัดต่อ"


def migrate(db):
    rule = global_rule(db)
    if "include" in rule or "exclude" in rule:
        rule.pop("include", None)
        rule.pop("exclude", None)
        db.execute("UPDATE config SET value=? WHERE key='download_rule'", (json.dumps(rule),))
    existing = {r[1] for r in db.execute("PRAGMA table_info(inbox)")}
    for name, spec in [
        ("duration", "INTEGER"),
        ("metadata_at", "INTEGER DEFAULT 0"),
        ("selected", "INTEGER DEFAULT 0"),
        ("metadata_due", "INTEGER DEFAULT 0"),
        ("broadcast", "TEXT DEFAULT ''"),
    ]:
        if name not in existing:
            db.execute(f"ALTER TABLE inbox ADD COLUMN {name} {spec}")
    db.execute("""CREATE TABLE IF NOT EXISTS downloads(
        video TEXT PRIMARY KEY, job INTEGER UNIQUE NOT NULL, title TEXT NOT NULL)""")
    db.execute("CREATE INDEX IF NOT EXISTS inbox_metadata ON inbox(duration, metadata_at)")

    cols = {r[1] for r in db.execute("PRAGMA table_info(downloads)")}
    for field, spec in [
        ("downloaded_at", "INTEGER"),
        ("cleaned_at", "INTEGER"),
        ("sha", "TEXT"),
        ("project", "TEXT"),
        ("import_job", "INTEGER"),
        ("automatic", "INTEGER DEFAULT 0"),
        ("channel", "TEXT"),
        ("channel_name", "TEXT"),
        ("duration", "INTEGER"),
        ("cleanup_due", "INTEGER"),
        ("cleanup_error", "TEXT"),
    ]:
        if field not in cols:
            db.execute(f"ALTER TABLE downloads ADD COLUMN {field} {spec}")
    db.executescript("""
        CREATE TABLE IF NOT EXISTS upload_cleanup(pid TEXT PRIMARY KEY,due INTEGER);
        CREATE TABLE IF NOT EXISTS download_log(
          id INTEGER PRIMARY KEY,video TEXT NOT NULL,ts INTEGER NOT NULL,event TEXT NOT NULL,detail TEXT);
        CREATE INDEX IF NOT EXISTS log_video ON download_log(video,id);
        CREATE INDEX IF NOT EXISTS download_project ON downloads(project);
        UPDATE downloads SET downloaded_at=(SELECT updated FROM jobs WHERE id=downloads.job),
           channel=(SELECT channel FROM inbox WHERE id=downloads.video)
           WHERE downloaded_at IS NULL AND job IN (SELECT id FROM jobs WHERE state='COMPLETED');
        UPDATE downloads SET channel=(SELECT channel FROM inbox WHERE id=downloads.video)
          WHERE channel IS NULL;
        UPDATE downloads SET channel_name=(SELECT name FROM feeds WHERE channel=downloads.channel),
          duration=(SELECT duration FROM inbox WHERE id=downloads.video)
          WHERE channel_name IS NULL;
        INSERT INTO download_log(video,ts,event,detail)
          SELECT d.video,j.updated,j.state,j.error FROM downloads d JOIN jobs j ON j.id=d.job
          WHERE NOT EXISTS(SELECT 1 FROM download_log WHERE video=d.video);
        CREATE TRIGGER IF NOT EXISTS download_state AFTER UPDATE OF state ON jobs
          WHEN NEW.kind='DOWNLOAD' AND OLD.state!=NEW.state
          BEGIN
            INSERT INTO download_log(video,ts,event,detail)
            SELECT video,CAST(strftime('%s','now') AS INTEGER),NEW.state,NEW.error FROM downloads WHERE job=NEW.id;
          END;
    """)


def skip_reason(row, rule):
    seconds = row["duration"]
    if not seconds or seconds < 1 or row["broadcast"]:
        return "รอข้อมูลความยาว"
    if seconds < rule.get("minimum", 0) * 60:
        return "สั้นกว่าเกณฑ์"
    if rule.get("maximum") and seconds > rule["maximum"] * 60:
        return "ยาวกว่าเกณฑ์"
    return ""


def matches(row, rule):
    return not skip_reason(row, rule)


def enqueue(engine, db, row, automatic=False):
    video = row["id"]
    job = engine.submit(db, "", "DOWNLOAD", {"video": video})
    db.execute(
        """INSERT INTO downloads(video,job,title,channel,automatic,channel_name,duration)
           VALUES(?,?,?,?,?,(SELECT name FROM feeds WHERE channel=?),?)""",
        (video, job, row["title"], row["channel"], int(automatic), row["channel"], row["duration"]),
    )
    db.execute(
        "INSERT INTO download_log(video,ts,event) VALUES(?,CAST(strftime('%s','now') AS INTEGER),'QUEUED')",
        (video,),
    )
    db.execute("UPDATE inbox SET selected=0 WHERE id=?", (video,))


def global_rule(db):
    # Legacy per-channel settings have narrower scope and must never enable all channels.
    row = db.execute("SELECT value FROM config WHERE key='download_rule'").fetchone()
    return json.loads(row[0]) if row else {}


def eligibility(db, rule):
    # Count every discovered video, even if its download failed or its source was cleaned.
    total = matched = waiting = new = 0
    channels = set()
    for row in db.execute("""SELECT i.channel,i.duration,i.broadcast,d.video AS attempted
                FROM inbox i JOIN feeds f ON f.channel=i.channel
                LEFT JOIN downloads d ON d.video=i.id"""):
        total += 1
        if not row["duration"] or row["broadcast"]:
            waiting += 1
        elif rule and matches(row, rule):
            matched += 1
            channels.add(row["channel"])
            if row["attempted"] is None:
                new += 1
    return {
        "total": total,
        "eligible": matched if rule else None,
        "waiting": waiting,
        "channels": len(channels),
        "new": new,
    }


def apply_rule(engine, db, rule):
    if not rule.get("enabled") or not available():
        return {"count": 0, "channels": 0}
    rows = db.execute("""SELECT i.* FROM inbox i JOIN feeds f ON f.channel=i.channel
                     LEFT JOIN downloads d ON d.video=i.id
                     WHERE d.video IS NULL AND i.duration>0 AND i.broadcast=''
                     ORDER BY coalesce(i.published,i.ts) DESC,i.rowid""").fetchall()
    eligible = [r for r in rows if matches(r, rule)]
    for row in eligible:
        enqueue(engine, db, row, True)
    return {"count": len(eligible), "channels": len({r["channel"] for r in eligible})}


def configure_rule(engine, rule, preview=False):
    if rule["maximum"] and rule["maximum"] < rule["minimum"]:
        raise ValueError("ความยาวสูงสุดต้องไม่น้อยกว่าความยาวขั้นต่ำ")
    with engine.db() as db:
        if preview:
            return eligibility(db, rule)
        db.execute(
            "INSERT OR REPLACE INTO config(key,value) VALUES('download_rule',?)",
            (json.dumps(rule, ensure_ascii=False),),
        )
        return apply_rule(engine, db, rule)


def scan(engine):
    with engine.db() as db:
        apply_rule(engine, db, global_rule(db))


def history(engine, channel="", before=0):
    with engine.db() as db:
        return [
            dict(r)
            for r in db.execute(
                """
          SELECT l.*,d.title,d.automatic,d.project FROM download_log l JOIN downloads d ON d.video=l.video
          WHERE (?='' OR d.channel=?) AND (?=0 OR l.id<?) ORDER BY l.id DESC LIMIT 50
        """,
                (channel, channel, before, before),
            )
        ]


def timing_from_page(html, video):
    # Ignore durations from related videos and active broadcasts.
    match = re.search(r'"videoDetails"\s*:\s*(?=\{)', html)
    if not match:
        return None, ""
    details, _ = json.JSONDecoder().raw_decode(html, match.end())
    if details.get("videoId") != video:
        return None, ""
    if details.get("isLive"):
        return None, "LIVE"
    if details.get("isUpcoming"):
        return None, "UPCOMING"
    value = str(details.get("lengthSeconds", ""))
    return (int(value) if re.fullmatch(r"[1-9][0-9]{0,7}", value) else None), ""


def fetch_duration(engine):
    with engine.db() as db:
        row = db.execute(
            """SELECT id,metadata_at,broadcast FROM inbox WHERE duration IS NULL AND metadata_due<=?
             ORDER BY metadata_at, coalesce(published,ts) DESC LIMIT 1""",
            (int(time.time()),),
        ).fetchone()
    if not row:
        return False
    video = row[0]
    seconds, broadcast = None, ""
    try:
        if feeds.VIDEO.fullmatch(video):
            html = feeds.download("/watch?v=" + video, 4_000_000).decode("utf-8", "replace")
            seconds, broadcast = timing_from_page(html, video)
    except (OSError, ValueError, HTTPException):
        pass
    checked = int(time.time())
    if not seconds:
        broadcast = broadcast or row["broadcast"]
    retry = feeds.INTERVAL if broadcast else (21600 if row["metadata_at"] else 60)
    with engine.db() as db:
        db.execute(
            """UPDATE inbox SET duration=?,metadata_at=?,metadata_due=?,broadcast=?,
               selected=CASE WHEN ?='' THEN selected ELSE 0 END
               WHERE id=? AND duration IS NULL""",
            (seconds, checked, checked + retry, broadcast, broadcast, video),
        )
    return True


def metadata_worker(engine):
    while not engine.halt.is_set():
        engine.metadata_wake.clear()
        try:
            with engine.activity() as allowed:
                if allowed:
                    scan(engine)
                    if fetch_duration(engine):
                        engine.halt.wait(1)
                        continue
        except Exception:
            logging.getLogger(__name__).exception("Video metadata lookup failed")
        engine.metadata_wake.wait(60)


def downloader():
    # Prefer the project environment, independent of the user's global yt-dlp installation.
    if find_spec("yt_dlp") is not None:
        return [sys.executable, "-I", "-m", "yt_dlp"]
    binary = shutil.which("yt-dlp")
    return [binary] if binary else []


def available():
    return bool(downloader()) and all(shutil.which(name) for name in ("ffmpeg", "ffprobe"))


def location(engine, video):
    if not feeds.VIDEO.fullmatch(video):
        raise ValueError("รหัสวิดีโอไม่ถูกต้อง")
    return engine.root / "downloads" / (video + ".mp4")


def present(engine, video):
    path = location(engine, video)
    try:
        return (
            not path.parent.is_symlink()
            and path.is_file()
            and not path.is_symlink()
            and path.stat().st_size > 0
        )
    except OSError:
        return False


def display_state(engine, item):
    if item["cleaned_at"]:
        return "CLEANED"
    if item["state"] == "COMPLETED" and not present(engine, item["id"]):
        return "MISSING"
    return item["state"]


def download_list(engine, db):
    # Keep one row per video, even after unsubscribing or removing the managed source.
    rows = db.execute("""
        SELECT d.video AS id,d.title,d.channel,d.job,d.project,d.automatic,d.downloaded_at,
          d.cleaned_at,d.cleanup_error,coalesce(i.duration,d.duration) AS duration,
          coalesce(nullif(f.name,''),nullif(d.channel_name,''),d.channel,'ไม่ทราบช่อง') AS channel_name,
          d.import_job,a.state AS import_state,a.error AS import_error,j.state,j.updated,j.error,j.created,j.due
        FROM downloads d JOIN jobs j ON j.id=d.job LEFT JOIN jobs a ON a.id=d.import_job
        LEFT JOIN inbox i ON i.id=d.video LEFT JOIN feeds f ON f.channel=d.channel
        ORDER BY CASE j.state WHEN 'RUNNING' THEN 0 WHEN 'QUEUED' THEN 1
          WHEN 'COMPLETED' THEN 2 ELSE 3 END,
          CASE WHEN j.state='QUEUED' THEN j.id END,coalesce(d.downloaded_at,j.updated) DESC,j.id DESC
    """)
    result = []
    for row in rows:
        item = dict(row)
        item["state"] = display_state(engine, item)
        item["progress"] = progress.describe(dict(item, id=item["job"]), engine.progress)
        result.append(item)
    return result


def rendered_clips(engine, db, project):
    # A completed output remains available independently of the source download.
    if not project["outputs"]:
        return []
    pid = project["id"]
    source = db.execute(
        """SELECT d.channel,coalesce(nullif(f.name,''),nullif(d.channel_name,''),d.channel)
        FROM downloads d LEFT JOIN feeds f ON d.channel=f.channel
        WHERE d.project=? ORDER BY d.video=? DESC,d.job LIMIT 1""",
        (pid, project.get("managed")),
    ).fetchone()
    finished = {
        f"out-{r['id']}": r
        for r in db.execute(
            """SELECT id,updated FROM jobs WHERE pid=? AND kind='RENDER' AND state='COMPLETED'""", (pid,)
        )
    }
    clips = []
    for output in project["outputs"]:
        folder = output["path"]
        job = finished.get(folder)
        if job is None:
            continue
        clip = engine.root / pid / folder / "clip.mp4"
        try:
            if not clip.is_file() or clip.is_symlink() or not clip.stat().st_size:
                continue
        except OSError:
            continue
        clips.append(
            {
                "project": pid,
                "name": project["name"],
                "title": output["title"],
                "path": folder,
                "revision": output["revision"],
                "render": output.get("render"),
                "finished": job["updated"],
                "job": job["id"],
                "channel": source[0] if source else None,
                "channel_name": source[1] if source else None,
            }
        )
    return clips


def catalog(engine, db, limit=-1):
    rows = db.execute(
        """SELECT i.*,d.job,d.automatic,d.downloaded_at,d.cleaned_at,d.project,d.cleanup_error,j.state,j.error,j.updated FROM inbox i
        LEFT JOIN downloads d ON d.video=i.id LEFT JOIN jobs j ON j.id=d.job
        ORDER BY coalesce(i.published,i.ts) DESC,i.rowid LIMIT ?""",
        (limit,),
    )
    rule = global_rule(db)
    result = []
    for row in rows:
        item = dict(row)
        if not item["state"]:
            if rule.get("enabled"):
                item["rule_status"] = skip_reason(item, rule) or "ผ่านเกณฑ์"
            else:
                item["rule_status"] = "พักดาวน์โหลด" if rule else "ยังไม่ตั้งเกณฑ์"
        item["state"] = display_state(engine, item)
        item["progress"] = progress.describe(dict(item, id=item["job"]), engine.progress)
        result.append(item)
    return result


def manage(engine, op, ids):
    if (
        op not in ("select", "deselect", "queue")
        or not ids
        or any(not feeds.VIDEO.fullmatch(v) for v in ids)
    ):
        raise ValueError("เลือกรายการจากวิดีโอที่พบ")
    if op == "queue" and not available():
        raise ValueError("ต้องมี yt-dlp, FFmpeg และ FFprobe เพื่อดาวน์โหลด")
    changed = 0
    with engine.db() as db:
        for video in dict.fromkeys(ids):
            row = db.execute(
                """SELECT i.*,d.job,d.downloaded_at,j.state FROM inbox i LEFT JOIN downloads d ON d.video=i.id
                 LEFT JOIN jobs j ON j.id=d.job WHERE i.id=?""",
                (video,),
            ).fetchone()
            if not row:
                raise ValueError("ไม่พบวิดีโอในช่องที่ติดตาม กรุณาโหลดหน้าใหม่")
            if op != "deselect" and (
                row["broadcast"]
                or row["state"] in ("RUNNING", "QUEUED")
                or row["state"] == "COMPLETED"
                or row["downloaded_at"]
            ):
                continue
            if op == "queue":
                if row["job"] is None:
                    enqueue(engine, db, row)
                else:
                    db.execute(
                        """UPDATE jobs SET state='QUEUED',cancel=0,tries=0,due=0,error='',updated=?
                        WHERE id=?""",
                        (int(time.time()), row["job"]),
                    )
            db.execute("UPDATE inbox SET selected=? WHERE id=?", (int(op == "select"), video))
            changed += 1
    return {"changed": changed}


def fetch_file(folder, video, cancel):
    if not available():
        raise ValueError("ไม่พบ yt-dlp, FFmpeg หรือ FFprobe")
    cmd = [
        *downloader(),
        "--check-formats",
        "--ignore-config",
        "--no-plugin-dirs",
        "--no-remote-components",
        "--no-playlist",
        "--quiet",
        "--progress",
        "--newline",
        "--progress-delta",
        "1",
        "--progress-template",
        "download:AICF|%(info.vcodec)s|%(info.acodec)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.fragment_index)s|%(progress.fragment_count)s|%(progress.status)s",
        "--no-cache-dir",
        "--no-simulate",
        "--abort-on-unavailable-fragments",
        "--socket-timeout",
        "20",
        "--retries",
        "2",
        "--match-filters",
        "!is_live & live_status!=?is_upcoming",
        "--merge-output-format",
        "mp4",
        "--remux-video",
        "mp4",
        "-f",
        "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=?1080][ext=mp4]/bv[height<=1080]+ba/b[height<=1080]",
        "-o",
        "video.%(ext)s",
    ]
    code, err = run_downloader(cmd, folder, video, cancel, 7200)
    if code or not (folder / "video.mp4").is_file():
        raise ValueError(download_error(err.decode("utf8", "replace")))


def existing_subtitles(folder, video, cancel):
    """Prefer published tracks, then original auto captions. Never fetch translated speech."""
    tool = downloader()
    if not tool or not feeds.VIDEO.fullmatch(video):
        return []
    with tempfile.TemporaryDirectory(dir=folder) as temp:
        for auto in (False, True):
            if cancel():
                raise Cancelled()
            progress.report("ค้นหาซับอัตโนมัติจาก YouTube" if auto else "ค้นหาซับจากผู้เผยแพร่")
            langs = ("th-orig", "en-orig") if auto else ("th", "en")
            cmd = [
                *tool,
                "--ignore-config",
                "--no-plugin-dirs",
                "--no-remote-components",
                "--no-playlist",
                "--no-progress",
                "--no-cache-dir",
                "--skip-download",
                "--write-auto-subs" if auto else "--write-subs",
                "--sub-langs",
                ",".join(langs),
                "--sub-format",
                "json3" if auto else "vtt/srt",
                "--socket-timeout",
                "12",
                "--retries",
                "0",
                "-o",
                "sub.%(ext)s",
            ]
            try:
                run_downloader(cmd, Path(temp), video, cancel, 55)
                for lang in langs:
                    for ext in ("json3",) if auto else ("vtt", "srt"):
                        parse = captions.parse_json3 if auto else director.parse_subs
                        rows = captions.read_track(temp, f"sub.{lang}.{ext}", parse)
                        if rows:
                            return rows, (
                                "YouTube · ซับอัตโนมัติ" if auto else "YouTube · ผู้เผยแพร่"
                            ) + " (" + lang.split("-")[0] + ")"
            except (OSError, ValueError, TimeoutError):
                continue
    return []


def run_downloader(cmd, folder, video, cancel, timeout):
    if shutil.which("node"):
        cmd += ["--js-runtimes", "node"]
    cmd += ["--", feeds.YOUTUBE + "/watch?v=" + video]
    proc = subprocess.Popen(
        cmd,
        cwd=folder,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        start_new_session=os.name != "nt",
    )
    deadline = time.monotonic() + timeout
    try:
        while True:
            if cancel():
                raise Cancelled()
            if "--skip-download" not in cmd and shutil.disk_usage(folder).free < 2 * 1024**3:
                raise LowSpace(SPACE_MESSAGE)
            if time.monotonic() >= deadline:
                raise TimeoutError("ดาวน์โหลดเกินเวลาที่กำหนด")
            try:
                _, err = proc.communicate(timeout=0.5)
                break
            except subprocess.TimeoutExpired as exc:
                if "--skip-download" not in cmd:
                    progress.download(exc.output)
                continue
    finally:
        if proc.poll() is None:
            stop(proc)
    return proc.returncode, err


def download_error(details):
    # Never save raw stderr, signed media URLs or query strings.
    detail = details.lower()
    if "no space" in detail:
        return "พื้นที่เก็บไฟล์ไม่เพียงพอ"
    if "private video" in detail or "members-only" in detail:
        return "วิดีโอส่วนตัวหรือเฉพาะสมาชิก ต้องใช้ไฟล์จากเจ้าของ"
    if "sign in" in detail or "login required" in detail:
        return "YouTube ขอให้ยืนยันการเข้าถึง โปรดนำเข้าไฟล์ที่คุณมีสิทธิ์ใช้งาน"
    if "http error 429" in detail or "too many requests" in detail:
        return "YouTube จำกัดจำนวนคำขอ (HTTP 429) กรุณารอสักครู่แล้วลองใหม่"
    if "http error 403" in detail or "403 forbidden" in detail:
        return "YouTube ปฏิเสธการรับไฟล์ (HTTP 403) ลองใหม่ภายหลังหรือนำเข้าไฟล์ที่มีสิทธิ์"
    if "requested format is not available" in detail or "no video formats" in detail:
        return "ไม่พบรูปแบบภาพและเสียงที่ดาวน์โหลดได้ ตรวจสอบว่าวิดีโอพร้อมให้รับชมหรือยัง"
    if "timed out" in detail or "unable to download webpage" in detail:
        return "เชื่อมต่อ YouTube ไม่สำเร็จ ตรวจสอบเครือข่ายแล้วลองใหม่"
    return "ดาวน์โหลดไม่ได้ ตรวจสอบลิงก์ การถ่ายทอดสด หรือการเชื่อมต่อ YouTube"


def digest(path, cancel):
    sha = hashlib.sha256()
    total = path.stat().st_size
    with path.open("rb") as f:
        while chunk := f.read(4 * 1024 * 1024):
            if cancel():
                raise Cancelled()
            sha.update(chunk)
            progress.report("ตรวจสอบไฟล์", f.tell(), total)
    return sha.hexdigest()


def probe(source, cancel):
    raw, _ = media.run(
        source.parent,
        [
            "ffprobe",
            "-v",
            "error",
            "-select_streams",
            "V:0",
            "-show_entries",
            "stream=codec_type:format=duration",
            "-of",
            "json",
            source,
        ],
        cancel,
        timeout=45,
    )
    info = json.loads(raw)
    length = float(info.get("format", {}).get("duration") or 0)
    if not info.get("streams") or not math.isfinite(length) or length <= 0:
        raise ValueError("FFprobe ไม่พบวิดีโอที่เล่นได้")
    return length


def download(engine, video, cancel):
    output = location(engine, video)
    output.parent.mkdir(exist_ok=True)
    if output.parent.is_symlink() or output.is_symlink():
        raise ValueError("ตำแหน่งดาวน์โหลดไม่ปลอดภัย")
    with engine.db() as db:
        row = db.execute("SELECT downloaded_at,sha FROM downloads WHERE video=?", (video,)).fetchone()
    if row["downloaded_at"]:
        return
    with tempfile.TemporaryDirectory(prefix="fetch-", dir=output.parent) as temp:
        if output.exists():
            if not row["sha"] or digest(output, cancel) != row["sha"]:
                raise ValueError("พบไฟล์อื่นในตำแหน่งดาวน์โหลด จะไม่เขียนทับ")
            source, sha = output, row["sha"]
        else:
            fetch_file(Path(temp), video, cancel)
            source = Path(temp) / "video.mp4"
            sha = digest(source, cancel)
        progress.report("ตรวจรูปแบบและความยาว")
        length = probe(source, cancel)
        if cancel():
            raise Cancelled()
        if source != output:
            # Store provenance before publishing the file so interrupted jobs can recover it.
            with engine.db() as db:
                db.execute("UPDATE downloads SET sha=? WHERE video=?", (sha, video))
            if output.exists() or output.is_symlink() or output.parent.is_symlink():
                raise ValueError("พบไฟล์อื่นในตำแหน่งดาวน์โหลด จะไม่เขียนทับ")
            source.replace(output)
        with engine.db() as db:
            db.execute(
                "UPDATE downloads SET downloaded_at=CAST(strftime('%s','now') AS INTEGER),duration=? WHERE video=?",
                (max(1, round(length)), video),
            )
            db.execute(
                "UPDATE inbox SET duration=?,selected=0,broadcast='' WHERE id=?",
                (max(1, round(length)), video),
            )


def import_video(engine, video, rule=None, cancel=None):
    path = location(engine, video)
    with engine.db() as db:
        row = db.execute(
            """SELECT d.* FROM downloads d JOIN jobs j ON j.id=d.job
                        WHERE video=? AND j.state='COMPLETED'""",
            (video,),
        ).fetchone()
    if not row:
        raise ValueError("ยังดาวน์โหลดไม่สำเร็จ")
    if row["project"]:
        return {"id": row["project"]}
    if row["cleaned_at"] or not present(engine, video) or path.parent.is_symlink():
        raise ValueError("ไม่พบไฟล์ที่ดาวน์โหลด")
    sha = digest(path, cancel or engine.halt.is_set)
    if not row["sha"] or sha != row["sha"]:
        raise ValueError("ยืนยันต้นฉบับไม่ได้ กรุณานำเข้าเป็นไฟล์แยก")
    cfg = engine.config()
    rule = rule or cfg.get("editing_rule")
    if cancel and (cancel() or (cfg.get("editing_rule") or {}).get("workflow") == "MANUAL"):
        raise Cancelled()
    return engine.create(
        row["title"],
        None,
        sha,
        "",
        cfg["mode"],
        rule["preferences"] if rule else "",
        rule["count"] if rule else 3,
        managed=video,
        editing_rule=rule,
    )


def link_project(db, video, pid):
    if db.execute(
        "UPDATE downloads SET project=?,cleanup_due=CAST(strftime('%s','now') AS INTEGER) WHERE video=? AND project IS NULL",
        (pid, video),
    ).rowcount:
        db.execute(
            "INSERT INTO download_log(video,ts,event) VALUES(?,CAST(strftime('%s','now') AS INTEGER),'PROJECT')",
            (video,),
        )


def ready(db, pid):
    row = db.execute("SELECT data FROM projects WHERE id=?", (pid,)).fetchone()
    if (
        not row
        or db.execute(
            """SELECT 1 FROM jobs WHERE pid=? AND state NOT IN
                              ('COMPLETED','FAILED','CANCELLED')""",
            (pid,),
        ).fetchone()
    ):
        return
    p = json.loads(row[0])
    highlights = (p["plan"] or {}).get("highlights", [])
    outputs = {o.get("index"): o for o in p["outputs"] if o["revision"] == p["revision"]}
    if not highlights or not all(i in outputs for i in range(len(highlights))):
        return
    for i, h in enumerate(highlights):
        o = outputs[i]
        match = re.fullmatch(r"out-(\d+)", o["path"])
        job = (
            match
            and db.execute(
                """SELECT params FROM jobs WHERE id=? AND pid=?
                    AND kind='RENDER' AND state='COMPLETED'""",
                (match[1], pid),
            ).fetchone()
        )
        expected = {"index": i, "revision": p["revision"], "highlight": h}
        if o.get("render") is not None:
            expected["render"] = o["render"]
        if not job or json.loads(job[0]) != expected:
            return
    return p, [outputs[i]["path"] for i in range(len(highlights))]


def fingerprint(path):
    st = path.stat()
    return st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns


def cleanup(engine):
    # Only consider app-owned sources linked to a successful render. Recheck under lock after slow I/O.
    with engine.db() as db:
        row = db.execute("""SELECT * FROM downloads WHERE cleanup_due<=CAST(strftime('%s','now') AS INTEGER)
                        AND cleaned_at IS NULL LIMIT 1""").fetchone()
        if not row:
            row = db.execute("""SELECT id AS project,NULL AS video,hash AS sha FROM projects
                JOIN upload_cleanup ON pid=id WHERE due<=CAST(strftime('%s','now') AS INTEGER)
                AND json_extract(data,'$.auto_upload')=1 AND json_extract(data,'$.cleaned_at') IS NULL LIMIT 1""").fetchone()
            if not row:
                return False
        pid, video = row["project"], row["video"]
        plan = ready(db, pid)
        if not plan:
            if not video:
                db.execute("DELETE FROM upload_cleanup WHERE pid=?", (pid,))
            db.execute("UPDATE downloads SET cleanup_due=NULL WHERE video=?", (video,))
            return False
    p, paths = plan
    path = location(engine, video) if video else engine.root / pid / "source"
    try:
        if (
            not re.fullmatch(r"[0-9a-f]{32}", pid)
            or not row["sha"]
            or path.parent.is_symlink()
            or path.is_symlink()
        ):
            raise ValueError("ยืนยันตำแหน่งต้นฉบับไม่ได้")
        if path.exists():
            original = fingerprint(path)
            if digest(path, engine.halt.is_set) != row["sha"]:
                raise ValueError("ไฟล์ต้นฉบับเปลี่ยนไป จึงเก็บไฟล์ไว้")
        else:
            original = None
        stamps = {}
        for name, h in zip(paths, p["plan"]["highlights"], strict=True):
            folder = engine.root / pid / name
            if folder.parent.is_symlink() or folder.is_symlink():
                raise ValueError("ตำแหน่งไฟล์ผลลัพธ์ไม่ปลอดภัย")
            for f in ("clip.mp4", "cover.jpg", "sub.srt", "plan.json"):
                target = folder / f
                if not target.is_file() or target.is_symlink() or not target.stat().st_size:
                    raise ValueError("ไฟล์ผลลัพธ์ไม่ครบ จึงเก็บต้นฉบับไว้")
                stamps[target] = fingerprint(target)
            if abs(probe(folder / "clip.mp4", engine.halt.is_set) - (h["end"] - h["start"])) > 0.5:
                raise ValueError("ความยาวคลิปไม่ตรงแผน จึงเก็บต้นฉบับไว้")
        with engine.db() as db:
            if ready(db, pid) != plan:
                return False
            if any(fingerprint(f) != stamp for f, stamp in stamps.items()):
                raise ValueError("ไฟล์ผลลัพธ์เปลี่ยนระหว่างตรวจสอบ")
            if original is not None:
                current = fingerprint(path)
                if path.is_symlink() or path.parent.is_symlink() or original != current:
                    raise ValueError("ไฟล์ต้นฉบับเปลี่ยนระหว่างตรวจสอบ")
                path.unlink()
            elif path.exists():
                raise ValueError("ตำแหน่งต้นฉบับมีไฟล์ใหม่")
            ts = int(time.time())
            db.execute(
                "UPDATE downloads SET cleaned_at=?,cleanup_due=NULL,cleanup_error=NULL WHERE video=?",
                (ts, video),
            )
            if p.get("managed") == video:
                p["cleaned_at"] = ts
                p.pop("cleanup_error", None)
                engine.save(db, p)
            if not video:
                db.execute("DELETE FROM upload_cleanup WHERE pid=?", (pid,))
                return True
            db.execute(
                "INSERT INTO download_log(video,ts,event,detail) VALUES(?,?,?,?)",
                (video, ts, "CLEANED", "" if original else "ไม่พบไฟล์ต้นฉบับเมื่อเก็บงาน"),
            )
    except Cancelled:
        return False
    except (OSError, ValueError, TimeoutError) as exc:
        with engine.db() as db:
            msg = str(exc)[:300]
            if not video:
                db.execute("UPDATE upload_cleanup SET due=? WHERE pid=?", (int(time.time()) + 600, pid))
                latest = engine.get(pid)
                if not latest.get("cleaned_at"):
                    latest["cleanup_error"] = msg
                    engine.save(db, latest)
                return True
            db.execute(
                "UPDATE downloads SET cleanup_due=CAST(strftime('%s','now') AS INTEGER)+600,cleanup_error=? WHERE video=?",
                (msg, video),
            )
            if msg != row["cleanup_error"]:
                db.execute(
                    "INSERT INTO download_log(video,ts,event,detail) VALUES(?,CAST(strftime('%s','now') AS INTEGER),'KEPT',?)",
                    (video, msg),
                )
    return True


def ensure_idle(db, pid):
    if (
        pid
        and db.execute(
            "SELECT 1 FROM jobs WHERE pid=? AND state IN ('QUEUED','RUNNING','WAITING_FOR_CODEX','WAITING_FOR_BUDGET')",
            (pid,),
        ).fetchone()
    ):
        raise ValueError("มีงานใช้ไฟล์นี้อยู่ กรุณารอให้งานเสร็จหรือยกเลิกงานก่อน")


def remove_original(engine, *, video=None, pid=None):
    """Delete only the verified managed download or the app's copy of an upload."""

    def lookup(db):
        if video:
            row = db.execute(
                """SELECT d.project,d.sha FROM downloads d JOIN jobs j ON d.job=j.id
                LEFT JOIN jobs a ON d.import_job=a.id WHERE d.video=? AND d.downloaded_at IS NOT NULL
                AND d.cleaned_at IS NULL AND j.state='COMPLETED' AND coalesce(a.state,'') NOT IN ('RUNNING','QUEUED')""",
                (video,),
            ).fetchone()
            if not row:
                raise ValueError("ไม่มีต้นฉบับที่ลบได้ หรือกำลังนำเข้าไฟล์")
            project, sha = row
            path = location(engine, video)
        else:
            row = db.execute("SELECT data,hash FROM projects WHERE id=?", (pid,)).fetchone()
            if not row or not re.fullmatch(r"[a-f0-9]{32}", pid or ""):
                raise ValueError("ไม่พบโปรเจกต์")
            p = json.loads(row[0])
            if p.get("managed") or p.get("cleaned_at") or not p["video"]:
                raise ValueError("ไม่พบไฟล์นำเข้า")
            project, sha, path = pid, row[1], engine.root / pid / "source"
        ensure_idle(db, project)
        if not sha or path.parent.is_symlink() or path.is_symlink() or not path.is_file():
            raise ValueError("ยืนยันต้นฉบับไม่ได้")
        return project, sha, path, fingerprint(path)

    with engine.db() as db:
        state = lookup(db)
    project, sha, path, _ = state
    if digest(path, engine.halt.is_set) != sha:
        raise ValueError("ไฟล์ต้นฉบับเปลี่ยนไป จึงไม่ลบ")
    with engine.db() as db:
        if lookup(db) != state:
            raise ValueError("สถานะไฟล์เปลี่ยน กรุณาลองใหม่")
        ts = int(time.time())
        if video:
            db.execute(
                "UPDATE downloads SET cleaned_at=?,cleanup_due=NULL,cleanup_error=NULL WHERE video=?",
                (ts, video),
            )
            db.execute("INSERT INTO download_log(video,ts,event) VALUES(?,?,'REMOVED')", (video, ts))
        if project:
            p = engine.get(project)
            if p.get("managed") == video:
                db.execute("DELETE FROM upload_cleanup WHERE pid=?", (project,))
                p.pop("cleanup_error", None)
                p.update(cleaned_at=ts, removed_manually=True)
                engine.save(db, p)
                db.execute(
                    "UPDATE jobs SET state='CANCELLED',cancel=1,updated=? WHERE pid=? AND state='WAITING_FOR_TRANSCRIPT'",
                    (ts, project),
                )
        path.unlink()
    return {"removed": True}


def remove_clip(engine, jid):
    with engine.db() as db:
        if (
            db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='uploads'").fetchone()
            and db.execute(
                "SELECT 1 FROM uploads WHERE job=? AND state IN ('SCHEDULED','DUE','BLOCKED','OPENING','CHOOSE','READY','SENDING','ATTACHED','PUBLISHING')",
                (jid,),
            ).fetchone()
        ):
            raise ValueError("ตรวจสอบหรือยกเลิกการอัปโหลดก่อนลบคลิป")
        row = db.execute(
            "SELECT pid FROM jobs WHERE id=? AND kind='RENDER' AND state='COMPLETED'", (jid,)
        ).fetchone()
        if not row or not re.fullmatch(r"[a-f0-9]{32}", row[0]):
            raise ValueError("ไม่พบงานตัดต่อ")
        pid = row[0]
        ensure_idle(db, pid)
        p = engine.get(pid)
        name = f"out-{jid}"
        folder = engine.root / pid / name
        if (
            not any(o["path"] == name for o in p["outputs"])
            or folder.parent.is_symlink()
            or folder.is_symlink()
            or not folder.is_dir()
        ):
            raise ValueError("ไม่พบคลิปที่ตัดแล้ว")
        allowed = {"clip.mp4", "cover.jpg", "plan.json", "sub.srt", "title.ass", "watermark.ass"}
        if any(f.is_symlink() or not f.is_file() or f.name not in allowed for f in folder.iterdir()):
            raise ValueError("พบไฟล์อื่นในโฟลเดอร์ จึงไม่ลบ")
        p["outputs"] = [o for o in p["outputs"] if o["path"] != name]
        engine.save(db, p)
        shutil.rmtree(folder)
    return {"removed": True}
