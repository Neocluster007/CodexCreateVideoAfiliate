"""User-driven Playwright MCP client. No bridge from Codex output to browser actions."""

import json
import os
import shutil
import subprocess
import threading
from urllib.parse import urlsplit

from .browser_env import browser_environment
from .codex import stop
from .engine import ROOT


class Browser:
    def __init__(self, root):
        self.root = root / "browser"
        self.root.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()
        self.proc = None
        self.serial = 0
        self.visible = False
        self.borrower = None
        self.tools = {}

    @property
    def connected(self):
        return bool(self.proc and self.proc.poll() is None and self.tools)

    def rpc(self, method, params, notify=False):
        self.serial += 1
        req = {"jsonrpc": "2.0", "method": method, "params": params}
        if not notify:
            req["id"] = self.serial
        p = self.proc
        timer = threading.Timer(40, p.kill)
        timer.start()
        try:
            p.stdin.write(json.dumps(req).encode() + b"\n")
            p.stdin.flush()
            if notify:
                return
            for line in p.stdout:
                r = json.loads(line)
                if r.get("id") == self.serial:
                    if "error" in r:
                        raise ValueError(r["error"].get("message", "MCP error"))
                    return r["result"]
            raise ValueError("Playwright MCP stopped. Check Chrome and Node.js.")
        finally:
            timer.cancel()

    def show_login(self, url):
        with self.lock:
            if not self.connected or not self.visible:
                self.connect(visible=True)
            self.action("new")
            self.action("navigate", url)

    def lend_profile(self, proc):
        # Chrome cannot open the same profile in two processes. Transfer only
        # the profile directory, never cookies or credentials.
        with self.lock:
            self.ensure_available()
            profile = self.root / "profile"
            if self.root.is_symlink() or profile.is_symlink():
                raise ValueError("ตรวจสอบตำแหน่งโปรไฟล์ MCP")
            self.close()
            self.borrower = proc
            return profile

    def ensure_available(self):
        if self.borrower is not None and self.borrower.poll() is None:
            raise ValueError("โปรไฟล์ MCP กำลังอัปโหลด กรุณาปิดหน้าต่างอัปโหลดหลังทำงานเสร็จ")
        self.borrower = None

    def connect(self, visible=False):
        self.ensure_available()
        env = browser_environment(visible)
        cli = ROOT / "node_modules/@playwright/mcp/cli.js"
        if not cli.is_file() or not shutil.which("node"):
            raise ValueError("Install Node.js and run npm ci")
        self.close()
        self.proc = subprocess.Popen(
            [
                "node",
                str(cli),
                *([] if visible else ["--headless"]),
                "--browser",
                "chrome",
                "--user-data-dir",
                str(self.root / "profile"),
                "--output-dir",
                str(self.root / "shots"),
                "--no-webmcp",
                "--codegen",
                "none",
                "--timeout-navigation",
                "20000",
                "--viewport-size",
                "1360x900",
            ],
            cwd=self.root,
            env=env,
            stdin=-1,
            stdout=-1,
            stderr=subprocess.DEVNULL,
            start_new_session=os.name != "nt",
        )
        self.visible = visible
        self.rpc(
            "initialize",
            {
                "protocolVersion": "2025-06-18",
                "capabilities": {},
                "clientInfo": {"name": "factory", "version": "1.0"},
            },
        )
        self.rpc("notifications/initialized", {}, True)
        self.tools = {t["name"]: t["inputSchema"] for t in self.rpc("tools/list", {})["tools"]}

    def close(self):
        with self.lock:
            if self.proc and self.proc.poll() is None:
                self.proc.stdin.close()
                try:
                    self.proc.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    self.proc.stdin = None
                    stop(self.proc)
            self.proc = None
            self.visible = False
            self.tools = {}

    def action(self, op, value="", ref="", index=0):
        with self.lock:
            if op == "disconnect":
                self.close()
                return {"text": "Disconnected"}
            if not self.connected:
                self.connect()
            if op == "navigate":
                parsed = urlsplit(value)
                if (
                    parsed.scheme not in ("https", "http")
                    or not parsed.hostname
                    or parsed.username
                    or parsed.password
                ):
                    raise ValueError("Use an HTTP(S) website")
            calls = {
                "test": ("tabs", {"action": "list"}),
                "snapshot": ("snapshot", {}),
                "navigate": ("navigate", {"url": value}),
                "screenshot": ("take_screenshot", {"type": "png"}),
                "click": ("click", {"ref": ref}),
                "fill": ("type", {"ref": ref, "text": value, "submit": False}),
            }
            if op in ("new", "select", "close", "list"):
                tool, args = "tabs", {"action": op}
                if op in ("close", "select"):
                    args["index"] = index
            elif op in calls:
                tool, args = calls[op]
            else:
                raise ValueError("Unknown browser action")
            name = "browser_" + tool
            if name not in self.tools:
                raise ValueError("Unavailable MCP tool")
            if "ref" in args and "target" in self.tools[name]["properties"]:
                args["target"] = args.pop("ref")
            ret = self.rpc("tools/call", {"name": name, "arguments": args})
            msg = "\n".join(c["text"] for c in ret["content"] if c["type"] == "text")
            if ret.get("isError") or msg.startswith("### Error"):
                raise ValueError(msg[:500])
            image = next((c["data"] for c in ret["content"] if c["type"] == "image"), None)
            return {"text": msg[:60000], "image": image}
