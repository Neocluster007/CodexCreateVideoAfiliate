"""Bind before recovery so opening a second copy cannot requeue active jobs."""

import os
from pathlib import Path
import socket
import sys
import threading
import webbrowser

import uvicorn

PORT = 8766 if os.name == "nt" else 8765
ADDRESS = ("127.0.0.1", PORT)
URL = f"http://127.0.0.1:{PORT}/"

if os.name == "nt":
    # pythonw has no console. Uvicorn's formatter still needs file-like streams.
    if sys.stderr is None:
        from datetime import date
        logs = Path(__file__).resolve().parent / ".venv-win" / "logs"
        logs.mkdir(exist_ok=True)
        sys.stderr = (logs / f"server-{date.today()}.log").open("a", encoding="utf8", buffering=1)
    if sys.stdout is None:
        sys.stdout = sys.stderr
    scripts = Path(__file__).resolve().parent / ".venv-win" / "Scripts"
    os.environ["PATH"] = str(scripts) + os.pathsep + os.environ.get("PATH", "")
    os.environ["PYTHONUTF8"] = "1"


def main():
    with socket.socket() as sock:
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        else:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.bind(ADDRESS)
        except OSError as exc:
            raise SystemExit(
                f"Port {PORT} unavailable. Check {URL} before starting another instance. {exc}"
            ) from exc
        server = uvicorn.Server(uvicorn.Config("factory.app:app", access_log=False, proxy_headers=False))
        if "--open" in sys.argv:

            def show():
                while not server.started and not server.should_exit:
                    threading.Event().wait(0.2)
                if server.started:
                    from factory.engine import DATA

                    webbrowser.open(URL + ("#transfer" if (DATA / ".migration-hold").exists() else ""))

            threading.Thread(target=show, daemon=True).start()
        print(f"AI Content Factory  {URL}", flush=True)
        server.run(sockets=[sock])


if __name__ == "__main__":
    main()
