"""Pure Python 3.14 stdlib CDP driver for headless Chrome via --remote-debugging-pipe.

Zero external dependencies and zero TCP connect() calls. Designed for offline
`file://` and local `http://` E2E testing inside restricted macOS sandboxes.
"""

from __future__ import annotations

import base64
import errno
import fcntl
import json
import os
import select
import shutil
import subprocess
import tempfile
import time
from pathlib import Path
from typing import Any

DEFAULT_CHROME_BIN = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

_KEY_MAP: dict[str, dict[str, Any]] = {
    "ArrowUp": {"key": "ArrowUp", "code": "ArrowUp", "vk": 38},
    "ArrowDown": {"key": "ArrowDown", "code": "ArrowDown", "vk": 40},
    "ArrowLeft": {"key": "ArrowLeft", "code": "ArrowLeft", "vk": 37},
    "ArrowRight": {"key": "ArrowRight", "code": "ArrowRight", "vk": 39},
    "Space": {"key": " ", "code": "Space", "vk": 32, "text": " "},
    " ": {"key": " ", "code": "Space", "vk": 32, "text": " "},
    "Enter": {"key": "Enter", "code": "Enter", "vk": 13, "text": "\r"},
    "Escape": {"key": "Escape", "code": "Escape", "vk": 27},
}

_IS_VISIBLE_FN = """
function __isElVisible(el) {
  if (!el) return false;
  if (el.closest('[hidden]')) return false;
  let cur = el;
  while (cur && cur.nodeType === 1) {
    const cs = getComputedStyle(cur);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) {
      return false;
    }
    cur = cur.parentElement;
  }
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}
function __findTarget(selector, visibleOnly) {
  const all = document.querySelectorAll(selector);
  if (!all.length) return null;
  if (!visibleOnly) return all[0];
  for (const el of all) {
    if (__isElVisible(el)) return el;
  }
  return null;
}
"""


class CDPError(RuntimeError):
    """Raised when Chrome fails to launch, disconnects, or returns a CDP/JS error."""


class ChromeCDPSession:
    """Headless Chrome CDP session over `--remote-debugging-pipe` (fds 3 & 4)."""

    def __init__(
        self,
        chrome_bin: str | None = None,
        width: int = 1280,
        height: int = 720,
        device_scale_factor: float = 2.0,
        headless: bool = True,
    ) -> None:
        self.chrome_bin = chrome_bin or os.environ.get("CHROME_BIN") or DEFAULT_CHROME_BIN
        self.width = int(width)
        self.height = int(height)
        self.device_scale_factor = float(device_scale_factor)
        self.headless = headless

        self._temp_dir: str | None = None
        self._stderr_path: str | None = None
        self._proc: subprocess.Popen[bytes] | None = None
        self._w_in: int | None = None
        self._r_out: int | None = None
        self._rx_buf = bytearray()
        self._next_id = 1
        self._session_id: str | None = None
        self._responses: dict[int, dict[str, Any]] = {}
        self._events: list[dict[str, Any]] = []
        self._errors: list[dict[str, Any]] = []
        self._load_event_count = 0
        self._closed = False

        self._start()

    def __enter__(self) -> ChromeCDPSession:
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        self.close()

    def _start(self) -> None:
        if not os.path.exists(self.chrome_bin):
            raise CDPError(f"Chrome binary not found at: {self.chrome_bin}")

        r_in: int | None = None
        w_in: int | None = None
        r_out: int | None = None
        w_out: int | None = None

        try:
            self._temp_dir = tempfile.mkdtemp(prefix="cdp_chrome_")
            user_data_dir = os.path.join(self._temp_dir, "profile")
            os.makedirs(user_data_dir, exist_ok=True)
            self._stderr_path = os.path.join(self._temp_dir, "chrome_stderr.log")

            r_in, w_in = os.pipe()
            r_out, w_out = os.pipe()

            def _map_cdp_fds() -> None:
                # Move pipe ends >= 5 first so dup2(3)/dup2(4) never clobber the other fd.
                hi_in = fcntl.fcntl(r_in, fcntl.F_DUPFD, 5)
                hi_out = fcntl.fcntl(w_out, fcntl.F_DUPFD, 5)
                os.dup2(hi_in, 3)
                os.dup2(hi_out, 4)
                os.set_inheritable(3, True)
                os.set_inheritable(4, True)
                os.close(hi_in)
                os.close(hi_out)

            cmd = [
                self.chrome_bin,
                "--headless=new" if self.headless else "--headless",
                "--no-sandbox",
                "--disable-gpu",
                "--remote-debugging-pipe",
                "--no-first-run",
                "--no-default-browser-check",
                "--disable-background-networking",
                f"--user-data-dir={user_data_dir}",
                "about:blank",
            ]

            stderr_file = None
            try:
                stderr_file = open(self._stderr_path, "wb")
                self._proc = subprocess.Popen(
                    cmd,
                    pass_fds=(3, 4),
                    preexec_fn=_map_cdp_fds,
                    stdin=subprocess.DEVNULL,
                    stdout=subprocess.DEVNULL,
                    stderr=stderr_file,
                    close_fds=True,
                )
            except Exception as exc:
                raise CDPError(f"Failed to launch Chrome: {exc}") from exc
            finally:
                if stderr_file is not None:
                    try:
                        stderr_file.close()
                    except OSError:
                        pass

            os.close(r_in)
            r_in = None
            os.close(w_out)
            w_out = None
            self._w_in = w_in
            w_in = None
            self._r_out = r_out
            r_out = None

            # Wait for page target and attach flattened session.
            deadline = time.monotonic() + 10.0
            page_target: dict[str, Any] | None = None
            while time.monotonic() < deadline:
                res = self.send_cdp("Target.getTargets", use_session=False, timeout=float(os.environ.get("CDP_STARTUP_TIMEOUT", "5")))
                targets = res.get("targetInfos", [])
                for t in targets:
                    if t.get("type") == "page":
                        page_target = t
                        break
                if page_target is not None:
                    break
                time.sleep(0.05)

            if page_target is None:
                raise CDPError("Timed out waiting for Chrome page target")

            attach_res = self.send_cdp(
                "Target.attachToTarget",
                {"targetId": page_target["targetId"], "flatten": True},
                use_session=False,
                timeout=5.0,
            )
            self._session_id = attach_res["sessionId"]

            self.send_cdp("Page.enable")
            self.send_cdp("Runtime.enable")
            self.send_cdp("Log.enable")
            self.send_cdp(
                "Emulation.setDeviceMetricsOverride",
                {
                    "width": self.width,
                    "height": self.height,
                    "deviceScaleFactor": self.device_scale_factor,
                    "mobile": False,
                },
            )
        except Exception:
            for fd in (r_in, w_in, r_out, w_out):
                if fd is not None:
                    try:
                        os.close(fd)
                    except OSError:
                        pass
            self.close()
            raise

    def _stderr_tail(self, max_lines: int = 30) -> str:
        if not self._stderr_path or not os.path.exists(self._stderr_path):
            return ""
        try:
            with open(self._stderr_path, "r", encoding="utf-8", errors="replace") as fh:
                lines = fh.readlines()
            return "".join(lines[-max_lines:]).strip()
        except OSError:
            return ""

    def _send_raw(self, payload: dict[str, Any]) -> None:
        if self._w_in is None:
            raise CDPError("CDP write pipe is closed")
        raw = json.dumps(payload).encode("utf-8") + b"\0"
        sent = 0
        while sent < len(raw):
            try:
                n = os.write(self._w_in, raw[sent:])
            except InterruptedError:
                continue
            except OSError as exc:
                raise CDPError(f"CDP write failed: {exc}\n{self._stderr_tail()}") from exc
            if n <= 0:
                raise CDPError("CDP write returned 0 bytes")
            sent += n

    def _handle_message(self, msg: dict[str, Any]) -> None:
        if "id" in msg:
            self._responses[int(msg["id"])] = msg
            return

        method = msg.get("method")
        params = msg.get("params") or {}
        self._events.append(msg)
        if len(self._events) > 512:
            self._events = self._events[-256:]

        if method == "Page.loadEventFired":
            self._load_event_count += 1
        elif method == "Runtime.exceptionThrown":
            details = params.get("exceptionDetails") or {}
            exc_obj = details.get("exception") or {}
            desc = exc_obj.get("description") or details.get("text") or "Uncaught exception"
            self._errors.append(
                {
                    "channel": "Runtime.exceptionThrown",
                    "message": desc,
                    "url": details.get("url", ""),
                    "line": details.get("lineNumber"),
                    "column": details.get("columnNumber"),
                }
            )
        elif method == "Runtime.consoleAPICalled" and params.get("type") == "error":
            parts = []
            for arg in params.get("args") or []:
                if "value" in arg:
                    parts.append(str(arg["value"]))
                elif "description" in arg:
                    parts.append(str(arg["description"]))
                else:
                    parts.append(str(arg.get("type", "unknown")))
            self._errors.append(
                {
                    "channel": "Runtime.consoleAPICalled",
                    "message": " ".join(parts) if parts else "console.error",
                }
            )
        elif method == "Log.entryAdded":
            entry = params.get("entry") or {}
            if entry.get("level") == "error":
                self._errors.append(
                    {
                        "channel": "Log.entryAdded",
                        "source": entry.get("source", ""),
                        "message": entry.get("text", "Log error"),
                        "url": entry.get("url", ""),
                    }
                )

    def _read_available(self, timeout: float) -> bool:
        if self._r_out is None:
            raise CDPError("CDP read pipe is closed")
        while True:
            try:
                readable, _, _ = select.select([self._r_out], [], [], max(0.0, timeout))
                break
            except InterruptedError:
                continue
        if not readable:
            return False

        while True:
            try:
                chunk = os.read(self._r_out, 65536)
                break
            except InterruptedError:
                continue
            except OSError as exc:
                if exc.errno in (errno.EAGAIN, errno.EWOULDBLOCK):
                    return False
                raise CDPError(f"CDP read failed: {exc}") from exc

        if chunk == b"":
            rc = self._proc.poll() if self._proc else None
            raise CDPError(f"Chrome closed CDP pipe (rc={rc}). Stderr:\n{self._stderr_tail()}")

        self._rx_buf.extend(chunk)
        while True:
            idx = self._rx_buf.find(b"\0")
            if idx == -1:
                break
            raw_msg = bytes(self._rx_buf[:idx])
            del self._rx_buf[: idx + 1]
            if not raw_msg:
                continue
            msg = json.loads(raw_msg.decode("utf-8"))
            self._handle_message(msg)
        return True

    def _pump_events(self, duration_sec: float = 0.02) -> None:
        deadline = time.monotonic() + max(0.0, duration_sec)
        # Always drain immediately available bytes first.
        while self._read_available(0.0):
            pass
        while time.monotonic() < deadline:
            remaining = max(0.0, deadline - time.monotonic())
            if not self._read_available(min(0.02, remaining)):
                break

    def send_cdp(
        self,
        method: str,
        params: dict[str, Any] | None = None,
        use_session: bool = True,
        timeout: float = 15.0,
    ) -> dict[str, Any]:
        msg_id = self._next_id
        self._next_id += 1
        payload: dict[str, Any] = {"id": msg_id, "method": method}
        if params is not None:
            payload["params"] = params
        if use_session:
            if not self._session_id:
                raise CDPError(f"Cannot send {method}: no active target session")
            payload["sessionId"] = self._session_id

        self._send_raw(payload)
        deadline = time.monotonic() + timeout
        while msg_id not in self._responses:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise CDPError(f"Timed out waiting for CDP response to {method} (id={msg_id})")
            self._read_available(min(0.1, remaining))

        resp = self._responses.pop(msg_id)
        if "error" in resp:
            raise CDPError(f"CDP error for {method}: {resp['error']}")
        return resp.get("result") or {}

    def _wait_for_load(self, prev_load_count: int, timeout: float = 15.0) -> None:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            self._pump_events(0.03)
            if self._load_event_count > prev_load_count:
                state = self.eval_js("document.readyState", timeout=5.0)
                if state in ("interactive", "complete"):
                    if state == "complete":
                        return
            # Fallback check in case loadEventFired happened right before or cached
            state = self.eval_js("document.readyState", timeout=5.0)
            if state == "complete" and self._load_event_count > prev_load_count:
                return
            time.sleep(0.02)
        state = self.eval_js("document.readyState", timeout=5.0)
        if state != "complete":
            raise CDPError(f"Timed out waiting for page load (readyState={state!r})")

    def navigate(self, url: str, timeout: float = 15.0) -> None:
        prev_count = self._load_event_count
        res = self.send_cdp("Page.navigate", {"url": url}, timeout=timeout)
        if res.get("errorText"):
            raise CDPError(f"Page.navigate failed for {url}: {res['errorText']}")
        self._wait_for_load(prev_count, timeout=timeout)
        self._pump_events(0.05)

    def reload(self, timeout: float = 15.0) -> None:
        prev_count = self._load_event_count
        self.send_cdp("Page.reload", {"ignoreCache": False}, timeout=timeout)
        self._wait_for_load(prev_count, timeout=timeout)
        self._pump_events(0.05)

    def eval_js(
        self, expr: str, await_promise: bool = False, timeout: float = 15.0
    ) -> Any:
        res = self.send_cdp(
            "Runtime.evaluate",
            {
                "expression": expr,
                "returnByValue": True,
                "awaitPromise": bool(await_promise),
            },
            timeout=timeout,
        )
        if "exceptionDetails" in res:
            details = res["exceptionDetails"]
            exc_obj = details.get("exception") or {}
            desc = exc_obj.get("description") or details.get("text") or "JS evaluation error"
            self._errors.append(
                {
                    "channel": "Runtime.evaluate",
                    "message": desc,
                    "line": details.get("lineNumber"),
                    "column": details.get("columnNumber"),
                }
            )
            raise CDPError(f"JS exception in Runtime.evaluate: {desc}")
        return res.get("result", {}).get("value")

    def is_visible(self, selector: str) -> bool:
        expr = f"""(() => {{
            {_IS_VISIBLE_FN}
            return __findTarget({json.dumps(selector)}, true) !== null;
        }})()"""
        return bool(self.eval_js(expr))

    def wait_for_selector(
        self, selector: str, visible: bool = True, timeout: float = 10.0
    ) -> bool:
        deadline = time.monotonic() + timeout
        expr = f"""(() => {{
            {_IS_VISIBLE_FN}
            return __findTarget({json.dumps(selector)}, {json.dumps(bool(visible))}) !== null;
        }})()"""
        while time.monotonic() < deadline:
            if self.eval_js(expr):
                return True
            self._pump_events(0.02)
            time.sleep(0.03)
        raise CDPError(f"Timed out waiting for selector {selector!r} (visible={visible})")

    def get_text(self, selector: str) -> str:
        expr = f"""(() => {{
            {_IS_VISIBLE_FN}
            const el = __findTarget({json.dumps(selector)}, true) || __findTarget({json.dumps(selector)}, false);
            if (!el) return null;
            return (el.innerText !== undefined && el.innerText !== '') ? el.innerText : (el.textContent || '');
        }})()"""
        val = self.eval_js(expr)
        if val is None:
            raise CDPError(f"Selector not found for get_text: {selector!r}")
        return str(val)

    def get_attribute(self, selector: str, attr: str) -> str | None:
        expr = f"""(() => {{
            {_IS_VISIBLE_FN}
            const el = __findTarget({json.dumps(selector)}, true);
            if (!el) return null;
            return el.getAttribute({json.dumps(attr)});
        }})()"""
        val = self.eval_js(expr)
        return None if val is None else str(val)

    def get_value(self, selector: str) -> str:
        expr = f"""(() => {{
            {_IS_VISIBLE_FN}
            const el = __findTarget({json.dumps(selector)}, true);
            if (!el) return '';
            return el.value != null ? String(el.value) : '';
        }})()"""
        val = self.eval_js(expr)
        return "" if val is None else str(val)

    def get_tag_name(self, selector: str) -> str | None:
        expr = f"""(() => {{
            {_IS_VISIBLE_FN}
            const el = __findTarget({json.dumps(selector)}, true);
            return el ? el.tagName : null;
        }})()"""
        val = self.eval_js(expr)
        return None if val is None else str(val)

    def is_disabled(self, selector: str) -> bool:
        expr = f"""(() => {{
            {_IS_VISIBLE_FN}
            const el = __findTarget({json.dumps(selector)}, true);
            if (!el) return false;
            return !!el.disabled || el.getAttribute('aria-disabled') === 'true';
        }})()"""
        return bool(self.eval_js(expr))

    def get_visible_texts(self, selector: str) -> list[str]:
        expr = f"""(() => {{
            {_IS_VISIBLE_FN}
            const all = document.querySelectorAll({json.dumps(selector)});
            const out = [];
            for (const el of all) {{
                if (!__isElVisible(el)) continue;
                if (el.children && el.children.length > 1) {{
                    const parts = Array.from(el.children)
                        .filter(c => __isElVisible(c))
                        .map(c => (c.innerText !== undefined && c.innerText !== '' ? c.innerText : (c.textContent || '')).trim())
                        .filter(Boolean);
                    if (parts.length > 1) {{
                        out.push(parts.join(' '));
                        continue;
                    }}
                }}
                const txt = (el.innerText !== undefined && el.innerText !== '' ? el.innerText : (el.textContent || '')).trim();
                if (txt) out.push(txt);
            }}
            return out;
        }})()"""
        res = self.eval_js(expr)
        return [str(x) for x in (res or [])]

    def _get_element_center(self, selector: str, timeout: float = 10.0) -> tuple[float, float]:
        self.wait_for_selector(selector, visible=True, timeout=timeout)
        expr = f"""(() => {{
            {_IS_VISIBLE_FN}
            const el = __findTarget({json.dumps(selector)}, true);
            if (!el) return {{ ok: false, reason: 'not_visible' }};
            el.scrollIntoView({{ block: 'center', inline: 'center' }});
            const r = el.getBoundingClientRect();
            if (r.width <= 0 || r.height <= 0) return {{ ok: false, reason: 'zero_rect' }};
            if (el.disabled) return {{ ok: false, reason: 'disabled' }};
            return {{ ok: true, x: r.left + r.width / 2, y: r.top + r.height / 2 }};
        }})()"""
        info = self.eval_js(expr)
        if not info or not info.get("ok"):
            raise CDPError(f"Element {selector!r} not clickable: {info}")
        return float(info["x"]), float(info["y"])

    def click_selector(self, selector: str, timeout: float = 10.0) -> None:
        x, y = self._get_element_center(selector, timeout=timeout)
        self.send_cdp("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": x, "y": y})
        self.send_cdp(
            "Input.dispatchMouseEvent",
            {"type": "mousePressed", "x": x, "y": y, "button": "left", "clickCount": 1},
        )
        self.send_cdp(
            "Input.dispatchMouseEvent",
            {"type": "mouseReleased", "x": x, "y": y, "button": "left", "clickCount": 1},
        )
        self._pump_events(0.03)

    def hold_selector(
        self, selector: str, duration_sec: float = 2.0, timeout: float = 10.0
    ) -> None:
        x, y = self._get_element_center(selector, timeout=timeout)
        self.send_cdp("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": x, "y": y})
        self.send_cdp(
            "Input.dispatchMouseEvent",
            {"type": "mousePressed", "x": x, "y": y, "button": "left", "clickCount": 1},
        )
        deadline = time.monotonic() + max(0.05, float(duration_sec))
        while time.monotonic() < deadline:
            self._pump_events(0.05)
        self.send_cdp(
            "Input.dispatchMouseEvent",
            {"type": "mouseReleased", "x": x, "y": y, "button": "left", "clickCount": 1},
        )
        self._pump_events(0.03)

    def fill_selector(self, selector: str, value: str, timeout: float = 10.0) -> None:
        self.wait_for_selector(selector, visible=True, timeout=timeout)
        expr = f"""(() => {{
            {_IS_VISIBLE_FN}
            const el = __findTarget({json.dumps(selector)}, true);
            if (!el) return {{ ok: false, reason: 'not_visible' }};
            el.scrollIntoView({{ block: 'center', inline: 'center' }});
            el.focus();
            const proto = el.tagName === 'TEXTAREA'
              ? window.HTMLTextAreaElement.prototype
              : window.HTMLInputElement.prototype;
            const desc = Object.getOwnPropertyDescriptor(proto, 'value');
            if (desc && desc.set) {{
              desc.set.call(el, {json.dumps(str(value))});
            }} else {{
              el.value = {json.dumps(str(value))};
            }}
            el.dispatchEvent(new Event('input', {{ bubbles: true }}));
            el.dispatchEvent(new Event('change', {{ bubbles: true }}));
            return {{ ok: true, value: el.value }};
        }})()"""
        res = self.eval_js(expr)
        if not res or not res.get("ok"):
            raise CDPError(f"Failed to fill selector {selector!r}: {res}")
        self._pump_events(0.02)

    def select_option(self, selector: str, value: str, timeout: float = 10.0) -> None:
        self.wait_for_selector(selector, visible=True, timeout=timeout)
        expr = f"""(() => {{
            {_IS_VISIBLE_FN}
            const el = __findTarget({json.dumps(selector)}, true);
            if (!el) return {{ ok: false, reason: 'not_visible' }};
            const target = {json.dumps(str(value))};
            const opts = Array.from(el.options || []);
            const match = opts.find(o => o.value === target);
            if (!match) {{
              return {{ ok: false, reason: 'option_not_found', options: opts.map(o => o.value) }};
            }}
            el.scrollIntoView({{ block: 'center', inline: 'center' }});
            el.focus();
            el.value = target;
            el.dispatchEvent(new Event('input', {{ bubbles: true }}));
            el.dispatchEvent(new Event('change', {{ bubbles: true }}));
            return {{ ok: true, value: el.value }};
        }})()"""
        res = self.eval_js(expr)
        if not res or not res.get("ok"):
            raise CDPError(f"Failed to select option {value!r} on {selector!r}: {res}")
        self._pump_events(0.02)

    def press_key(self, key: str, hold_ms: int = 40) -> None:
        if key in _KEY_MAP:
            spec = dict(_KEY_MAP[key])
        elif len(key) == 1 and "0" <= key <= "9":
            spec = {"key": key, "code": f"Digit{key}", "vk": ord(key), "text": key}
        elif len(key) == 1 and key.isalpha():
            spec = {
                "key": key,
                "code": f"Key{key.upper()}",
                "vk": ord(key.upper()),
                "text": key,
            }
        else:
            raise ValueError(f"Unsupported key for press_key: {key!r}")

        base: dict[str, Any] = {
            "key": spec["key"],
            "code": spec["code"],
            "windowsVirtualKeyCode": spec["vk"],
            "nativeVirtualKeyCode": spec["vk"],
        }
        if "text" in spec:
            base["text"] = spec["text"]
            base["unmodifiedText"] = spec["text"]

        self.send_cdp("Input.dispatchKeyEvent", {"type": "keyDown", **base})
        if hold_ms > 0:
            self._pump_events(hold_ms / 1000.0)
        self.send_cdp("Input.dispatchKeyEvent", {"type": "keyUp", **base})
        self._pump_events(0.02)

    def inspect_canvas(self, selector: str) -> dict[str, Any]:
        expr = f"""(() => {{
            {_IS_VISIBLE_FN}
            const c = __findTarget({json.dumps(selector)}, true) || __findTarget({json.dumps(selector)}, false);
            if (!c) return {{ ok: false, reason: 'missing' }};
            if (!__isElVisible(c)) {{
              const r0 = c.getBoundingClientRect();
              return {{ ok: false, reason: 'not_visible', rectW: r0.width, rectH: r0.height }};
            }}
            const r = c.getBoundingClientRect();
            if (c.width <= 0 || c.height <= 0) {{
              return {{ ok: false, reason: 'zero_backing_store', width: c.width, height: c.height }};
            }}
            const ctx = c.getContext('2d');
            if (!ctx) return {{ ok: false, reason: 'no_2d_ctx' }};
            const data = ctx.getImageData(0, 0, c.width, c.height).data;
            const stepX = Math.max(1, Math.floor(c.width / 64));
            const stepY = Math.max(1, Math.floor(c.height / 36));
            let nonZeroAlpha = 0, sumL = 0, sumL2 = 0, n = 0, hash = 2166136261;
            const buckets = new Set();
            for (let y = 0; y < c.height; y += stepY) {{
              for (let x = 0; x < c.width; x += stepX) {{
                const i = (y * c.width + x) * 4;
                const r8 = data[i], g8 = data[i+1], b8 = data[i+2], a8 = data[i+3];
                if (a8 > 0) {{
                  nonZeroAlpha++;
                  buckets.add(((r8 >> 4) << 8) | ((g8 >> 4) << 4) | (b8 >> 4));
                }}
                const lum = 0.299 * r8 + 0.587 * g8 + 0.114 * b8;
                sumL += lum;
                sumL2 += lum * lum;
                n++;
                hash = ((hash ^ ((r8 << 16) | (g8 << 8) | b8)) * 16777619) >>> 0;
              }}
            }}
            const mean = n ? sumL / n : 0;
            const variance = n ? Math.max(0, sumL2 / n - mean * mean) : 0;
            return {{
              ok: nonZeroAlpha >= 50 && buckets.size >= 4 && variance > 1.0,
              width: c.width,
              height: c.height,
              rectW: r.width,
              rectH: r.height,
              nonZeroAlpha,
              distinctColors: buckets.size,
              variance,
              hash
            }};
        }})()"""
        res = self.eval_js(expr)
        return dict(res or {"ok": False, "reason": "null_eval"})

    def canvas_is_non_blank(self, selector: str) -> bool:
        return bool(self.inspect_canvas(selector).get("ok"))

    def get_local_storage(self, key: str) -> str | None:
        return self.eval_js(f"window.localStorage.getItem({json.dumps(key)})")

    def set_local_storage(self, key: str, value: str) -> None:
        self.eval_js(
            f"window.localStorage.setItem({json.dumps(key)}, {json.dumps(str(value))})"
        )

    def clear_local_storage(self) -> None:
        self.eval_js("window.localStorage.clear()")

    def get_console_errors(self, drain: bool = False) -> list[dict[str, Any]]:
        if not self._closed:
            self._pump_events(0.02)
        errs = list(self._errors)
        if drain:
            self._errors.clear()
        return errs

    def clear_console_errors(self) -> None:
        if not self._closed:
            self._pump_events(0.02)
        self._errors.clear()

    def capture_screenshot(self, path: str | os.PathLike[str]) -> str:
        res = self.send_cdp("Page.captureScreenshot", {"format": "png"}, timeout=15.0)
        b64 = res.get("data")
        if not b64:
            raise CDPError("Page.captureScreenshot returned empty data")
        out_path = Path(path)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_bytes(base64.b64decode(b64))
        return str(out_path)

    def close(self) -> None:
        if self._closed:
            return
        self._closed = True

        if self._proc is not None and self._proc.poll() is None and self._w_in is not None:
            try:
                self.send_cdp("Browser.close", use_session=False, timeout=1.5)
            except Exception:
                pass

        for attr in ("_w_in", "_r_out"):
            fd = getattr(self, attr)
            if fd is not None:
                try:
                    os.close(fd)
                except OSError:
                    pass
                setattr(self, attr, None)

        if self._proc is not None:
            try:
                self._proc.wait(timeout=3.0)
            except subprocess.TimeoutExpired:
                self._proc.terminate()
                try:
                    self._proc.wait(timeout=2.0)
                except subprocess.TimeoutExpired:
                    self._proc.kill()
                    self._proc.wait(timeout=2.0)
            self._proc = None

        if self._temp_dir:
            shutil.rmtree(self._temp_dir, ignore_errors=True)
            self._temp_dir = None
