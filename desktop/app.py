from __future__ import annotations

import os
import socket
import sys
import threading
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import uvicorn
import webview

from backend.main import create_app


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _wait_for_server(url: str, timeout: float = 15.0) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(f"{url}/api/health", timeout=1.0) as resp:
                if resp.status == 200:
                    return
        except Exception:
            time.sleep(0.1)


def main() -> None:
    os.chdir(ROOT)
    port = _find_free_port()
    url = f"http://127.0.0.1:{port}"

    app = create_app()
    config = uvicorn.Config(
        app,
        host="127.0.0.1",
        port=port,
        log_level="warning",
        access_log=False,
    )
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()

    _wait_for_server(url)

    icon_path = ROOT / "client" / "public" / "icons" / "studyquest-icon-192.png"
    webview.create_window(
        "StudyQuest",
        url,
        width=1280,
        height=840,
        min_size=(900, 620),
    )
    try:
        webview.start(icon=str(icon_path) if icon_path.exists() else None)
    finally:
        server.should_exit = True


if __name__ == "__main__":
    main()
