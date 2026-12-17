import base64
import hashlib
import http.client
import ipaddress
import json
import socket
import ssl
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import FastAPI, Request

from factory import network


class PrivateWebTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.web = network.PrivateWeb(Path(temp.name))
        self.addCleanup(self.web.close)

    def test_private_interfaces_only(self):
        ips = [
            ("wlan0", "10.0.1.4"),
            ("wlp2s0", "192.168.0.4"),
            ("tailscale0", "100.67.1.2"),
            ("wlan1", "8.8.8.8"),
            ("lo", "127.0.0.1"),
            ("docker0", "172.17.0.1"),
            ("eth0", "100.64.2.6"),
            ("tailscale2", "192.168.0.1"),
        ]
        with patch("factory.network.subprocess.run") as probe:
            probe.return_value.stdout = json.dumps(
                [
                    {
                        "flags": ["LOWER_UP"],
                        "ifname": name,
                        "addr_info": [{"local": ip, "prefixlen": 24}],
                    }
                    for name, ip in ips
                ]
            )
            routes = network.interfaces()
        self.assertEqual(list(routes), [ip for _, ip in ips[:3]])
        self.assertNotIn(ipaddress.ip_address("10.0.2.1"), routes["10.0.1.4"][1])
        self.assertIn(ipaddress.ip_address("100.111.2.3"), routes["100.67.1.2"][1])

    def test_serve_backend_cannot_bypass_web_login(self):
        self.web.serve_host = "videoai.example.ts.net:8766"
        self.web.users.change(None, dict(op="create", username="tester", password="test-example",
                                         role="admin"), bootstrap=True)
        def check(host, path="/api/state", proto="https", token=""):
            req = Request({
                "type": "http", "method": "GET", "path": path, "scheme": "http",
                "server": ("127.0.0.1", network.SERVE_BACKEND),
                "client": ("127.0.0.1", 31122),
                "headers": [(b"host", host.encode()), (b"x-forwarded-proto", proto.encode()),
                            (b"cookie", (network.COOKIE + "=" + token).encode())],
            })
            response = self.web.check(req)
            return response.status_code if response else 200
        self.assertEqual(check("localhost:18766"), 403)
        self.assertEqual(check(self.web.serve_host, proto="http"), 403)
        self.assertEqual(check(self.web.serve_host), 401)
        token = self.web.users.sign_in(dict(username="tester", password="test-example"),
                                       "https://" + self.web.serve_host, "local")
        self.assertEqual(check(self.web.serve_host, token=token), 200)
        self.assertEqual(check(self.web.serve_host, "/api/network", token=token), 403)
        self.assertEqual(check(self.web.serve_host, "/api/transfer", token=token), 403)

    @unittest.skipIf(network.os.name == "nt", "Linux direct HTTPS uses OpenSSL, Windows uses Serve")
    def test_https_login_origin_and_session_revocation(self):
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        app = FastAPI()

        @app.middleware("http")
        async def gate(req: Request, call_next):
            return self.web.check(req) or await call_next(req)

        self.web.users.change(None, dict(op="create", username="tester", password="test-example",
                                         role="admin"), bootstrap=True)

        @app.post("/api/private-login")
        async def login_page(req: Request):
            return await self.web.login(req, await req.json())

        @app.api_route("/", methods=["GET", "POST"])
        def homepage():
            return {"ok": True}

        def call(headers=None, path="/", method="GET", response_headers=None, password="test-example"):
            c = http.client.HTTPSConnection(
                "127.0.0.1", port, context=ssl._create_unverified_context(), timeout=3
            )
            try:
                c.connect()
                self.assertEqual(hashlib.sha256(c.sock.getpeercert(True)).hexdigest(), self.web.pin)
                payload = json.dumps(dict(username="tester", password=password)) if path.endswith("login") else None
                c.request(method, path, body=payload, headers=headers or {})
                response = c.getresponse()
                if response_headers is not None:
                    response_headers.update(response.headers)
                response.read()
                return response.status
            finally:
                c.close()

        fake = {"127.0.0.1": ("Wi-Fi", ipaddress.ip_network("127.0.0.0/8"))}
        with patch.object(network, "interfaces", return_value=fake), patch.object(network, "PORT", port):
            self.assertFalse(self.web.configure(app, "startup")["links"])
            info = self.web.configure(app, "enable")
            self.assertTrue(info["links"])
            self.assertEqual(call(), 401)
            page = {}
            self.assertEqual(call({"Accept": "text/html"}, response_headers=page), 200)
            self.assertNotIn("www-authenticate", {k.lower() for k in page})
            self.assertEqual(call({"Accept": "text/html"}, "/api/state"), 401)
            login = {
                "Content-Type": "application/json",
                "X-Factory": "1",
                "Origin": info["links"][0]["url"][:-1],
            }
            self.assertEqual(
                call(login, "/api/private-login", "POST", password="wrong"), 401
            )
            self.assertEqual(
                call({**login, "Origin": "https://wrong.example"}, "/api/private-login", "POST"), 403
            )

            def sign_in():
                result = {}
                self.assertEqual(call(login, "/api/private-login", "POST", result), 200)
                cookie = {k.lower(): v for k, v in result.items()}["set-cookie"]
                for flag in ("httponly", "secure", "samesite=strict", "max-age=43200"):
                    self.assertIn(flag, cookie.lower())
                return {"Cookie": cookie.split(";")[0], "X-Factory": "1"}

            signed = sign_in()
            self.assertEqual(call(signed), 200)
            self.assertEqual(call(signed, "/api/network", "POST"), 403)
            self.assertEqual(call(signed, "/api/private-logout", "POST"), 200)
            self.assertEqual(call(signed), 401)
            signed = sign_in()
            self.assertEqual(call({"Host": "localhost:8765"}), 403)
            self.assertEqual(call({"X-Forwarded-Proto": "http", "X-Forwarded-For": "127.0.0.1"}), 401)
            auth = {
                "Authorization": "Basic "
                + base64.b64encode(b"factory:test-example").decode()
            }
            self.assertEqual(call(auth), 401)
            auth = signed
            self.assertEqual(call(auth, "/api/network", "POST"), 403)
            self.assertEqual(call(auth, "/api/transfer", "POST"), 403)
            self.assertEqual(call(auth, method="POST"), 403)
            self.assertEqual(
                call({**auth, "X-Factory": "1", "Origin": "https://wrong.example"}, method="POST"), 403
            )
            self.assertEqual(
                call({**auth, "X-Factory": "1", "Origin": info["links"][0]["url"][:-1]}, method="POST"),
                200,
            )
            self.assertNotIn("password", self.web.configure(app, "startup"))
            self.assertEqual(call(auth), 401)
            self.assertEqual(call(signed), 401)
            self.assertFalse(self.web.configure(app, "disable")["links"])
            self.assertFalse(self.web.flag.exists())
            with self.assertRaises(OSError):
                call()
