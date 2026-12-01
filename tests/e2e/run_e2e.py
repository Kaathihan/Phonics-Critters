#!/usr/bin/env python3
"""Chrome CDP E2E test suite for Phonics Critters!"""

from __future__ import annotations

import functools
import http.server
import socketserver
import sys
import threading
import time
from pathlib import Path

sys.dont_write_bytecode = True

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
from cdp_harness import ChromeCDPSession  # noqa: E402


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:  # noqa: A002
        pass

    def do_POST(self) -> None:
        if self.path == "/api/log":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"ok":true}')
            return
        self.send_response(404)
        self.end_headers()


def start_static_server() -> tuple[http.server.ThreadingHTTPServer, int]:
    handler = functools.partial(QuietHandler, directory=str(ROOT))
    # Threaded: Chrome opens several parallel (and speculative) connections, and a
    # single-threaded server would block on an idle one until navigation timed out.
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    server.daemon_threads = True
    port = server.server_address[1]
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    return server, port


def main() -> int:
    server, port = start_static_server()
    url = f"http://127.0.0.1:{port}/index.html"
    try:
        with ChromeCDPSession() as cdp:
            cdp.navigate(url)
            cdp.wait_for_selector("[data-testid='pc-coins']")
            coins_0 = cdp.get_text("[data-testid='pc-coins']")
            assert "0" in coins_0, f"Expected 0 coins, got {coins_0}"
            print("PASS: 1. Phonics Critters loaded cleanly")

            # Play 3 correct rounds in a row -> +15 coins & unlock Crown accessory!
            for _ in range(3):
                cdp.eval_js("""
                    (() => {
                      const hint = (document.getElementById('pc-story-prompt').textContent || '').trim();
                      const targetLetter = hint.charAt(0).toUpperCase();
                      const btn = Array.from(document.querySelectorAll('.pc-choice-btn'))
                        .find(b => b.getAttribute('data-choice-key') === targetLetter);
                      if (btn) btn.click();
                    })()
                """)
                time.sleep(1.4)

            coins_1 = cdp.get_text("[data-testid='pc-coins']")
            assert "15" in coins_1, f"Expected 15 coins after 3 rounds, got {coins_1}"
            critter_txt = cdp.get_text("[data-testid='pc-critter']")
            assert "👑" in critter_txt, f"Expected unlocked crown on streak, got {critter_txt}"
            print("PASS: 2. 3-round streak earned 15 coins & unlocked Golden Crown")

            # Hatch Mystery Egg!
            cdp.click_selector("[data-testid='pc-prize-btn']")
            time.sleep(0.3)
            coins_2 = cdp.get_text("[data-testid='pc-coins']")
            assert "0" in coins_2, f"Expected 0 coins after hatching 15-coin egg, got {coins_2}"
            print("PASS: 3. Mystery Egg hatched critter #2")

            # Switch to Word Bubbles mode
            cdp.click_selector("[data-testid='pc-mode-bubbles']")
            time.sleep(0.25)
            has_bubbles = cdp.eval_js("document.querySelectorAll('.pc-choice-btn.is-bubble').length === 3")
            assert has_bubbles, "Expected 3 floating bubble choices"
            print("PASS: 4. Word Bubbles mode active")

            # Open Grown-Up Corner
            cdp.click_selector("[data-testid='pc-gear-btn']")
            cdp.fill_selector("[data-testid='pc-gate-input']", "12")
            cdp.click_selector("[data-testid='pc-gate-ok']")
            summary = cdp.get_text("[data-testid='pc-stats-summary']")
            assert "Attempts:" in summary, f"Expected Grown-Up stats, got {summary}"
            cdp.click_selector("[data-testid='pc-modal-close']")
            print("PASS: 5. Grown-Up Corner gate & stats verified")

            errs = cdp.get_console_errors()
            if errs:
                raise AssertionError(f"Console/network errors detected: {errs}")
            print("ALL PHONICS E2E CHECKS PASSED (0 console errors)!")
    finally:
        server.shutdown()
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
