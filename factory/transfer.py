"""One-use, certificate-pinned LAN migration. Never serve the app or a data directory."""

import hashlib
import ipaddress
import json
import os
import re
import secrets
import shutil
import socket
import sqlite3
import ssl
import subprocess
import tempfile
import threading
import time
from contextlib import closing, suppress
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from .engine import ROOT

TTL = 15 * 60
NETWORKS = tuple(
    ipaddress.ip_network(n) for n in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10")
)
SOURCE_FILES = [
    "AGENTS.md",
    "PROJECT_STATUS.md",
    "ROADMAP.md",
    "README.md",
    "MIGRATION.md",
    "pyproject.toml",
    "requirements.txt",
    "run.py",
    "smoke.py",
    "start.cmd",
    "start.sh",
    "start-service.sh",
    "package.json",
    "package-lock.json",
    ".gitignore",
]


def private(ip):
    return any(ipaddress.ip_address(ip) in net for net in NETWORKS)


def addresses():
    found = []
    # A UDP route lookup selects the preferred interface without sending a packet.
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s, suppress(OSError):
        s.connect(("192.0.2.1", 9))
        found.append(s.getsockname()[0])
    if os.name == "posix" and shutil.which("ip"):
        with suppress(OSError, ValueError, subprocess.SubprocessError):
            result = subprocess.run(
                ["ip", "-j", "-4", "addr", "show", "up"], capture_output=True, timeout=2, check=True
            )
            for iface in json.loads(result.stdout):
                if "LOWER_UP" in iface["flags"]:
                    found.extend(a["local"] for a in iface["addr_info"])
    with suppress(OSError):
        found.extend(socket.gethostbyname_ex(socket.gethostname())[2])
    return list(dict.fromkeys(ip for ip in found if private(ip)))


def media_files(root):
    for folder in root.iterdir():
        if not (folder.name == "downloads" or re.fullmatch("[a-f0-9]{32}", folder.name)):
            continue
        if folder.is_symlink() or not folder.is_dir():
            raise ValueError("ตรวจสอบโฟลเดอร์วิดีโอ ไม่รองรับลิงก์ไฟล์")
        for item in folder.iterdir():
            if folder.name == "downloads":
                if re.fullmatch(r"[A-Za-z0-9_-]{11}\.mp4", item.name):
                    yield item
            elif re.fullmatch(r"out-[0-9]+", item.name):
                if item.is_symlink():
                    raise ValueError("ไม่รองรับลิงก์โฟลเดอร์คลิป")
                for out in item.iterdir():
                    if out.name in {
                        "clip.mp4",
                        "cover.jpg",
                        "plan.json",
                        "sub.srt",
                        "sub.ass",
                        "narration.wav",
                        "quality.json",
                        "title.ass",
                        "watermark.ass",
                    }:
                        yield out
            elif re.fullmatch(
                r"source|frame\d+\.jpg|audio\.wav|[\w.-]+\.(?:srt|vtt)", item.name, re.ASCII
            ):
                yield item


def inventory(data, snapshot):
    yield "data/factory.sqlite", snapshot
    for item in media_files(data):
        yield "data/" + item.relative_to(data).as_posix(), item
    for name in SOURCE_FILES:
        yield name, ROOT / name
    for folder, patterns in (
        ("factory", ("*.py", "*.js", "*.cjs", "series_catalog.json")),
        ("examples", ("*.json", "*.srt")),
        ("tests", ("test_*.py", "test_*.cjs")),
        ("web", ("*.css", "*.js", "index.html", "signin.html", "series-cast.webp", "moral-sample.mp4", "moral-sample.jpg")),
        ("web/fonts", ("*.woff2", "NotoSansThai.ttf", "*-LICENSE.txt")),
    ):
        for pattern in patterns:
            for item in (ROOT / folder).glob(pattern):
                yield item.relative_to(ROOT).as_posix(), item


def identity(path):
    s = path.stat()
    return (s.st_size, s.st_mtime_ns, s.st_dev, s.st_ino)


def snapshot(engine, folder):
    path = folder / "factory.sqlite"
    with engine.db() as db, closing(sqlite3.connect(path)) as backup:
        if (
            db.execute("SELECT 1 FROM jobs WHERE state='RUNNING'").fetchone()
            or db.execute(
                "SELECT 1 FROM uploads WHERE state IN ('OPENING','CHOOSE','READY','ATTACHED','SENDING','PUBLISHING')"
            ).fetchone()
        ):
            raise ValueError("รอให้งานผลิตและอัปโหลดที่กำลังทำอยู่เสร็จก่อน")
        db.backup(backup)
        if backup.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
            raise ValueError("ตรวจสอบฐานข้อมูลไม่ผ่าน")
    files = []
    for name, item in inventory(engine.root, path):
        if not item.is_file() or item.resolve() != item.absolute():
            raise ValueError("ไม่สามารถย้ายไฟล์ที่เชื่อมโยงไปยังตำแหน่งอื่นได้")
        files.append((name, item, identity(item)))
    return files


def certificate(folder):
    key, cert = folder / "key.pem", folder / "cert.pem"
    try:
        subprocess.run(
            [
                "openssl",
                "req",
                "-x509",
                "-newkey",
                "rsa:2048",
                "-nodes",
                "-days",
                "1",
                "-subj",
                "/CN=ContentFactory",
                "-keyout",
                str(key),
                "-out",
                str(cert),
            ],
            check=True,
            capture_output=True,
            timeout=15,
        )
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.minimum_version = ssl.TLSVersion.TLSv1_2
        context.load_cert_chain(cert, key)
        pin = hashlib.sha256(ssl.PEM_cert_to_DER_cert(cert.read_text("ascii"))).hexdigest()
        return context, pin
    except (OSError, subprocess.SubprocessError) as exc:
        raise ValueError("สร้างใบรับรองไม่ได้ ตรวจสอบ OpenSSL บนเครื่องต้นทาง") from exc
    finally:
        key.unlink(missing_ok=True)
        cert.unlink(missing_ok=True)


def commands(url, pin, client):
    # Pin before sending the bearer path. Never follow redirects or reconnect.
    code = (
        "import sys,ssl,hashlib,http.client as h,urllib.parse as u;"
        "v=u.urlsplit(sys.argv[1]);"
        "c=h.HTTPSConnection(v.hostname,v.port,timeout=60,context=ssl._create_unverified_context());"
        "c.auto_open=0;c.connect();"
        f"hashlib.sha256(c.sock.getpeercert(True)).hexdigest()=='{pin}' or sys.exit('Wrong server');"
        "c.request('GET',v.path);r=c.getresponse();"
        "r.status==200 or sys.exit('Link unavailable');"
        f"b=r.read({len(client)});hashlib.sha256(b).hexdigest()=='{hashlib.sha256(client).hexdigest()}' or sys.exit('Invalid installer');"
        "exec(b);receive(r)"
    )
    return {
        osname: f'{python} -I -c "{code}" {url}'
        for osname, python in (("windows", "py -3"), ("ubuntu", "python3"))
    }


class Handler(BaseHTTPRequestHandler):
    def setup(self):
        self.request.settimeout(15)
        self.request = self.server.tls.wrap_socket(self.request, server_side=True)
        super().setup()

    def finish(self):
        try:
            super().finish()
        finally:
            self.request.close()

    def log_message(self, *args):
        pass  # Never record the secret path.

    def do_GET(self):
        session = self.server.session
        if not session.claim(self.path, self.connection):
            self.send_error(404)
            return
        try:
            self.connection.settimeout(60)
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            session.send(self.wfile)
        except Exception:
            session.finish("failed")
        else:
            session.finish("sent")


class Server(ThreadingHTTPServer):
    allow_reuse_address = False

    def verify_request(self, request, address):
        return private(address[0]) or address[0] == "127.0.0.1"

    def handle_error(self, request, client_address):
        # Non-TLS probes and disconnected clients do not belong in the app log.
        pass


class Session:
    def __init__(self, engine, ip):
        self.lock = threading.Lock()
        self.temp = tempfile.TemporaryDirectory(prefix="factory-move-")
        self.ip = ip
        self.state = "ready"
        self.sent = 0
        self.conn = None
        self.secret = "/" + secrets.token_urlsafe(32)
        self.client = Path(__file__).with_name("transfer_client.py").read_bytes()
        try:
            folder = Path(self.temp.name).resolve()
            tls, pin = certificate(folder)
            self.files = snapshot(engine, folder)
            self.total = sum(info[0] for _, _, info in self.files)
            self.server = Server((ip, 0), Handler)
        except BaseException:
            self.temp.cleanup()
            raise
        self.server.session = self
        self.server.tls = tls
        self.port = self.server.server_port
        self.commands = commands(f"https://{ip}:{self.port}{self.secret}", pin, self.client)
        self.expires = int(time.time()) + TTL
        self.timer = threading.Timer(TTL, self.finish, ("expired",))
        self.timer.daemon = True

    def start(self):
        threading.Thread(target=self.server.serve_forever, args=(0.15,), daemon=True).start()
        self.timer.start()

    def claim(self, path, connection):
        with self.lock:
            if (
                self.state != "ready"
                or time.time() >= self.expires
                or not secrets.compare_digest(path.encode(), self.secret.encode())
            ):
                return False
            self.state = "sending"
            self.conn = connection
            self.commands = {}
            self.timer.cancel()
            return True

    def send(self, out):
        manifest = json.dumps([(n, i[0]) for n, _, i in self.files]).encode()
        out.write(self.client + len(manifest).to_bytes(4, "big") + manifest)
        for _, path, info in self.files:
            if path.resolve() != path.absolute() or identity(path) != info:
                raise OSError("Source changed")
            digest = hashlib.sha256()
            with path.open("rb") as src:
                while chunk := src.read(1024**2):
                    if self.state != "sending":
                        raise OSError("Stopped")
                    digest.update(chunk)
                    out.write(chunk)
                    self.sent += len(chunk)
            if identity(path) != info:
                raise OSError("Source changed")
            out.write(digest.digest())
        out.write(b"DONE")

    def finish(self, state):
        with self.lock:
            if self.state not in ("ready", "sending") or (state == "expired" and self.state != "ready"):
                return
            self.state = state
            self.commands = {}
            self.secret = ""
            self.timer.cancel()
            if self.conn and state == "stopped":
                with suppress(OSError):
                    self.conn.shutdown(socket.SHUT_RDWR)
        self.server.shutdown()
        self.server.server_close()
        self.temp.cleanup()


class Transfer:
    def __init__(self, engine):
        self.engine = engine
        self.lock = threading.Lock()
        self.session = None

    def start(self, ip):
        with self.lock:
            if ip not in addresses():
                raise ValueError("เลือก IP เครือข่ายส่วนตัวของเครื่องนี้")
            if self.session and self.session.state in ("ready", "sending"):
                raise ValueError("มีลิงก์ที่ใช้งานอยู่แล้ว")
            engine = self.engine
            with engine.gate:
                if engine.hold == "target":
                    raise ValueError("ตรวจสอบเครื่องใหม่และเปิดใช้งานก่อนย้ายต่อ")
                if engine.busy:
                    raise ValueError("มีงานกำลังทำอยู่ รอให้งานเสร็จแล้วกดสร้างลิงก์อีกครั้ง")
                previous = engine.hold
                engine.hold = "source"
            try:
                session = Session(engine, ip)
                try:
                    engine.marker.write_text("source", encoding="ascii")
                except OSError:
                    session.server.server_close()
                    session.temp.cleanup()
                    raise
                self.session = session
                session.start()
            except Exception as exc:
                engine.hold = previous
                if isinstance(exc, ValueError):
                    raise
                raise ValueError("สร้างลิงก์ไม่สำเร็จ ตรวจ IP พื้นที่ชั่วคราวและสิทธิ์อ่านไฟล์") from exc

    def close(self):
        with self.lock:
            if self.session:
                self.session.finish("stopped")

    def resume(self):
        with self.lock, self.engine.gate:
            if self.session and self.session.state in ("ready", "sending"):
                raise ValueError("ปิดลิงก์ก่อนเริ่มงานอีกครั้ง")
            if self.engine.busy:
                raise ValueError("รอการตรวจบัญชีหรือการแก้ไขคิวให้เสร็จก่อน")
            self.engine.marker.unlink(missing_ok=True)
            self.engine.hold = ""
            self.session = None
            self.engine.metadata_wake.set()
            self.engine.feed_wake.set()

    def info(self):
        with self.lock:
            engine = self.engine
            active = self.session
            with engine.db() as db:
                stats = {
                    table: db.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
                    for table in ("projects", "jobs", "affiliate_links", "uploads")
                }
            result = {
                "hold": engine.hold,
                "stats": stats,
                "state": "idle",
                "addresses": addresses(),
                "openssl": bool(shutil.which("openssl")),
            }
            if active:
                with active.lock:
                    result.update(
                        state=active.state,
                        total=active.total,
                        sent=active.sent,
                        ip=active.ip,
                        port=active.port,
                        commands=active.commands,
                        expires=active.expires,
                        remaining=max(0, active.expires - int(time.time())),
                    )
            else:
                result["total"] = sum(
                    item.stat().st_size
                    for _, item in inventory(engine.root, engine.root / "factory.sqlite")
                    if not item.is_symlink() and item.is_file()
                )
            return result
