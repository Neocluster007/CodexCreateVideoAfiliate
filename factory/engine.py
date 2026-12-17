"""Single-process SQLite scheduler for downloads, preparation, rendering and Codex."""

import hashlib
import json
import os
import shutil
import sqlite3
import threading
import time
import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

import jsonschema

from . import (
    affiliates,
    analytics,
    autopost,
    codex,
    director,
    editing,
    feeds,
    focus,
    growth,
    media,
    progress,
    series,
    videos,
)

JOB_GROUP = "CASE kind WHEN 'DOWNLOAD' THEN 'download' WHEN 'TEST' THEN 'test' ELSE 'editing' END"
TZ = timezone(timedelta(hours=7))
MODES = ("ECONOMY", "BALANCED", "PREMIUM")
AI = ("STORY", "ANALYZE", "EDIT", "REVIEW", "TEST", "YOUTUBE", "AFFILIATE", "INSIGHTS")
WAIT = "WAITING_FOR_CODEX"
SUB = "WAITING_FOR_TRANSCRIPT"
MAX_RENDER_WORKERS = 3
DEFAULTS = {
    "render_workers": 2,
    "mode": "BALANCED",
    "model": "",
    "normal": 0,
    "premium": 0,
    "paused": False,
    "blocked": 0,
    "notice": "",
    "verified": "",
    "timeout": 180,
}
ROOT = Path(__file__).resolve().parents[1]
DATA = Path(os.getenv("AICF_DATA", ROOT / "data")).resolve()


def dump(o):
    return json.dumps(o, ensure_ascii=False, separators=(",", ":"))


def now():
    return int(time.time())


def day():
    return datetime.now(TZ).replace(hour=0, minute=0, second=0, microsecond=0)


class Engine:
    def __init__(self, root=DATA):
        self.root = root
        root.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()
        self.gate = threading.Lock()
        self.busy = 0
        self.marker = root / ".migration-hold"
        self.hold = (self.marker.read_text("ascii").strip() or "source") if self.marker.exists() else ""
        self.halt = threading.Event()
        self.threads = []
        self.progress = {}
        self.feed_wake = threading.Event()
        self.metadata_wake = threading.Event()
        self.feed_thread = None
        self.current_feed = None
        self.cli = {}
        self.windows = []
        self.checked = None
        with self.db() as db:
            db.executescript("""
            CREATE TABLE IF NOT EXISTS config(key TEXT PRIMARY KEY,value TEXT);
            CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,hash TEXT UNIQUE,data TEXT);
            CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY,pid TEXT,kind TEXT,lane TEXT,
              state TEXT,params TEXT,created INTEGER,updated INTEGER,tries INTEGER DEFAULT 0,
              due INTEGER DEFAULT 0,error TEXT DEFAULT '',result TEXT DEFAULT '',cancel INTEGER DEFAULT 0);
            CREATE TABLE IF NOT EXISTS cache(key TEXT PRIMARY KEY,result TEXT);
            CREATE TABLE IF NOT EXISTS usage(id INTEGER PRIMARY KEY,job INTEGER,pid TEXT,ts INTEGER,
              pool TEXT,model TEXT,tokens INTEGER,hits INTEGER,clips INTEGER,details TEXT);
            CREATE INDEX IF NOT EXISTS pending ON jobs(lane,state,due);
            CREATE TABLE IF NOT EXISTS feeds(channel TEXT PRIMARY KEY,last INTEGER DEFAULT 0,error TEXT DEFAULT '');
            CREATE TABLE IF NOT EXISTS inbox(id TEXT PRIMARY KEY,channel TEXT,title TEXT,ts INTEGER);
            """)
            analytics.migrate(db)
            growth.migrate(db)
            affiliates.migrate(db)
            feeds.migrate(db)
            videos.migrate(db)
            series.migrate(db)
            # Keep queued work, snapshots and job IDs from the former shared media lane.
            db.execute("UPDATE jobs SET lane='render' WHERE lane='media' AND kind='RENDER'")
            db.execute(
                "CREATE INDEX IF NOT EXISTS running_by_project ON jobs(pid,kind) WHERE state='RUNNING'"
            )
            db.execute(
                "UPDATE jobs SET state=CASE WHEN cancel THEN 'CANCELLED' ELSE 'QUEUED' END WHERE state='RUNNING'"
            )

    @contextmanager
    def activity(self, allow_target=False):
        """Count in-flight writes so a migration can freeze between jobs, never mid-job."""
        with self.gate:
            allowed = not self.hold or (allow_target and self.hold == "target")
            if allowed:
                self.busy += 1
        try:
            yield allowed
        finally:
            if allowed:
                with self.gate:
                    self.busy -= 1

    @contextmanager
    def db(self):
        with self.lock:
            db = sqlite3.connect(self.root / "factory.sqlite", timeout=20)
            db.row_factory = sqlite3.Row
            try:
                with db:
                    yield db
            finally:
                db.close()

    def config(self):
        with self.db() as db:
            return {**DEFAULTS, **{r[0]: json.loads(r[1]) for r in db.execute("SELECT * FROM config")}}

    def configure(self, **kw):
        with self.db() as db:
            db.executemany(
                "INSERT OR REPLACE INTO config VALUES(?,?)", [(k, dump(v)) for k, v in kw.items()]
            )

    def refresh(self):
        self.cli = codex.inspect_cli()
        models = self.cli.get("models", {})
        if not self.config()["model"] and models:
            self.configure(model="gpt-6.2-sol" if "gpt-6.2-sol" in models else next(iter(models)))
        self.read_limits()

    def read_limits(self):
        try:
            self.windows = codex.limits() if self.cli.get("login") else []
        except (OSError, ValueError, RuntimeError):
            self.windows = []
        self.checked = now()

    def submit(self, db, pid, kind, params=None, state="QUEUED"):
        due = 0
        if kind in AI and state == "QUEUED":
            blocked = db.execute("SELECT value FROM config WHERE key='blocked'").fetchone()
            if blocked and int(blocked[0]) > now():
                state, due = WAIT, int(blocked[0])
        return db.execute(
            """INSERT INTO jobs(pid,kind,lane,state,params,created,updated,due)
                VALUES(?,?,?,?,?,?,?,?)""",
            (
                pid,
                kind,
                "ai"
                if kind in AI
                else {"DOWNLOAD": "download", "RENDER": "render", "ANIMATE": "render"}.get(
                    kind, "media"
                ),
                state,
                dump(params or {}),
                now(),
                now(),
                due,
            ),
        ).lastrowid

    def get(self, pid):
        with self.db() as db:
            row = db.execute("SELECT data FROM projects WHERE id=?", (pid,)).fetchone()
            if not row:
                raise ValueError("Project not found")
            return json.loads(row[0])

    def save(self, db, p):
        db.execute("UPDATE projects SET data=? WHERE id=?", (dump(p), p["id"]))

    def create(
        self, name, src, sha, subs, mode, prefs, count, owner="", managed=None, editing_rule=None
    ):
        rows = director.parse_subs(subs) if subs else []
        if subs and not rows:
            raise ValueError("Expected valid SRT or VTT")
        with self.db() as db:
            exists = db.execute("SELECT id FROM projects WHERE hash=?", (sha,)).fetchone()
            if exists:
                if managed:
                    videos.link_project(db, managed, exists[0])
                return {"id": exists[0], "duplicate": True}
            pid = uuid.uuid4().hex
            folder = self.root / pid
            folder.mkdir()
            if src:
                current = editing.current(db)
                if current and current["workflow"] == "AUTO" and editing_rule is None:
                    editing_rule = current
                    count = current["count"]
                    prefs = prefs or current["preferences"]
                src.replace(folder / "source")
            p = {
                "id": pid,
                "name": name,
                "video": bool(src or managed),
                "managed": managed,
                "auto_upload": bool(src and editing_rule and editing_rule["workflow"] == "AUTO"),
                "editing_rule": editing_rule,
                "mode": mode,
                "prefs": prefs,
                "count": count,
                "created": now(),
                "rows": rows,
                "owner": owner,
                "source": "SRT/VTT" if rows else "",
                "meta": {},
                "signals": {},
                "plan": None,
                "used": [],
                "outputs": [],
                "history": [],
                "revision": 0,
            }
            db.execute("INSERT INTO projects VALUES(?,?,?)", (pid, sha, dump(p)))
            if managed:
                videos.link_project(db, managed, pid)
            elif src:
                for r in db.execute(
                    "SELECT video FROM downloads WHERE sha=? AND downloaded_at IS NOT NULL AND cleaned_at IS NULL",
                    (sha,),
                ).fetchall():
                    videos.link_project(db, r[0], pid)
            self.submit(db, pid, "PREPARE")
            return {"id": pid, "duplicate": False}

    def queue_render(self, db, p, index, options=None):
        defaults = (p.get("editing_rule") or {}).get("render", {})
        opts = editing.RenderOptions.model_validate(options if options is not None else defaults)
        params = {
            "index": index,
            "revision": p["revision"],
            "highlight": p["plan"]["highlights"][index],
            "render": opts.model_dump(),
        }
        if not db.execute(
            "SELECT 1 FROM jobs WHERE pid=? AND kind='RENDER' AND params=? AND state IN ('RUNNING','QUEUED')",
            (p["id"], dump(params)),
        ).fetchone():
            jid = self.submit(db, p["id"], "RENDER", params)
            if opts.people and focus.key(params["highlight"]) not in p.get("person_tracks", {}):
                db.execute("UPDATE jobs SET lane='ai' WHERE id=?", (jid,))

    def change_render(self, jid, options):
        with self.db() as db:
            row = db.execute(
                "SELECT pid,params FROM jobs WHERE id=? AND kind='RENDER' AND state IN ('QUEUED','FAILED')",
                (jid,),
            ).fetchone()
            if not row:
                raise ValueError("แก้ได้เฉพาะงานเรนเดอร์ที่ยังรอคิวหรือล้มเหลว")
            params = json.loads(row["params"])
            params["render"] = editing.RenderOptions.model_validate(options).model_dump()
            if db.execute(
                "SELECT 1 FROM jobs WHERE pid=? AND kind='RENDER' AND id!=? AND params=? AND state IN ('QUEUED','RUNNING')",
                (row["pid"], jid, dump(params)),
            ).fetchone():
                raise ValueError("มีงานแบบเดียวกันในคิวแล้ว")
            project = self.get(row["pid"])
            if project.get("cleaned_at"):
                raise ValueError("ลบต้นฉบับแล้ว")
            needs_focus = editing.RenderOptions.model_validate(options).people and focus.key(
                params["highlight"]
            ) not in project.get("person_tracks", {})
            db.execute(
                "UPDATE jobs SET params=?,updated=?,lane=? WHERE id=?",
                (dump(params), now(), "ai" if needs_focus else "render", jid),
            )

    def action(self, pid, action, text="", index=0, options=None, revision=None):
        with self.lock:
            p = self.get(pid)
            if p.get("cleaned_at"):
                raise ValueError("ลบต้นฉบับแล้ว เปิดดูผลลัพธ์ที่ยังอยู่ได้")
            with self.db() as db:
                if (
                    action != "render"
                    and db.execute(
                        "SELECT 1 FROM jobs WHERE pid=? AND state IN ('QUEUED','RUNNING',?,'WAITING_FOR_BUDGET')",
                        (pid, WAIT),
                    ).fetchone()
                ):
                    raise ValueError("Project has pending jobs")
                if action == "find_subtitles":
                    if (
                        not p.get("managed")
                        or p.get("rows")
                        or not db.execute(
                            "SELECT 1 FROM jobs WHERE pid=? AND state=? AND kind='ANALYZE'", (pid, SUB)
                        ).fetchone()
                    ):
                        raise ValueError("โปรเจกต์นี้ไม่ได้รอซับจาก YouTube")
                    return self.submit(db, pid, "PREPARE")
                if action == "transcript":
                    rows = director.owner_text(text)
                    if not rows:
                        raise ValueError("Empty transcript")
                    if (
                        p["video"]
                        and rows[0][1] is not None
                        and p["meta"]
                        and any(r[2] > p["meta"]["duration"] + 0.1 for r in rows)
                    ):
                        raise ValueError("Subtitle exceeds video length")
                    db.execute(
                        "UPDATE jobs SET state='CANCELLED' WHERE pid=? AND state IN (?, 'FAILED')",
                        (pid, SUB),
                    )
                    p.update(rows=rows, source="Uploaded", plan=None, used=[], owner="")
                    p.pop("selection", None)
                    self.save(db, p)
                    return self.submit(db, pid, "PREPARE")
                if not p["plan"]:
                    raise ValueError("No approved plan")
                if action == "render":
                    if revision is not None and revision != p["revision"]:
                        raise ValueError("แผนเปลี่ยนแล้ว เปิดโปรเจกต์อีกครั้งเพื่อเลือกช่วงล่าสุด")
                    if not p["video"] or p["rows"][0][1] is None:
                        raise ValueError("Video and timestamps required")
                    if not -1 <= index < len(p["plan"]["highlights"]):
                        raise ValueError("Invalid highlight")
                    for i in range(len(p["plan"]["highlights"])) if index == -1 else [index]:
                        self.queue_render(db, p, i, options)
                    return
                if action == "more" and p["rows"][0][1] is not None:
                    return self.submit(db, pid, "ANALYZE", {"more": True})
                if action in ("edit", "review"):
                    if action == "review" and p["mode"] != "PREMIUM":
                        raise ValueError("Premium review only")
                    if action == "edit" and not text.strip():
                        raise ValueError("Enter an editing request")
                    return self.submit(db, pid, action.upper(), {"text": text[:1500]})
                raise ValueError("Unknown action")

    def source(self, p):
        return videos.location(self, p["managed"]) if p.get("managed") else "source"

    def prepare(self, p, cancel):
        folder = self.root / p["id"]
        if p["video"] and not p["meta"]:
            p["meta"], embedded = media.inspect(folder, cancel, self.source(p))
            if not p["rows"] and embedded:
                p.update(rows=embedded, source="Embedded")
        if not p["rows"] and p.get("managed") and not p["owner"]:
            published = videos.existing_subtitles(folder, p["managed"], cancel)
            if published:
                rows, source = published
                p.update(rows=rows, source=source)
        if not p["rows"] and p["owner"]:
            p.update(rows=director.owner_text(p["owner"]), source="Owner")
        p["owner"] = ""
        if p["rows"] and p["rows"][0][1] is not None and p["video"]:
            end = p["meta"]["duration"]
            if any(r[2] > end + 0.1 for r in p["rows"]):
                p.update(rows=[], source="Subtitle exceeds video length")
        speech = (
            not p["rows"]
            and p["meta"].get("audio")
            and codex.transcription_input(self.cli, self.config()["model"])
        )
        if p["video"] and (p["rows"] or speech) and not p["signals"]:
            # Checkpoint lengthy sources so a restart never has to fetch captions again.
            with self.db() as db:
                self.save(db, p)
            p["signals"] = media.signals(folder, p["meta"], p["mode"], cancel, self.source(p))
        with self.db() as db:
            self.save(db, p)
            waiting = db.execute(
                "SELECT id FROM jobs WHERE pid=? AND kind='ANALYZE' AND state=?", (p["id"], SUB)
            ).fetchone()
            if p["rows"] or speech:
                if waiting:
                    db.execute(
                        "UPDATE jobs SET state='QUEUED', updated=?, due=0, error='' WHERE id=?",
                        (now(), waiting[0]),
                    )
                else:
                    self.submit(db, p["id"], "ANALYZE")
            elif not waiting:
                self.submit(db, p["id"], "ANALYZE", state=SUB)
            if p.get("managed") and not p["rows"] and not speech:
                # Retry recently published captions at most three times, then leave manual retry available.
                delays = (900, 3600, 21600)
                attempt = p.get("caption_attempt", 0)
                due = now() + delays[attempt] if attempt < len(delays) else -1
                p["caption_attempt"] = attempt + 1
                self.save(db, p)
                db.execute(
                    "UPDATE jobs SET due=? WHERE pid=? AND state=? AND kind='ANALYZE'",
                    (due, p["id"], SUB),
                )

    def check_waiting_captions(self, db):
        # Legacy projects have due=0. A retry uses the same ANALYZE job once captions arrive.
        row = db.execute(
            """SELECT j.pid FROM jobs j JOIN projects p ON j.pid=p.id
                WHERE j.state=? AND j.kind='ANALYZE' AND j.due BETWEEN 0 AND ?
                AND json_extract(p.data,'$.managed') IS NOT NULL
                AND json_array_length(p.data,'$.rows')=0
                AND NOT EXISTS (SELECT 1 FROM jobs a WHERE a.pid=j.pid AND a.state IN ('RUNNING','QUEUED'))
                ORDER BY j.id LIMIT 1""",
            (SUB, now()),
        ).fetchone()
        if row:
            db.execute("UPDATE jobs SET due=-1 WHERE pid=? AND state=?", (row[0], SUB))
            self.submit(db, row[0], "PREPARE")

    def ask(self, job, p, cfg, cancel, prompt, schema, images, speech=None):
        """Share limits, billing records and caching across planning and person framing."""
        model = cfg["model"]
        test = job["kind"] == "TEST"
        folder = self.root / p["id"]
        pool = "premium" if p["mode"] == "PREMIUM" else "normal"
        digest = hashlib.sha256((model + prompt + dump(schema)).encode())
        if speech:
            with self.db() as db:
                digest.update(
                    db.execute("SELECT hash FROM projects WHERE id=?", (p["id"],)).fetchone()[0].encode()
                )
        for image in images:
            digest.update(image.read_bytes())
        key = digest.hexdigest()
        with self.db() as db:
            saved = db.execute("SELECT result FROM cache WHERE key=?", (key,)).fetchone()
            spent = db.execute(
                "SELECT coalesce(sum(tokens),0) FROM usage WHERE pool=? AND ts>=?",
                (pool, day().timestamp()),
            ).fetchone()[0]
        hit = bool(saved and not test and not cfg.get("topic_art"))
        if not hit and cfg[pool] and spent >= cfg[pool]:
            self.finish(
                job, "WAITING_FOR_BUDGET", "Daily budget reached", int(day().timestamp()) + 86400
            )
            return
        if not hit and (not self.cli.get("ready") or model not in self.cli["models"]):
            raise RuntimeError("Check CLI, ChatGPT login and model in Control Center")
        with self.db() as db:
            uid = db.execute(
                "INSERT INTO usage(job,pid,ts,pool,model,tokens,hits,clips,details) VALUES(?,?,?,?,?,?,?,?,?)",
                (job["id"], p["id"], now(), pool, model, 0 if hit else None, int(hit), 0, "{}"),
            ).lastrowid

        def record(u):
            with self.db() as db:
                db.execute(
                    "UPDATE usage SET tokens=?,details=? WHERE id=?",
                    (
                        u["input_tokens"] + u["output_tokens"]
                        if "input_tokens" in u and "output_tokens" in u
                        else None,
                        dump(u),
                        uid,
                    ),
                )

        if hit:
            result = json.loads(saved[0])
        elif speech:
            path = media.speech_file(folder, speech, cancel, self.source(p))
            try:
                result = codex.execute(
                    prompt,
                    model,
                    images,
                    cfg["timeout"],
                    cancel,
                    record,
                    schema,
                    attachment=(speech, path),
                )
            finally:
                path.unlink(missing_ok=True)
        else:
            options = {}
            if cfg.get("topic_research"):
                options["research"] = True
            if cfg.get("topic_art"):
                options["artwork"] = True
            result = codex.execute(
                prompt, model, images, cfg["timeout"], cancel, record, schema, **options
            )
        return result, key, uid, hit

    def request(self, job, p, cfg, cancel):
        if job["kind"] == "STORY":
            return series.write(self, job, cfg, cancel)
        if job["kind"] == "INSIGHTS":
            return analytics.evaluate(self, job, cfg, cancel)
        if job["kind"] == "AFFILIATE":
            return affiliates.evaluate(self, job, cfg, cancel)
        if job["kind"] == "YOUTUBE":
            return autopost.evaluate(self, job, cfg, cancel)
        params = json.loads(job["params"])
        kind = job["kind"]
        test = kind == "TEST"
        if test:
            rows = director.parse_subs(director.SAMPLE.read_text(encoding="utf8"))
            p = {
                "id": "",
                "rows": rows,
                "mode": "ECONOMY",
                "count": 3,
                "signals": {},
                "prefs": "",
                "used": [],
            }
        folder = self.root / p["id"]
        rows = p["rows"]
        speech = codex.transcription_input(self.cli, cfg["model"]) if not rows else None
        if not rows and not speech:
            self.finish(job, SUB)
            return
        untimed = bool(rows) and rows[0][1] is None
        schema = director.UNTIMED if untimed else director.SCHEMA
        if speech:
            schema = director.SPEECH
        used = p["used"] if params.get("more") else []
        model = cfg["model"]
        images = []
        context = p["signals"].copy()
        if kind in ("EDIT", "REVIEW"):
            # Prior plan and boundaries suffice for a revision. Never resend the full transcript.
            context = {"previous": p["plan"], "request": params.get("text"), "task": kind}
            reduced = [r[:3] for r in rows]
            if kind == "REVIEW" and p["outputs"]:
                images = [folder / o["path"] / "cover.jpg" for o in p["outputs"][-4:]]
                context["review"] = "Inspect supplied rendered covers. Return an improved plan."
        else:
            reduced = [r for r in rows if not any(r[1] < b and a < r[2] for a, b in used)]
            if used and not reduced:
                raise ValueError("ใช้ช่วงเวลาทั้งหมดแล้ว ไม่มีช่วงใหม่ให้วิเคราะห์")
            images = [folder / f"frame{i}.jpg" for i in range(len(context.get("frame_sec", [])))]
        if "image" not in self.cli.get("models", {}).get(model, []) or "image" not in self.cli.get(
            "formats", []
        ):
            images = []
            context.pop("frame_sec", None)
        if p.get("editing_rule"):
            rule = p["editing_rule"]
            context["highlight_duration_seconds"] = [rule["minimum"], rule["maximum"]]
        prompt = director.make_prompt(reduced, p["count"], p["mode"], p["prefs"], used, context)
        if p.get("editing_rule") and not untimed:
            prompt += "\nPrefer highlights within highlight_duration_seconds (inclusive). Never pad or invent speech. Score quality independently."
        if untimed:
            prompt += "\nNo timecodes. Return first_id and last_id only. Never guess times."
        if speech:
            prompt += "\nTranscribe only audible speech into timestamped segments (seconds). Use consecutive IDs from 1. Then plan highlights on those boundaries. If unclear return two empty arrays. Never invent speech."
        rules = autopost.active_rules(cfg)
        if not test and schema is director.SCHEMA and rules:
            timed = any(r.get("ai_times") for r in rules.values())
            improved = any(r.get("growth") for r in rules.values())
            schema = autopost.highlight_schema(timed, improved)
            if improved:
                examples = []
                if rules.get("youtube", {}).get("growth"):
                    with self.db() as db:
                        examples = growth.examples(db, rules["youtube"]["destination"])
                prompt = (
                    growth.GUIDE
                    + ("Studio examples: " + dump(examples) + "\n" if examples else "")
                    + prompt
                )
            prompt = (
                autopost.review_prompt(rules)
                + (autopost.PERIOD_PROMPT if timed else "")
                + "\nReturn this assessment in each highlight.youtube.\n"
                + prompt
            )
        catalog = []
        if not test and not untimed and not speech:
            with self.db() as db:
                catalog = affiliates.catalogue(db)
            if catalog:
                fields = schema["properties"]["highlights"]["items"]["properties"]
                schema = director.obj(
                    highlights=director.arr(
                        director.obj(**fields, affiliate_pick=affiliates.choice(catalog)), 1, 12
                    )
                )
                prompt = (
                    affiliates.guidance(catalog) + "Put each selection in affiliate_pick.\n" + prompt
                )
        if len(prompt) > 240000:
            raise ValueError("Transcript too large. Split the source into shorter sections.")
        response = self.ask(job, p, cfg, cancel, prompt, schema, images, speech)
        if not response:
            return
        result, key, uid, hit = response
        plan = result
        if speech:
            rows = director.check_speech(result, p["meta"]["duration"])
            if not rows:
                self.finish(job, SUB)
                return
            p.update(rows=rows, source="Codex")
            plan = {"highlights": result["highlights"]}
        if cancel():
            raise codex.Cancelled()
        if untimed:
            director.check_untimed(plan, rows, p["count"])
        else:
            director.validate(
                plan,
                rows,
                p["count"],
                used,
                schema=director.SCHEMA if speech else schema,
            )
        if p["mode"] == "ECONOMY":
            for h in plan["highlights"]:
                h.update(framing="fit", zoom="none", subtitle_style="clean")
        if test and len(plan["highlights"]) < 2:
            raise ValueError("Expected multiple highlights")
        if not hit:
            self.configure(verified=model)
        with self.db() as db:
            db.execute("UPDATE usage SET clips=? WHERE id=?", (len(plan["highlights"]), uid))
            db.execute("INSERT OR REPLACE INTO cache VALUES(?,?)", (key, dump(result)))
            if catalog:
                for h in plan["highlights"]:
                    affiliates.remember(db, affiliates.match_key(catalog, h), h.pop("affiliate_pick"))
            if test:
                db.execute("UPDATE jobs SET result=? WHERE id=?", (dump(plan), job["id"]))
                return
            plan, auto = editing.decide(
                db,
                p,
                plan,
                kind == "ANALYZE"
                and not params.get("more")
                and not untimed
                and not p["plan"]
                and not p["outputs"],
            )
            p["plan"] = plan
            p["revision"] += 1
            if kind in ("EDIT", "REVIEW"):
                p["history"].append({"request": params["text"] or "Review", "revision": p["revision"]})
            if not untimed:
                for h in plan["highlights"]:
                    pair = [h["start"], h["end"]]
                    if pair not in p["used"]:
                        p["used"].append(pair)
            latest = json.loads(
                db.execute("SELECT data FROM projects WHERE id=?", (p["id"],)).fetchone()[0]
            )
            p["outputs"] = latest["outputs"]
            self.save(db, p)
            if auto:
                # Publish the plan, its renders and the successful analysis atomically on restart.
                db.execute(
                    "UPDATE jobs SET state='COMPLETED',updated=?,error='',due=0 WHERE id=?",
                    (now(), job["id"]),
                )
                for index in range(len(plan["highlights"])):
                    self.queue_render(db, p, index)
            if (
                untimed
                and p["video"]
                and not db.execute(
                    "SELECT 1 FROM jobs WHERE pid=? AND state=?", (p["id"], SUB)
                ).fetchone()
            ):
                self.submit(db, p["id"], "TIMECODES", state=SUB)

    def finish(self, job, state, error="", due=0):
        with self.db() as db:
            self.finish_job(db, job, state, error, due)

    def finish_job(self, db, job, state, error="", due=0):
        db.execute(
            "UPDATE jobs SET state=?,updated=?,error=?,due=? WHERE id=?",
            (state, now(), error[:500], due, job["id"]),
        )

        if state == "COMPLETED" and job["kind"] == "ANIMATE":
            db.execute("DELETE FROM edge_lines WHERE render=?", (job["id"],))
            db.execute("DELETE FROM gemini_lines WHERE render=?", (job["id"],))
            db.execute("DELETE FROM series_recordings WHERE render=?", (job["id"],))
        if state == "COMPLETED" and job["kind"] == "DOWNLOAD":
            editing.schedule(self, db, editing.current(db), job["id"])
        if state == "COMPLETED" and job["kind"] == "RENDER":
            db.execute(
                "UPDATE downloads SET cleanup_due=? WHERE project=? AND cleaned_at IS NULL",
                (now(), job["pid"]),
            )

            db.execute(
                """INSERT OR REPLACE INTO upload_cleanup(pid,due)
                SELECT id,? FROM projects WHERE id=? AND json_extract(data,'$.auto_upload')=1
                AND json_extract(data,'$.cleaned_at') IS NULL""",
                (now(), job["pid"]),
            )

    def tick(self, lane):
        if lane == "cleanup":
            return videos.cleanup(self)
        cfg = self.config()
        if lane == "ai" and cfg["blocked"] and cfg["blocked"] <= now():
            self.configure(blocked=0, notice="")
        if lane == "ai" and (cfg["paused"] or cfg["blocked"] > now()):
            return False
        with self.db() as db:
            if lane == "ai":
                db.execute(
                    "UPDATE jobs SET state='QUEUED' WHERE state IN (?, 'WAITING_FOR_BUDGET') AND due<=?",
                    (WAIT, now()),
                )
            if lane == "media":
                self.check_waiting_captions(db)
            # Decide capacity, select and claim under the same lock. Reducing the
            # limit lets active encoders finish without starting replacements.
            if lane == "render":
                active = db.execute(
                    "SELECT count(*) FROM jobs WHERE lane='render' AND state='RUNNING'"
                ).fetchone()[0]
                if active >= self.config()["render_workers"]:
                    return False
            # Only immutable render snapshots may share a project. Other stages
            # write shared project files and must finish before another stage starts.
            job = db.execute(
                """SELECT j.* FROM jobs j WHERE j.lane=? AND j.state='QUEUED' AND j.due<=?
                AND (j.pid='' OR NOT EXISTS (
                    SELECT 1 FROM jobs other WHERE other.pid=j.pid AND other.state='RUNNING'
                    AND (j.lane!='render' OR other.lane!='render')
                )) ORDER BY j.id LIMIT 1""",
                (lane, now()),
            ).fetchone()
            if not job:
                return False
            if lane == "download" and shutil.disk_usage(self.root).free < 2 * 1024**3:
                db.execute(
                    "UPDATE jobs SET error=?,due=? WHERE lane='download' AND state='QUEUED' AND due<=?",
                    (videos.SPACE_MESSAGE, now() + 30, now()),
                )
                return False
            db.execute(
                "UPDATE jobs SET state='RUNNING',error='',tries=tries+1,updated=? WHERE id=?",
                (now(), job["id"]),
            )

        def cancel():
            with self.db() as db:
                return self.halt.is_set() or bool(
                    db.execute("SELECT cancel FROM jobs WHERE id=?", (job["id"],)).fetchone()[0]
                )

        token = progress.sink.set(lambda value: self.progress.__setitem__(job["id"], value))
        progress.report(
            {
                "DOWNLOAD": "ตรวจรูปแบบดาวน์โหลด",
                "PREPARE": "ตรวจไฟล์และซับ",
                "AUTO_IMPORT": "นำเข้าวิดีโอ",
                "RENDER": "เตรียมตัดต่อ",
                "ANALYZE": "กำลังวิเคราะห์ไฮไลต์",
                "EDIT": "กำลังแก้แผน",
                "REVIEW": "กำลังตรวจแผน",
                "TEST": "กำลังทดสอบ Codex",
                "STORY": "Astra กำลังเขียนบท",
                "ANIMATE": "กำลังวาดแอนิเมชัน",
                "INSIGHTS": "กำลังวิเคราะห์ช่อง YouTube",
                "AFFILIATE": "กำลังเลือกลิงก์ให้แต่ละคลิป",
                "YOUTUBE": "กำลังประเมิน SEO และความน่าดู",
            }.get(job["kind"], "กำลังเริ่ม")
        )
        try:
            p = self.get(job["pid"]) if job["pid"] else None
            if lane == "ai":
                if job["kind"] == "RENDER":
                    focus.locate(self, job, p, cfg, cancel)
                    return True
                self.request(job, p, cfg, cancel)
                with self.db() as db:
                    status = db.execute("SELECT state FROM jobs WHERE id=?", (job["id"],)).fetchone()[0]
                    if status not in ("RUNNING", "COMPLETED"):
                        return True
                self.configure(blocked=0, notice="")
            elif job["kind"] == "ANIMATE":
                series.animate(self, job, cancel)
            elif job["kind"] == "DOWNLOAD":
                videos.download(self, json.loads(job["params"])["video"], cancel)
            elif job["kind"] == "AUTO_IMPORT":
                params = json.loads(job["params"])
                videos.import_video(self, params["video"], params["rule"], cancel)
            elif job["kind"] == "PREPARE":
                self.prepare(p, cancel)
            elif job["kind"] == "RENDER":
                params = json.loads(job["params"])
                h = params["highlight"]
                path = f"out-{job['id']}"
                folder = self.root / p["id"]
                media.render(folder, p, h, folder / path, cancel, self.source(p), params.get("render"))
                # Commit output and success together so cleanup can only see
                # complete renders, including when two clips finish together.
                with self.db() as db:
                    if cancel():
                        raise codex.Cancelled()
                    latest = self.get(p["id"])
                    latest["outputs"] = [o for o in latest["outputs"] if o["path"] != path]
                    latest["outputs"].append(
                        {
                            "path": path,
                            "title": h["title"],
                            "revision": params["revision"],
                            "index": params["index"],
                            "render": params.get("render"),
                        }
                    )
                    self.save(db, latest)
                    self.finish_job(db, job, "COMPLETED")
                return True
            self.finish(job, "COMPLETED")
        except videos.LowSpace:
            self.finish(job, "QUEUED", videos.SPACE_MESSAGE, now() + 300)
        except codex.Cancelled:
            self.finish(job, "QUEUED" if self.halt.is_set() else "CANCELLED")
        except codex.Limit:
            self.read_limits()
            reset = max(
                [
                    w["resetsAt"]
                    for w in self.windows
                    if w["usedPercent"] >= 100 and (w.get("resetsAt") or 0) > now()
                ]
                or [now() + min(3600, 300 * 2 ** min(job["tries"], 4))]
            )
            self.configure(blocked=reset, notice="WAITING_FOR_CODEX · ถึงขีดจำกัดการใช้งาน ระบบจะลองใหม่")
            self.finish(job, WAIT, "Codex usage limit", reset)
            with self.db() as db:
                db.execute(
                    "UPDATE jobs SET state=?,due=? WHERE lane='ai' AND state='QUEUED'", (WAIT, reset)
                )
        except jsonschema.ValidationError as exc:
            self.finish(job, "FAILED", "Invalid plan at " + str(list(exc.path)))
        except Exception as exc:
            transient = isinstance(exc, (TimeoutError, RuntimeError)) and job["tries"] < 1
            self.finish(
                job,
                "QUEUED" if transient else "FAILED",
                str(exc) or type(exc).__name__,
                now() + 8 if transient else 0,
            )
        finally:
            progress.sink.reset(token)
            self.progress.pop(job["id"], None)
        return True

    def control(self, action, jid=0, group=""):
        if action == "refresh":
            return self.refresh()
        if action == "pause":
            return self.configure(paused=True)
        if action == "resume":
            self.configure(paused=False, blocked=0, notice="")
        with self.db() as db:
            if action == "test":
                if not db.execute(
                    "SELECT 1 FROM jobs WHERE kind='TEST' AND state IN ('QUEUED','RUNNING',?)", (WAIT,)
                ).fetchone():
                    return self.submit(db, "", "TEST")
            elif action == "cancel":
                db.execute(
                    """UPDATE jobs SET cancel=1,state=CASE WHEN state='RUNNING' THEN state ELSE 'CANCELLED' END
                            WHERE id=? AND (state NOT IN ('FAILED','COMPLETED') OR (kind='STORY' AND state='FAILED'))""",
                    (jid,),
                )
            elif action == "retry":
                db.execute(
                    f"""UPDATE jobs SET state='QUEUED',due=0,error='',tries=0,cancel=0,updated=? WHERE (state='FAILED' OR (state='CANCELLED' AND kind='ANIMATE' AND id=?)) AND (?=0 OR id=?)
                    AND (?='' OR {JOB_GROUP}=?)
                    AND pid NOT IN (SELECT id FROM projects WHERE json_extract(data,'$.cleaned_at') IS NOT NULL)
                    AND (kind!='DOWNLOAD' OR id IN (SELECT d.job FROM downloads d JOIN inbox i ON i.id=d.video WHERE d.downloaded_at IS NULL AND i.broadcast=''))""",
                    (now(), jid, jid, jid, group, group),
                )
                db.execute(
                    "UPDATE inbox SET selected=0 WHERE id IN (SELECT d.video FROM downloads d JOIN jobs j ON j.id=d.job WHERE j.state='QUEUED')"
                )
            elif action == "resume":
                db.execute(
                    "UPDATE jobs SET state='QUEUED',due=0 WHERE state IN (?, 'WAITING_FOR_BUDGET')",
                    (WAIT,),
                )
            else:
                raise ValueError("Unknown control")

    def loop(self, lane):
        while not self.halt.is_set():
            try:
                with self.activity() as allowed:
                    if allowed and self.tick(lane):
                        continue
            except Exception:
                import logging

                logging.getLogger(__name__).exception("Scheduler failure")
            self.halt.wait(1)

    def start(self):
        self.refresh()

        for f, args in (
            (self.loop, ("ai",)),
            (self.loop, ("media",)),
            *((self.loop, ("render",)) for _ in range(MAX_RENDER_WORKERS)),
            (self.loop, ("cleanup",)),
            (self.loop, ("download",)),
            (videos.metadata_worker, (self,)),
            (feeds.monitor, (self,)),
        ):
            name = args[0] if f == self.loop else f.__name__
            t = threading.Thread(
                target=f, args=args, daemon=True, name=f"factory-{name}-{len(self.threads)}"
            )
            if f is feeds.monitor:
                self.feed_thread = t
            self.threads.append(t)
            t.start()

    def close(self):
        self.halt.set()
        self.feed_wake.set()
        self.metadata_wake.set()
        for t in self.threads:
            t.join(3)

    def dashboard(self, all_videos=False, include_downloads=False, group=""):
        today = day()
        week = today - timedelta(days=today.weekday())
        with self.db() as db:

            def records(sql, *args):
                return [dict(r) for r in db.execute(sql, args)]

            # A history reset retains the download ledger and stable job IDs.
            cutoff = self.config().get("history_before", 0)
            totals = dict(
                db.execute("SELECT state,count(*) FROM jobs WHERE id>? GROUP BY state", (cutoff,))
            )
            groups = {"download": {}, "editing": {}, "test": {}}
            if group:
                for row in db.execute(
                    f"SELECT {JOB_GROUP} category,state,count(*) count FROM jobs WHERE id>? GROUP BY category,state",
                    (cutoff,),
                ):
                    groups[row["category"]][row["state"]] = row["count"]
            jobs = records(
                f"""SELECT id,pid,kind,lane,state,tries,updated,due,error,
                CASE WHEN kind='RENDER' THEN params END AS render_params,
                CASE WHEN kind IN ('STORY','ANIMATE') THEN json_extract(params,'$.series') END AS series_id,
                (SELECT title FROM downloads WHERE job=jobs.id OR import_job=jobs.id) AS video_title FROM jobs
                WHERE id>? AND (?='' OR {JOB_GROUP}=?)
                ORDER BY CASE state WHEN 'RUNNING' THEN 0 WHEN 'QUEUED' THEN 1
                  WHEN 'WAITING_FOR_CODEX' THEN 2 WHEN 'WAITING_FOR_BUDGET' THEN 2
                  WHEN 'WAITING_FOR_TRANSCRIPT' THEN 2 ELSE 3 END,
                  CASE WHEN state='QUEUED' THEN id END,id DESC LIMIT 120""",
                cutoff,
                group,
                group,
            )
            for item in jobs:
                item["progress"] = progress.describe(item, self.progress)
                raw = item.pop("render_params")
                if raw:
                    params = json.loads(raw)
                    item.update(
                        render=params.get("render"),
                        highlight_title=params["highlight"]["title"],
                        highlight_hook=params["highlight"].get("hook", ""),
                        framing=params["highlight"]["framing"],
                        clip_index=params["index"],
                        revision=params["revision"],
                    )
            last = records(
                "SELECT ts,model,tokens,details FROM usage WHERE hits=0 ORDER BY id DESC LIMIT 1"
            )
            error = records(
                "SELECT error,updated FROM jobs WHERE error<>'' ORDER BY updated DESC LIMIT 1"
            )
            usage = records(
                """SELECT sum(CASE WHEN ts>=? THEN tokens ELSE 0 END) today,
                sum(CASE WHEN ts>=? THEN tokens ELSE 0 END) week,
                sum(CASE WHEN ts>=? AND pool='premium' THEN tokens ELSE 0 END) premium,
                sum(CASE WHEN ts>=? AND pool='normal' THEN tokens ELSE 0 END) normal,
                round(avg(hits)*100,1) hit_rate, count(CASE WHEN tokens is null THEN 1 END) missing
                FROM usage""",
                today.timestamp(),
                week.timestamp(),
                today.timestamp(),
                today.timestamp(),
            )[0]
            usage.update(
                records("""SELECT round(1.0*sum(tokens)/count(distinct pid)) per_project,
                round(1.0*sum(tokens)/sum(clips)) per_highlight FROM usage
                WHERE pid<>'' AND hits=0 AND tokens IS NOT NULL""")[0]
            )
            projects = []
            rendered = []
            for row in db.execute("SELECT data FROM projects ORDER BY rowid DESC"):
                p = json.loads(row[0])
                if include_downloads:
                    rendered.extend(videos.rendered_clips(self, db, p))
                tasks = records(
                    """SELECT id AS task_id,state,kind,error FROM jobs WHERE pid=? ORDER BY
                    CASE state WHEN 'RUNNING' THEN 0 WHEN 'QUEUED' THEN 1 WHEN 'WAITING_FOR_TRANSCRIPT' THEN 2
                    WHEN 'WAITING_FOR_CODEX' THEN 2 WHEN 'WAITING_FOR_BUDGET' THEN 2 ELSE 3 END,id DESC LIMIT 1""",
                    p["id"],
                )
                projects.append(
                    dict(
                        id=p["id"],
                        name=p["name"],
                        mode=p["mode"],
                        video=p["video"],
                        revision=p["revision"],
                        duration=p["meta"].get("duration"),
                        created=p["created"],
                        clips=len((p["plan"] or {}).get("highlights", [])),
                        outputs=len(p["outputs"]),
                        selection=p.get("selection"),
                        progress=self.progress.get(tasks[0]["task_id"]),
                        managed=bool(p.get("managed")),
                        cleaned_at=p.get("cleaned_at"),
                        source=p.get("source"),
                        **tasks[0],
                    )
                )
            eligibility = videos.eligibility(db, videos.global_rule(db))
            return {
                "config": self.config(),
                "cli": self.cli,
                "limits": self.windows,
                "checked": self.checked,
                "totals": totals,
                "job_groups": groups,
                "max_render_workers": MAX_RENDER_WORKERS,
                "jobs": jobs,
                "usage": usage,
                "last": last[0] if last else None,
                "error": error[0] if error else None,
                "projects": projects,
                "feed_monitor": bool(not self.hold and self.feed_thread and self.feed_thread.is_alive()),
                "feed_interval": feeds.INTERVAL,
                "feeds": records(
                    """SELECT channel,handle,name,last,next_check,stage,error,http,entries,added,success,
                       channel IS ? AS checking FROM feeds ORDER BY rowid DESC""",
                    self.current_feed,
                ),
                "inbox": videos.catalog(self, db, -1 if all_videos else 60),
                "download_count": db.execute("SELECT count(*) FROM downloads").fetchone()[0],
                "downloads": videos.download_list(self, db) if include_downloads else [],
                "rendered": sorted(
                    rendered, key=lambda item: (item["finished"], item["job"]), reverse=True
                ),
                "video_count": eligibility["total"],
                "eligibility": eligibility,
                "downloader": videos.available(),
                "tests": records(
                    "SELECT id,result FROM jobs WHERE kind='TEST' AND result<>'' ORDER BY id DESC LIMIT 1"
                ),
            }
