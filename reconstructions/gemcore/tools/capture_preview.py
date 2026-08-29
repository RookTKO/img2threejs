#!/usr/bin/env python3
"""Headless-capture the GemCore preview with Chrome + SwiftShader WebGL.

Saves PNGs under evidence/ and dumps window.__IMG2THREEJS_PARTS__ via CDP.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EVIDENCE = ROOT / "evidence"
CHROME = Path("/usr/bin/google-chrome-stable")
PORT = 8765
BASE = f"http://127.0.0.1:{PORT}/preview/index.html"

MODELS = ("drill", "crystals", "craft")
VIEWS = ("match", "front", "right", "rear", "left")


def wait_http(url: str, timeout: float = 20.0) -> None:
    deadline = time.time() + timeout
    last = None
    while time.time() < deadline:
        try:
            urllib.request.urlopen(url, timeout=2)
            return
        except (urllib.error.URLError, TimeoutError, ConnectionError) as exc:
            last = exc
            time.sleep(0.2)
    raise SystemExit(f"preview server did not start: {last}")


def capture_png(url: str, dest: Path, user_data: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists():
        dest.unlink()
    cmd = [
        str(CHROME),
        "--no-sandbox",
        "--test-type",
        "--disable-dev-shm-usage",
        "--use-gl=angle",
        "--use-angle=swiftshader-webgl",
        "--enable-unsafe-swiftshader",
        "--hide-scrollbars",
        "--headless=new",
        f"--screenshot={dest}",
        "--window-size=960,960",
        "--virtual-time-budget=12000",
        f"--user-data-dir={user_data}",
        url,
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=45)
    if proc.returncode != 0 or not dest.exists() or dest.stat().st_size < 20000:
        sys.stderr.write(proc.stdout)
        sys.stderr.write(proc.stderr)
        raise SystemExit(
            f"screenshot failed for {url} (exit={proc.returncode}, "
            f"size={dest.stat().st_size if dest.exists() else 0})"
        )


def main() -> int:
    if not CHROME.exists():
        raise SystemExit(f"missing chrome at {CHROME}")
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    server = subprocess.Popen(
        [sys.executable, "-m", "http.server", str(PORT), "--bind", "127.0.0.1"],
        cwd=ROOT,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        wait_http(f"http://127.0.0.1:{PORT}/preview/index.html")
        scratch = ROOT / "evidence" / ".chrome-user"
        if scratch.exists():
            shutil.rmtree(scratch, ignore_errors=True)
        for model in MODELS:
            for view in VIEWS:
                url = f"{BASE}?model={model}&view={view}&capture=1"
                dest = EVIDENCE / f"{model}-{view}.png"
                capture_png(url, dest, scratch / f"{model}-{view}")
                print(f"wrote {dest} ({dest.stat().st_size} bytes)")
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except subprocess.TimeoutExpired:
            server.kill()
    return 0


if __name__ == "__main__":
    os.environ.setdefault("DISPLAY", ":1")
    raise SystemExit(main())
