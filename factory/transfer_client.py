"""Standalone receiver. Only the Python standard library is needed before installation."""

import hashlib
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
from contextlib import closing
from pathlib import Path


def checked_path(root, name):
    parts = name.split("/")
    for part in parts:
        if (
            not re.fullmatch(r"[A-Za-z0-9._-]+", part)
            or part.endswith(".")
            or part.split(".")[0].upper()
            in {"CON", "PRN", "AUX", "NUL", *(f"{k}{i}" for k in ("COM", "LPT") for i in range(10))}
        ):
            raise ValueError("Unsafe file name")
    return root.joinpath(*parts)


def read_exact(stream, size):
    data = stream.read(size)
    if len(data) != size:
        raise ValueError("Transfer interrupted. Create a new link and try again.")
    return data


def restore(stream, parent):
    target = parent / "AI-Content-Factory"
    if target.exists() or target.is_symlink():
        raise ValueError("AI-Content-Factory already exists. Choose another parent folder.")
    length = int.from_bytes(read_exact(stream, 4), "big")
    if not 0 < length <= 32 * 1024**2:
        raise ValueError("Invalid transfer manifest")
    files = json.loads(read_exact(stream, length))
    total = sum(size for _, size in files)
    if shutil.disk_usage(parent).free < total + 512 * 1024**2:
        raise ValueError("Not enough space. Free at least %.2f GiB." % (total / 1024**3 + 0.5))
    print(f"Receiving {len(files)} files ({total / 1024**3:.2f} GiB)", flush=True)
    root = Path(tempfile.mkdtemp(dir=parent, prefix=".factory-receiving-"))
    done, last = 0, -1
    try:
        for name, size in files:
            dest = checked_path(root, name)
            dest.parent.mkdir(parents=True, exist_ok=True)
            digest = hashlib.sha256()
            with dest.open("xb") as out:
                while size > 0:
                    block = read_exact(stream, min(size, 1024**2))
                    digest.update(block)
                    out.write(block)
                    size -= len(block)
                    done += len(block)
                    percent = done * 100 // total
                    if percent != last:
                        print(f"\r{percent}% ", end="", flush=True)
                        last = percent
            if digest.digest() != read_exact(stream, 32):
                raise ValueError(f"Checksum mismatch for {name}")
        if read_exact(stream, 4) != b"DONE":
            raise ValueError("Incomplete transfer")
        database = root / "data/factory.sqlite"
        if not all(
            (root / f).is_file() for f in ["run.py", "start.cmd", "start.sh", "data/factory.sqlite"]
        ):
            raise ValueError("Missing application or database")
        with closing(sqlite3.connect(database)) as db:
            if db.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
                raise ValueError("Database check failed")
            projects = [row[0] for row in db.execute("SELECT id FROM projects")]
            for pid in projects:
                if not re.fullmatch("[a-f0-9]{32}", pid):
                    raise ValueError("Invalid project ID")
                (root / "data" / pid).mkdir(exist_ok=True)
        (root / "data/.migration-hold").write_text("target", encoding="ascii")
        if target.exists() or target.is_symlink():
            raise ValueError("Destination already exists")
        root.rename(target)
        print(f"\nVerified {len(projects)} projects. Saved to {target}", flush=True)
        return target
    finally:
        if root.exists():
            shutil.rmtree(root)


def receive(stream):
    try:
        target = restore(stream, Path.cwd())
    except (OSError, ValueError, sqlite3.Error) as exc:
        raise SystemExit(str(exc)) from None
    finally:
        stream.close()
    print("Automation paused. Stop the old instance and check accounts before resuming.")
    if "--copy-only" in sys.argv:
        return
    command = ["cmd.exe", "/d", "/c", "start.cmd"] if os.name == "nt" else ["bash", "start.sh", "--open"]
    env = os.environ.copy()
    env.pop("AICF_DATA", None)
    raise SystemExit(subprocess.call(command, cwd=target, env=env))
