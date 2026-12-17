"""Server-local web identities. Never exported with media or shared with Codex."""
import getpass
import hashlib
import hmac
import re
import secrets
import sqlite3
import sys
import threading
import time
from contextlib import contextmanager
from pathlib import Path

PUBLIC = "id, username, role, enabled, last_login"
DURATION = 43200


def digest(password, salt):
    return hashlib.scrypt(password.encode(), salt=salt, n=32768, r=8, p=1, maxmem=67108864)


def valid_password(value):
    if not isinstance(value, str) or not 10 <= len(value) <= 128 or not value.strip():
        raise ValueError("กรุณาใช้รหัสผ่าน 10–128 ตัวอักษร")
    return value


class Users:
    def __init__(self, root):
        self.path = root / "web-users.sqlite"
        self.lock = threading.RLock()
        self.sessions = {}
        self.attempts = {}
        with self.db() as db:
            db.execute("""CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE COLLATE NOCASE,
                role TEXT NOT NULL CHECK(role IN ('admin','operator')),
                enabled INTEGER NOT NULL DEFAULT 1, salt BLOB NOT NULL, digest BLOB NOT NULL,
                revision INTEGER NOT NULL DEFAULT 1, last_login INTEGER)""")

    @contextmanager
    def db(self, write=False):
        db = sqlite3.connect(self.path)
        db.row_factory = sqlite3.Row
        try:
            with db:
                if write:
                    db.execute("BEGIN IMMEDIATE")
                yield db
        finally:
            db.close()

    def list(self):
        with self.db() as db:
            return [dict(r) for r in db.execute(f"SELECT {PUBLIC} FROM users ORDER BY id")]

    def sign_in(self, data, origin, client):
        name, password = data.get("username"), data.get("password")
        if not isinstance(name, str) or not isinstance(password, str) or len(password) > 128:
            return None
        now = time.monotonic()
        with self.lock:
            self.attempts = {k: [t for t in times if t > now - 60]
                             for k, times in self.attempts.items() if times and times[-1] > now - 60}
            tries = self.attempts.setdefault(client, [])
            if len(tries) >= 8 or sum(map(len, self.attempts.values())) >= 60:
                raise TimeoutError
            tries.append(now)
        with self.db() as db:
            row = db.execute("SELECT * FROM users WHERE username=?", (name.strip(),)).fetchone()
            actual = digest(password, row["salt"] if row else bytes(16))
            if not row or not hmac.compare_digest(actual, row["digest"]) or not row["enabled"]:
                return None
            db.execute("UPDATE users SET last_login=? WHERE id=?", (int(time.time()), row["id"]))
        with self.lock:
            self.attempts.pop(client, None)
            self.sessions = {k:v for k,v in self.sessions.items() if v[0] > now}
            if len(self.sessions) >= 256:
                del self.sessions[next(iter(self.sessions))]
            token = secrets.token_urlsafe(32)
            self.sessions[token] = (now + DURATION, origin, row["id"], row["revision"])
            return token

    def resolve(self, token, origin):
        with self.lock:
            item = self.sessions.get(token)
        if not item or item[0] <= time.monotonic() or item[1] != origin:
            return None
        with self.db() as db:
            user = db.execute(f"SELECT {PUBLIC},revision FROM users WHERE id=? AND revision=? AND enabled=1",
                              item[2:]).fetchone()
            return dict(user) if user else None

    def change(self, actor, data, *, bootstrap=False):
        op, uid = data.get("op"), data.get("id")
        password = data.get("password", "")
        role = data.get("role")
        name = data.get("username", "")
        if op not in ("create", "update", "delete", "password"):
            raise ValueError("คำสั่งไม่ถูกต้อง")
        if op == "create":
            if not isinstance(name, str) or not re.fullmatch(r"[a-zA-Z0-9._-]{3,40}", name):
                raise ValueError("ใช้ชื่อภาษาอังกฤษ ตัวเลข จุด ขีดกลาง หรือขีดล่าง 3–40 ตัว")
        elif type(uid) is not int or not 0 < uid < 2**63:
            raise ValueError("บัญชีไม่ถูกต้อง")
        if op in ("create", "update") and role not in ("admin", "operator"):
            raise ValueError("กรุณาเลือกสิทธิ์")
        if op in ("create", "password") or password != "":
            salt = secrets.token_bytes(16)
            hashed = digest(valid_password(password), salt)
        with self.db(write=True) as db:
            if bootstrap:
                if op != "create" or role != "admin" or db.execute("SELECT 1 FROM users").fetchone():
                    raise ValueError("มีบัญชีอยู่แล้ว")
            else:
                current = db.execute("SELECT * FROM users WHERE id=? AND enabled=1 AND revision=?",
                                     (actor["id"], actor["revision"])).fetchone()
                if not current or (op != "password" and current["role"] != "admin"):
                    raise ValueError("ไม่มีสิทธิ์จัดการบัญชี")
            if op == "create":
                try:
                    db.execute("INSERT INTO users(username, role, salt, digest) VALUES (?,?,?,?)",
                               (name, role, salt, hashed))
                except sqlite3.IntegrityError:
                    raise ValueError("ชื่อผู้ใช้นี้มีอยู่แล้ว") from None
                return
            if not db.execute("SELECT 1 FROM users WHERE id=?", (uid,)).fetchone():
                raise ValueError("ไม่พบบัญชีนี้")
            if op == "password":
                old = data.get("current")
                if (uid != actor["id"] or not isinstance(old, str) or len(old) > 128
                        or not hmac.compare_digest(digest(old, current["salt"]), current["digest"])):
                    raise ValueError("รหัสผ่านปัจจุบันไม่ถูกต้อง")
            else:
                if uid == actor["id"]:
                    raise ValueError("ไม่สามารถลบ ปิด หรือเปลี่ยนสิทธิ์บัญชีตัวเอง")
                if op == "delete":
                    db.execute("DELETE FROM users WHERE id=?", (uid,))
                else:
                    if type(data.get("enabled")) is not bool:
                        raise ValueError("สถานะไม่ถูกต้อง")
                    db.execute("UPDATE users SET role=?, enabled=?, revision=revision+1 WHERE id=?",
                               (role, data["enabled"], uid))
            if password and op != "delete":
                db.execute("UPDATE users SET salt=?, digest=?, revision=revision+1 WHERE id=?",
                           (salt, hashed, uid))
            if not db.execute("SELECT 1 FROM users WHERE role='admin' AND enabled=1").fetchone():
                raise ValueError("ต้องมีผู้ดูแลที่เปิดใช้งานอย่างน้อยหนึ่งคน")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python -m factory.web_users USERNAME")
    password = getpass.getpass() if sys.stdin.isatty() else sys.stdin.buffer.read().decode("utf8")
    Users(Path(__file__).resolve().parents[1] / "data").change(
        None, dict(op="create", role="admin", username=sys.argv[1], password=password), bootstrap=True)
    print("Administrator created")
