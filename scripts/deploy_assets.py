#!/usr/bin/env python3
"""Upload Phonics Critters static HTML/CSS/JS/voice assets to Cloudflare Worker KV."""

from __future__ import annotations

import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def collect_assets() -> list[tuple[Path, str, str]]:
    assets: list[tuple[Path, str, str]] = [
        (ROOT / "index.html", "asset:index.html", "text/html; charset=utf-8"),
        (ROOT / "css" / "styles.css", "asset:css/styles.css", "text/css; charset=utf-8"),
    ]
    for p in sorted((ROOT / "js").glob("*.js")):
        assets.append((p, f"asset:{p.relative_to(ROOT).as_posix()}", "application/javascript; charset=utf-8"))
    for p in sorted((ROOT / "audio" / "voice").glob("*.m4a")):
        assets.append((p, f"asset:{p.relative_to(ROOT).as_posix()}", "audio/mp4"))
    return assets


def main() -> int:
    base_url = os.environ.get("PHONICS_BASE_URL", "").strip().rstrip("/")
    token = os.environ.get("PHONICS_ADMIN_TOKEN", "").strip()
    if not base_url or not token:
        print("Error: Set PHONICS_BASE_URL and PHONICS_ADMIN_TOKEN in the environment.", file=sys.stderr)
        return 1

    assets = collect_assets()
    endpoint = f"{base_url}/api/admin/asset"
    for path, key, ctype in assets:
        data = path.read_bytes()
        req = urllib.request.Request(
            endpoint,
            data=data,
            method="PUT",
            headers={
                "Authorization": f"Bearer {token}",
                "X-Asset-Key": key,
                "Content-Type": ctype,
                "User-Agent": "PhonicsCrittersDeploy/1.0",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                print(f"Uploaded {key} ({len(data)} bytes) -> {resp.status}")
        except urllib.error.HTTPError as exc:
            print(f"Failed {key}: HTTP {exc.code}", file=sys.stderr)
            return 1
    print(f"All {len(assets)} assets uploaded cleanly!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
