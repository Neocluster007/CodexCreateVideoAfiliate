"""Local interface with optional authenticated private HTTPS. Never accept CLI arguments or paths from a browser."""

import asyncio
import hashlib
import json
import logging
import re
import shutil
import tempfile
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import Body, FastAPI, File, Form, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import (
    accounts,
    affiliates,
    analytics,
    autopost,
    edge_voice,
    editing,
    feeds,
    media,
    moral,
    series,
    series_brand,
    uploads,
    videos,
)
from .browser import Browser
from .director import SAMPLE
from .engine import MAX_RENDER_WORKERS, MODES, ROOT, Engine
from .network import PrivateWeb
from .publication import Verifier
from .transfer import Transfer

engine = Engine()
network = PrivateWeb(engine.root)
browser = Browser(engine.root)
publisher = uploads.Publisher(engine, browser)
transfer = Transfer(engine)
verifier = Verifier(engine)
collector = analytics.Collector(engine, browser)


@asynccontextmanager
async def lifespan(app):
    engine.start()
    publisher.monitor()
    verifier.monitor()
    try:
        network.configure(app, "startup")
        yield
    finally:
        network.close()
        transfer.close()
        collector.close()
        verifier.close()
        publisher.close()
        engine.close()
        browser.close()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.middleware("http")
async def local(req: Request, call_next):
    denied = network.check(req)
    if denied is not None:
        return denied
    path = req.url.path
    if req.method == "GET" or path in ("/api/transfer", "/api/network", "/api/private-login", "/api/users", "/api/my-password"):
        response = await call_next(req)
    else:
        # Allow account verification and queue corrections on the receiving machine.
        setup = (
            path in ("/api/browser", "/api/series-brand")
            or path.startswith("/api/destinations/mcp/")
            or bool(re.fullmatch(r"/api/(?:schedule|uploads)/[0-9]+", path))
        )
        with engine.activity(allow_target=setup) as allowed:
            if not allowed:
                return JSONResponse({"error": "พักงานเพื่อย้ายเครื่องอยู่ เปิดเมนูย้ายเครื่องเพื่อเริ่มงาน"}, 409)
            response = await call_next(req)
    response.headers.update(
        {
            "X-Content-Type-Options": "nosniff",
            "X-Frame-Options": "DENY",
            "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
            "Cache-Control": "no-store",
        }
    )
    return response


@app.exception_handler(ValueError)
async def bad_request(req, exc):
    return JSONResponse({"error": str(exc)[:550]}, 400)


async def account_body(request):
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > 4096:
            raise ValueError("ข้อมูลบัญชียาวเกินไป")
        body.extend(chunk)
    try:
        data = json.loads(body.decode("utf8"))
        if isinstance(data, dict):
            for value in data.values():
                if isinstance(value, str):
                    value.encode("utf8")
            return data
    except (ValueError, RecursionError):
        pass
    raise ValueError("ข้อมูลบัญชีไม่ถูกต้อง")


@app.post("/api/private-login")
async def login(request: Request):
    return await network.login(request, await account_body(request))


@app.get("/api/users")
def user_list():
    return network.users.list()


@app.post("/api/users")
async def manage_user(request: Request):
    await asyncio.to_thread(network.users.change, request.state.user, await account_body(request))
    return {"ok": True}


@app.post("/api/my-password")
async def own_password(request: Request):
    data = await account_body(request)
    user = request.state.user
    await asyncio.to_thread(network.users.change, user,
                            dict(op="password", id=user["id"], current=data.get("current"),
                                 password=data.get("password")))
    return {"ok": True}


@app.get("/")
def home():
    return FileResponse(ROOT / "web/index.html")


JobGroup = Literal["", "download", "editing", "test"]


@app.get("/api/state")
def state(
    request: Request,
    all_videos: bool = False,
    include_downloads: bool = False,
    group: JobGroup = "",
    youtube: bool = False,
    facebook: bool = False,
):
    with engine.db() as db:
        sharing = uploads.snapshot(db) if include_downloads else {}
        if youtube:
            sharing["youtube"] = autopost.board(db)
        if facebook:
            sharing["facebook"] = autopost.board(db, "facebook")
    return dict(
        **sharing,
        **engine.dashboard(all_videos, include_downloads, group),
        user={k: request.state.user[k] for k in ("id", "username", "role")},
        remote_access=request.scope["scheme"] == "https",
        migration_hold=engine.hold,
        browser=browser.connected,
        browser_visible=browser.connected and browser.visible,
        mcp_installed=(ROOT / "node_modules/@playwright/mcp/cli.js").is_file()
        and bool(shutil.which("node")),
        media=all(shutil.which(x) for x in ("ffmpeg", "ffprobe")),
    )


@app.post("/api/network")
def network_control(
    request: Request, op: Annotated[Literal["status", "enable", "disable"], Body(embed=True)]
):
    if request.scope["scheme"] != "http":
        return JSONResponse({"error": "Local access only"}, 403)
    return network.configure(app, op)


class Move(BaseModel):
    op: Literal["status", "start", "stop", "resume"]
    ip: str = Field("", max_length=15)


@app.get("/api/transfer/guide")
def transfer_guide():
    return FileResponse(ROOT / "MIGRATION.md", filename="MIGRATION.md", media_type="text/markdown")


@app.post("/api/transfer")
def transfer_control(action: Move):
    if action.op == "start":
        transfer.start(action.ip)
    elif action.op == "stop":
        transfer.close()
    elif action.op == "resume":
        transfer.resume()
    return transfer.info()


@app.get("/api/sample")
def sample():
    return json.loads(SAMPLE.with_suffix(".result.json").read_text(encoding="utf8"))


@app.get("/api/project/{pid}")
def project(pid: str):
    p = engine.get(pid)
    p.update(timed=bool(p["rows"] and p["rows"][0][1] is not None), segments=len(p["rows"]))
    del p["rows"], p["owner"]
    return p


@app.post("/api/create")
def create(
    video: Annotated[UploadFile | None, File()] = None,
    subtitle: Annotated[UploadFile | None, File()] = None,
    owner: str = Form("", max_length=400000),
    prefs: str = Form("", max_length=1500),
    count: int = Form(3, ge=1, le=12),
    mode: str = Form("BALANCED"),
):
    if mode not in MODES:
        raise ValueError("Invalid mode")
    subs = ""
    if subtitle and subtitle.filename:
        raw = subtitle.file.read(4000001)
        if len(raw) > 4000000:
            raise ValueError("Subtitle too large")
        subs = raw.decode("utf-8-sig")
    sha = hashlib.sha256()
    path = None
    try:
        if video and video.filename:
            name = video.filename
            with tempfile.NamedTemporaryFile(dir=engine.root, delete=False) as f:
                path = Path(f.name)
                while chunk := video.file.read(1024 * 1024):
                    sha.update(chunk)
                    f.write(chunk)
        else:
            if not (subs or owner.strip()):
                raise ValueError("Select a video or transcript")
            name = subtitle.filename if subs else owner.strip()[:50]
            sha.update((subs or owner).encode())
        return engine.create(name[:180], path, sha.hexdigest(), subs, mode, prefs, count, owner)
    finally:
        if path:
            path.unlink(missing_ok=True)


class Action(BaseModel):
    op: str
    text: str = Field("", max_length=4000000)
    index: int = 0
    ref: str = Field("", max_length=300)
    group: JobGroup = ""
    render: editing.RenderOptions | None = None
    revision: int | None = None


@app.post("/api/project/{pid}")
def action(pid: str, a: Action):
    return {"job": engine.action(pid, a.op, a.text, a.index, a.render, a.revision)}


@app.post("/api/render/{jid}")
def update_render(jid: int, options: editing.RenderOptions):
    engine.change_render(jid, options)
    return {"saved": True}


@app.get("/api/project/{pid}/frame")
def preview(pid: str, index: int, revision: int):
    p = engine.get(pid)
    clips = (p["plan"] or {}).get("highlights", [])
    if (
        p.get("cleaned_at")
        or not p["video"]
        or p["revision"] != revision
        or not 0 <= index < len(clips)
        or clips[index].get("start") is None
    ):
        raise ValueError("ไม่พบช่วงที่ต้องการดูตัวอย่าง")
    h = clips[index]
    second = round((h["start"] + h["end"]) / 2, 3)
    frame = media.preview_frame(engine.root / pid, engine.source(p), p["meta"]["stream"], second)
    return Response(content=frame, media_type="image/jpeg")


@app.get("/files/{pid}/{out}/{file}")
def output(pid: str, out: str, file: str):
    p = engine.get(pid)
    if out not in {o["path"] for o in p["outputs"]} or file not in (
        "clip.mp4",
        "cover.jpg",
        "sub.srt",
        "plan.json",
    ):
        raise ValueError("Invalid output")
    return FileResponse(
        engine.root / pid / out / file,
        media_type="application/octet-stream" if file.endswith("srt") else None,
    )


@app.post("/api/series-tts")
def series_tts(payload: Annotated[Any, Body()]):
    if not isinstance(payload, dict) or set(payload) != {"voice"}:
        raise ValueError("เลือกเสียง Edge TTS แล้วบันทึก ไม่ต้องใส่คีย์")
    return edge_voice.configure(engine, payload["voice"])


@app.post("/api/series-tts/preview")
def series_tts_preview(payload: dict):
    if any(not isinstance(payload.get(field), str) for field in ("lang", "voice")):
        raise ValueError("เลือกภาษาและเสียงเพื่อทดลองฟัง")
    return edge_voice.preview(payload["lang"], payload["voice"])


@app.post("/api/series-brand")
def series_brand_save(
    settings: Annotated[str, Form()], logo: Annotated[UploadFile | None, File()] = None
):
    opts = series_brand.Placement.model_validate_json(settings)
    return series_brand.save(engine, opts, logo.file.read(series_brand.LIMIT + 1) if logo else None)


@app.get("/api/series-brand/{key}")
def series_logo(key: str):
    return Response(series_brand.read(engine, key), media_type="image/png")


@app.get("/api/series")
def series_board(sid: str = "", overview: bool = False):
    return series.board(engine, sid, overview=overview)


@app.post("/api/series")
def series_create(project: series.Project):
    return series.create(engine, project)


@app.post("/api/series/{sid}/episodes")
def series_queue(sid: str, batch: series.Batch):
    return series.queue(engine, sid, batch)


@app.post("/api/series-moral")
def new_moral_story(request: moral.Request):
    return moral.queue(engine, request)


@app.post("/api/series/{sid}/{number}/moral-render")
def render_moral_draft(sid: str, number: int):
    return moral.produce(engine, sid, number)


@app.post("/api/series-groups")
def series_group(group: series.Group):
    return series.save_group(engine, group)


@app.post("/api/series-groups/{gid}/remove")
def remove_series_group(gid: int):
    return series.remove_group(engine, gid)


@app.get("/api/series/{sid}/{number}/{lang}/script")
def series_script(sid: str, number: int, lang: str):
    return series.read_script(engine, sid, number, lang)


@app.post("/api/series/{sid}/{number}/{lang}/script")
def edit_script(
    sid: str, number: int, lang: str, script: Annotated[str, Form()], audio: UploadFile | None = None
):
    return series.save_script(
        engine,
        sid,
        number,
        lang,
        series.Script.model_validate_json(script),
        audio.file if audio else None,
    )


@app.get("/series/{sid}/{number}/{file}")
def series_file(sid: str, number: int, file: str, lang: str = "th"):
    return FileResponse(series.asset(engine, sid, number, file, lang))


@app.post("/api/control")
def control(a: Action):
    return {"job": engine.control(a.op, a.index, a.group)}


class WorkerSettings(BaseModel, extra="forbid"):
    render_workers: int = Field(strict=True, ge=1, le=MAX_RENDER_WORKERS)


@app.post("/api/workers")
def workers(settings: WorkerSettings):
    engine.configure(render_workers=settings.render_workers)
    return {"saved": True}


class Settings(BaseModel):
    mode: str
    model: str
    normal: int = Field(ge=0, le=1000000000)
    premium: int = Field(ge=0, le=1000000000)
    timeout: int = Field(ge=15, le=1800)


@app.post("/api/settings")
def settings(s: Settings):
    if s.mode not in MODES or s.model not in engine.cli.get("models", {}):
        raise ValueError("Mode or model unavailable")
    engine.configure(**s.model_dump())
    with engine.db() as db:
        db.execute("UPDATE jobs SET due=0 WHERE state='WAITING_FOR_BUDGET'")
    return {"saved": True}


@app.post("/api/browser")
def mcp(a: Action):
    return browser.action(a.op, a.text[:5000], a.ref, a.index)


@app.post("/api/feed")
def feed(a: Action):
    return feeds.manage(engine, a.op, a.text)


@app.post("/api/editing-rule")
def save_editing_rule(rule: editing.EditingRule, include_existing: bool = False):
    return editing.save(engine, rule, include_existing)


class FeedRule(BaseModel, extra="forbid"):
    # Reject stale per-channel forms instead of silently enabling all channels.
    enabled: bool
    minimum: int = Field(0, ge=0, le=1440)
    maximum: int = Field(0, ge=0, le=1440)


@app.post("/api/feed/rule")
def save_rule(rule: FeedRule, preview: bool = False):
    return videos.configure_rule(engine, rule.model_dump(), preview)


@app.get("/api/download-log")
def log(channel: str = "", before: int = 0):
    return videos.history(engine, channel, before)


class VideoAction(BaseModel):
    op: str
    ids: list[str] = Field(min_length=1, max_length=500)


@app.post("/api/videos")
def video_action(a: VideoAction):
    if a.op == "project" and len(a.ids) == 1:
        return videos.import_video(engine, a.ids[0])
    return videos.manage(engine, a.op, a.ids)


@app.get("/downloads/{video}")
def download_file(video: str):
    with engine.db() as db:
        done = db.execute(
            """SELECT 1 FROM downloads d JOIN jobs j ON j.id=d.job
                           WHERE d.video=? AND d.cleaned_at IS NULL AND j.state='COMPLETED'""",
            (video,),
        ).fetchone()
    if not done or not videos.present(engine, video):
        raise ValueError("ยังไม่มีไฟล์วิดีโอที่ดาวน์โหลดเสร็จ")
    return FileResponse(videos.location(engine, video), media_type="video/mp4", filename=video + ".mp4")


app.mount("/static", StaticFiles(directory=ROOT / "web"), name="static")


class Automation(BaseModel, extra="forbid"):
    enabled: bool = Field(strict=True)


@app.post("/api/automation")
def automation(settings: Automation):
    return editing.automation(engine, settings.enabled)


@app.post("/api/remove/original/{video}")
def remove_original(video: str):
    return videos.remove_original(engine, video=video)


@app.post("/api/remove/upload/{pid}")
def remove_upload(pid: str):
    return videos.remove_original(engine, pid=pid)


@app.post("/api/remove/clip/{jid}")
def remove_clip(jid: int):
    return videos.remove_clip(engine, jid)


class Destination(BaseModel, extra="forbid"):
    platform: Literal["youtube", "facebook", "tiktok"]
    name: str = Field(max_length=100)
    handle: str = Field(max_length=101)


class Upload(BaseModel, extra="forbid"):
    job: int = Field(gt=0)
    destination: int = Field(gt=0)
    title: str = Field(min_length=1, max_length=100)
    caption: str = Field(max_length=5000)


class Schedule(Upload):
    scheduled: int = Field(ge=0, le=253402214399)
    mode: Literal["AUTO", "MANUAL"]
    audience: Literal["KIDS", "GENERAL", ""] = ""
    confirm_public: bool = False


class ScheduleEdit(BaseModel, extra="forbid"):
    op: Literal["manual", "move"]
    scheduled: int = Field(default=0, ge=0, le=253402214399)


@app.post("/api/youtube-rule")
def youtube_rule(rule: autopost.Rule):
    saved = autopost.save(engine, rule)
    publisher.next_plan = 0
    return saved


@app.post("/api/facebook-rule")
def facebook_rule(rule: autopost.Rule):
    saved = autopost.save(engine, rule, "facebook")
    publisher.next_plan = 0
    return saved


@app.post("/api/schedule")
def schedule_clip(u: Schedule):
    if u.mode == "AUTO" and not u.confirm_public:
        raise ValueError("กรุณายืนยันการเผยแพร่แบบสาธารณะอัตโนมัติ")
    return publisher.schedule(u.job, u.destination, u.title, u.caption, u.scheduled, u.mode, u.audience)


@app.post("/api/schedule/{uid}")
def edit_schedule(uid: int, change: ScheduleEdit):
    if engine.hold and change.op != "move":
        raise ValueError("เริ่มทำงานบนเครื่องใหม่ก่อนอัปโหลด")
    return publisher.change(uid, change.op, change.scheduled)


class UploadCommand(BaseModel, extra="forbid"):
    op: Literal["attach", "cancel", "uploaded", "published", "failed"]
    url: str = Field("", max_length=1500)


@app.get("/api/affiliates")
def affiliate_library():
    with engine.db() as db:
        return {"links": affiliates.links(db)}


@app.post("/api/affiliates")
def add_affiliate(item: affiliates.Link):
    return affiliates.save(engine, item)


@app.post("/api/affiliates/import")
def import_offers(file: UploadFile, active: bool = Form(True), preview: bool = Form(False)):
    return affiliates.import_shopee(engine, file.file.read(affiliates.CSV_LIMIT + 1), active, preview)


@app.post("/api/affiliates/{uid}")
def update_affiliate(uid: int, item: affiliates.Link):
    if uid <= 0:
        raise ValueError("ไม่พบลิงก์")
    return affiliates.save(engine, item, uid)


@app.post("/api/affiliates/{uid}/remove")
def remove_affiliate(uid: int):
    return affiliates.remove(engine, uid)


@app.post("/api/affiliates/retry/{batch}")
def retry_affiliate(batch: int):
    with engine.db() as db:
        changed = db.execute(
            """UPDATE jobs SET state='QUEUED',cancel=0,tries=0,due=0,error=''
            WHERE kind='AFFILIATE' AND id=? AND state IN ('CANCELLED','FAILED')
            AND EXISTS (SELECT 1 FROM affiliate_matches m JOIN upload_affiliates a ON m.key=a.key
            JOIN uploads u ON u.id=a.upload WHERE m.batch=jobs.id AND a.name IS NULL
            AND u.mode='AUTO' AND u.state IN ('SCHEDULED','BLOCKED'))""",
            (batch,),
        ).rowcount
        if not changed:
            raise ValueError("งานเปลี่ยนสถานะแล้ว กรุณาเปิดรายละเอียดอีกครั้ง")
    return {"ok": True}


@app.get("/api/uploads")
def upload_history():
    with engine.db() as db:
        return dict(
            uploads.snapshot(db),
            hiddenDestinations=[
                dict(r)
                for r in db.execute(
                    "SELECT id,platform,name,handle,mcp FROM destinations WHERE mcp AND NOT active ORDER BY id"
                )
            ],
        )


@app.post("/api/destinations")
def save_destination(d: Destination):
    return uploads.destination(engine, d.platform, d.name, d.handle)


@app.post("/api/destinations/{target}/{visibility}")
def set_destination_visibility(target: int, visibility: Literal["hide", "show"]):
    with engine.db() as db:
        db.execute("UPDATE destinations SET active=? WHERE id=?", (int(visibility == "show"), target))
    return {"ok": True}


@app.get("/api/upload-draft/{job}")
def draft(job: int):
    with engine.db() as db:
        return uploads.clip_info(engine, db, job)[1]


@app.get("/api/uploads/{uid}")
def details(uid: int):
    with engine.db() as db:
        row = db.execute("SELECT * FROM uploads WHERE id=?", (uid,)).fetchone()
        if not row:
            raise ValueError("ไม่พบรายการ")
        return dict(
            row,
            affiliate=dict(
                db.execute(
                    """SELECT a.name,a.reason,m.batch,b.state FROM upload_affiliates a
                LEFT JOIN affiliate_matches m ON m.key=a.key LEFT JOIN jobs b ON b.id=m.batch
                WHERE a.upload=?""",
                    (uid,),
                ).fetchone()
                or {}
            ),
            events=[
                dict(e)
                for e in db.execute(
                    "SELECT ts,state,detail FROM upload_events WHERE upload=? ORDER BY id", (uid,)
                )
            ],
        )


@app.get("/api/analytics")
def analytics_view(channel: int = 0, offset: int = 0):
    return {**analytics.board(engine, channel, max(0, offset)), "sync": dict(collector.status)}


class InsightAction(BaseModel):
    op: Literal["sync", "stop", "analyze"]
    channel: int = Field(ge=1)
    offset: int = Field(default=0, ge=0, le=1_000_000)


@app.post("/api/analytics")
def analytics_action(action: InsightAction):
    if action.op == "stop":
        collector.stop.set()
    elif action.op == "sync":
        collector.start(action.channel, action.offset)
    else:
        if collector.status.get("running"):
            raise ValueError("รอให้ดึงข้อมูลเสร็จก่อนวิเคราะห์")
        return analytics.enqueue(engine, action.channel, action.offset)
    return dict(collector.status)


@app.post("/api/youtube-check/{uid}")
def check_youtube(uid: int):
    return verifier.check(uid)


@app.post("/api/uploads")
def start_upload(u: Upload):
    return publisher.start(u.job, u.destination, u.title, u.caption)


@app.post("/api/uploads/{uid}")
def upload_command(uid: int, c: UploadCommand):
    if engine.hold and c.op != "cancel":
        raise ValueError("เริ่มทำงานบนเครื่องใหม่ก่อนจัดการอัปโหลด")
    return publisher.command(uid, c.op, c.url)


@app.post("/api/destinations/mcp/{platform}/{action}")
def account_channels(
    platform: Literal["youtube", "facebook", "tiktok"], action: Literal["scan", "login"]
):
    # Only log operational results. Browser messages may contain account details.
    log = logging.getLogger("uvicorn.error")
    log.info("MCP account %s %s started", platform, action)
    try:
        result = accounts.discover(browser, engine, platform, login=action == "login")
    except Exception as exc:
        log.warning(
            "MCP account %s %s failed (%s)",
            platform,
            action,
            type(exc.__cause__ or exc).__name__,
        )
        raise
    log.info(
        "MCP account %s %s status=%s count=%d",
        platform,
        action,
        result["status"],
        len(result["ids"]),
    )
    return result
