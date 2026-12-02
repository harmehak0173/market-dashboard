"""Opens the Stock Analysis Dashboard (dashboard/server.py) in your browser, starting it first if needed.
A desktop shortcut can run this file with pythonw.exe and --open.

    .venv\\Scripts\\python.exe scripts\\news_dashboard.py --open      start (if needed) and open the page
    .venv\\Scripts\\python.exe scripts\\news_dashboard.py --stop      stop the server (Windows)

The server runs on this computer only (http://127.0.0.1:8765), logs to results\\dashboard\\server.log,
and stops by itself after 6 hours without use.
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
import time
import urllib.request
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
URL = "http://127.0.0.1:8765"
LOG = ROOT / "results" / "dashboard" / "server.log"


def up() -> bool:
    try:
        with urllib.request.urlopen(URL + "/api/health", timeout=2) as r:
            return r.status == 200
    except Exception:
        return False


def start() -> bool:
    LOG.parent.mkdir(parents=True, exist_ok=True)
    exe = ROOT / ".venv" / "Scripts" / "pythonw.exe"
    if not exe.exists():
        exe = Path(sys.executable)
    log = open(LOG, "a", encoding="utf-8")
    log.write(f"\n--- started {time.strftime('%Y-%m-%d %H:%M:%S')} ---\n")
    log.flush()
    flags = 0
    if os.name == "nt":
        flags = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.CREATE_NO_WINDOW
    subprocess.Popen([str(exe), "-m", "uvicorn", "dashboard.server:app", "--host", "127.0.0.1", "--port", "8765",
                      "--log-level", "warning"], cwd=ROOT, stdout=log, stderr=log, stdin=subprocess.DEVNULL,
                     creationflags=flags, close_fds=True)
    for _ in range(60):
        time.sleep(0.5)
        if up():
            return True
    return False


def stop() -> None:
    if os.name == "nt":
        out = subprocess.run(["netstat", "-ano", "-p", "TCP"], capture_output=True, text=True).stdout
        pids = {ln.split()[-1] for ln in out.splitlines() if "127.0.0.1:8765" in ln and "LISTENING" in ln}
        for pid in pids:
            subprocess.run(["taskkill", "/PID", pid, "/F"], capture_output=True)
        print("Stopped." if pids else "It wasn't running.")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--open", action="store_true", help="open the page in the browser")
    ap.add_argument("--stop", action="store_true", help="stop the server")
    a = ap.parse_args()
    if a.stop:
        stop()
        return
    if not up() and not start():
        msg = f"The dashboard didn't start. See {LOG}"
        print(msg)
        if os.name == "nt" and sys.executable.lower().endswith("pythonw.exe"):
            import ctypes
            ctypes.windll.user32.MessageBoxW(0, msg, "Stock Analysis Dashboard", 0x10)
        sys.exit(1)
    print("Dashboard running at", URL)
    if a.open or len(sys.argv) == 1:
        webbrowser.open(URL)


if __name__ == "__main__":
    main()
