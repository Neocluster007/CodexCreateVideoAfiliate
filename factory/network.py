"""Opt-in HTTPS on private Wi-Fi and Tailscale addresses, sharing one app and job engine."""

import asyncio
import hashlib
import ipaddress
import json
import os
import re
import socket
import ssl
import subprocess
import tempfile
import threading
import time
from pathlib import Path

from .web_users import Users, DURATION

import uvicorn
from fastapi.responses import FileResponse, JSONResponse

COOKIE = "__Host-factory"
LOCAL_COOKIE = "factory-local"
WEB = Path(__file__).resolve().parent.parent / "web"
PUBLIC = {"/static/signin.js", "/static/signin.css", "/static/fonts/thai.woff2"}

PORT = 8765
SERVE_PORT = 8766
SERVE_BACKEND = 18766
TAILNET = ipaddress.ip_network("100.64.0.0/10")
PRIVATE = [ipaddress.ip_network(n) for n in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")]


def interfaces():
    result = subprocess.run(
        ["ip", "-j", "-4", "addr", "show", "up"], check=True, capture_output=True, timeout=3
    )
    found = {}
    for device in json.loads(result.stdout):
        if "LOWER_UP" not in device["flags"]:
            continue
        name = device["ifname"]
        for row in device["addr_info"]:
            addr = ipaddress.IPv4Interface(f"{row['local']}/{row['prefixlen']}")
            if name == "tailscale0" and addr.ip in TAILNET:
                found[str(addr.ip)] = ("Tailscale", TAILNET)
            elif (
                name.startswith("wl") or (Path("/sys/class/net") / name / "wireless").is_dir()
            ) and any(addr.ip in n and addr.network.subnet_of(n) for n in PRIVATE):
                found[str(addr.ip)] = ("Wi-Fi", addr.network)
    return found


class PrivateWeb:
    def __init__(self, root):
        self.serve_host = ""
        self.flag = root / ".private-web"
        self.users = Users(root)
        self.lock = threading.Lock()
        self.server = None
        self.thread = None
        self.routes = {}
        self.pin = ""
        self.error = ""

    async def login(self, req, data):
        remote = req.scope["scheme"] == "https"
        # Serve proxies over loopback. Ignore arbitrary forwarded addresses.
        client = req.client.host
        if req.scope["server"] == ("127.0.0.1", SERVE_BACKEND):
            client = req.headers.get("tailscale-user-login") or client
        try:
            token = await asyncio.to_thread(self.users.sign_in, data, req.state.origin, client)
        except TimeoutError:
            return JSONResponse({"error": "ลองหลายครั้งเกินไป กรุณารอ 1 นาที"}, 429,
                                headers={"Retry-After": "60"})
        if not token:
            return JSONResponse({"error": "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง หรือบัญชีถูกปิด"}, 401)
        result = JSONResponse({"ok": True}, headers={"Cache-Control": "no-store"})
        result.set_cookie(COOKIE if remote else LOCAL_COOKIE, token, max_age=DURATION,
                          secure=remote, httponly=True, samesite="strict")
        return result

    def check(self, req):
        host = req.headers.get("host", "")
        # A dedicated loopback socket behind Tailscale Serve must never
        # inherit the privileges of the separate local management endpoint.
        via_serve = req.scope["server"] == ("127.0.0.1", SERVE_BACKEND)
        remote = via_serve or req.scope["scheme"] == "https"
        if via_serve:
            if (not self.serve_host or host != self.serve_host or req.client.host != "127.0.0.1"
                    or req.headers.get("x-forwarded-proto") != "https"):
                return JSONResponse({"error": "Invalid Tailscale origin"}, 403)
            req.scope["scheme"] = "https"
        elif remote:
            ip, port = req.scope["server"]
            route = self.routes.get(ip)
            if (
                not route
                or host != f"{ip}:{port}"
                or ipaddress.ip_address(req.client.host) not in route[1]
            ):
                return JSONResponse(
                    {"error": "ใช้ลิงก์ล่าสุดจากเครื่องหลัก และเชื่อมต่อ Wi-Fi วงเดียวกันหรือ Tailscale ให้ตรงกับลิงก์"},
                    403,
                )
        elif not re.fullmatch(r"(127\.0\.0\.1|localhost)(:\d+)?", host) or req.client.host not in (
            "127.0.0.1",
            "::1",
        ):
            return JSONResponse({"error": "Local access only"}, 403)
        origin = f"{req.scope['scheme']}://{host}"
        if req.method != "GET" and (
            req.headers.get("x-factory") != "1" or req.headers.get("origin", origin) != origin
        ):
            return JSONResponse({"error": "กรุณาเปิดเว็บจากลิงก์เครื่องหลักโดยตรงแล้วลองอีกครั้ง"}, 403)
        req.state.origin = origin
        path = req.url.path
        if req.method == "GET" and path in PUBLIC:
            return None
        if req.method == "POST" and path == "/api/private-login":
            return None
        key = COOKIE if remote else LOCAL_COOKIE
        cookie = req.cookies.get(key, "")
        if req.method == "POST" and path == "/api/private-logout":
            with self.users.lock:
                self.users.sessions.pop(cookie, None)
            result = JSONResponse({"ok": True})
            result.delete_cookie(key, secure=remote, httponly=True, samesite="strict")
            return result
        req.state.user = self.users.resolve(cookie, origin)
        if not req.state.user:
            if req.method == "GET" and path == "/" and "text/html" in req.headers.get("accept", ""):
                return FileResponse(
                    WEB / "signin.html",
                    headers={
                        "Cache-Control": "no-store",
                        "X-Frame-Options": "DENY",
                        "Content-Security-Policy": "default-src 'self'; img-src data:; form-action 'none'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
                    },
                )
            return JSONResponse(
                {"error": "กรุณาเข้าสู่ระบบ"},
                401,
                headers={"Cache-Control": "no-store"},
            )
        restricted = path.rstrip("/") in ("/api/network", "/api/transfer", "/api/transfer/guide")
        if (restricted or path.rstrip("/") == "/api/users") and req.state.user["role"] != "admin":
            return JSONResponse({"error": "เฉพาะผู้ดูแลระบบเท่านั้น"}, 403)
        if remote and restricted:
            return JSONResponse({"error": "จัดการการเชื่อมต่อและย้ายเครื่องได้จาก localhost เท่านั้น"}, 403)
        return None

    def close(self):
        self.serve_host = ""
        with self.users.lock:
            self.users.sessions = {k:v for k,v in self.users.sessions.items()
                                   if not v[1].startswith("https://")}
        self.routes = {}
        self.pin = ""
        if self.server:
            self.server.should_exit = True
            self.thread.join(timeout=5)
            self.server = self.thread = None

    def _serve_windows(self, app):
        status = subprocess.run(
            ["tailscale.exe", "status", "--json"], capture_output=True, check=True, timeout=8
        )
        name = json.loads(status.stdout)["Self"]["DNSName"].rstrip(".").lower()
        if not re.fullmatch(r"[a-z0-9.-]+\.ts\.net", name):
            raise ValueError("No tailnet DNS name")
        sock = socket.socket()
        try:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            sock.bind(("127.0.0.1", SERVE_BACKEND))
            sock.listen()
            self.serve_host = f"{name}:{SERVE_PORT}"
            config = uvicorn.Config(
                app, lifespan="off", access_log=False, log_config=None,
                proxy_headers=False, ws="none", timeout_graceful_shutdown=3
            )
            self.server = uvicorn.Server(config)
            self.thread = threading.Thread(
                target=self.server.run, kwargs={"sockets": [sock]}, daemon=True
            )
            self.thread.start()
            for _ in range(100):
                if self.server.started:
                    return
                if not self.thread.is_alive():
                    break
                time.sleep(0.02)
            raise OSError("Serve backend startup failed")
        finally:
            if not self.server or not self.server.started:
                sock.close()

    def _start(self, app):
        if os.name == "nt":
            return self._serve_windows(app)
        routes = interfaces()
        if not routes:
            self.error = "ไม่พบ IPv4 ใน Wi-Fi ส่วนตัวหรือ Tailscale ตรวจเครือข่ายแล้วกดเชื่อมต่อใหม่"
            return
        sockets = []
        try:
            for ip in list(routes):
                sock = socket.socket()
                try:
                    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                    sock.bind((ip, PORT))
                    sock.listen()
                except OSError:
                    sock.close()
                    self.error += f"เปิด {routes[ip][0]} ไม่ได้ ตรวจพอร์ต {PORT} "
                    del routes[ip]
                else:
                    sockets.append(sock)
            if not sockets:
                return
            # TLS private key exists on disk only while loading the SSL context.
            with tempfile.TemporaryDirectory() as tmp:
                key, cert = Path(tmp) / "key.pem", Path(tmp) / "cert.pem"
                subprocess.run(
                    [
                        "openssl",
                        "req",
                        "-x509",
                        "-newkey",
                        "rsa:2048",
                        "-nodes",
                        "-days",
                        "90",
                        "-subj",
                        "/CN=Content Factory",
                        "-addext",
                        "subjectAltName=" + ",".join("IP:" + ip for ip in routes),
                        "-keyout",
                        str(key),
                        "-out",
                        str(cert),
                    ],
                    check=True,
                    capture_output=True,
                    timeout=12,
                )
                config = uvicorn.Config(
                    app,
                    lifespan="off",
                    access_log=False,
                    log_config=None,
                    proxy_headers=False,
                    ws="none",
                    ssl_keyfile=str(key),
                    ssl_certfile=str(cert),
                    timeout_graceful_shutdown=3,
                )
                config.load()
                self.pin = hashlib.sha256(ssl.PEM_cert_to_DER_cert(cert.read_text())).hexdigest()
            self.routes = routes
            self.server = uvicorn.Server(config)
            self.thread = threading.Thread(
                target=self.server.run, kwargs={"sockets": sockets}, daemon=True
            )
            self.thread.start()
            for _ in range(100):
                if self.server.started:
                    return
                if not self.thread.is_alive():
                    break
                time.sleep(0.02)
            raise OSError("HTTPS startup failed")
        finally:
            if not self.server or not self.server.started:
                for sock in sockets:
                    sock.close()

    def configure(self, app, op):
        with self.lock:
            if op in ("enable", "disable", "startup"):
                self.close()
                self.error = ""
                if op == "disable":
                    self.flag.unlink(missing_ok=True)
                else:
                    if op == "enable":
                        self.flag.touch()
                    if self.flag.is_file():
                        try:
                            self._start(app)
                        except (OSError, ValueError, subprocess.SubprocessError):
                            self.close()
                            self.error = ("ตรวจสอบ Tailscale และพอร์ต 18766" if os.name == "nt" else "เปิด HTTPS ไม่ได้ ตรวจ IP พอร์ตและ OpenSSL บนเครื่องหลัก")
            return {
                "enabled": self.flag.is_file(),
                "error": self.error,
                "links": [{"name": "Tailscale", "url": f"https://{self.serve_host}/"}]
                if self.serve_host else [
                    {"name": route[0], "url": f"https://{ip}:{PORT}/"}
                    for ip, route in self.routes.items()
                ],
                "fingerprint": self.pin,
            }
