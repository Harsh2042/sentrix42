"""Laptop webcam MJPEG server (Phase 18).

Streams the laptop webcam as multipart/x-mixed-replace MJPEG, matching the exact
HTTP contract of pretend-camera (/stream, /snapshot, /status, /health).
Switching to a real ESP32-CAM or IP camera later requires only changing CAMERA_URL.

Security & reliability:
- Strictly binds to 127.0.0.1 only (refuses any non-loopback WEBCAM_HOST).
- Single-instance OS file lock: a second copy exits immediately with a clear message.
- Refuses direct browser HTTP calls (Origin / Sec-Fetch-Site / OPTIONS -> 403).
- On Windows, tries MSMF first and falls back to cv2.CAP_DSHOW if MSMF fails to grab real frames.
- If no frame arrives for 2 s, marks camera offline, prints ONE short warning per outage, and reopens it.
- No recording, no face recognition, no CORS headers.
"""

from __future__ import annotations

import json
import os
import sys
import tempfile

import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

BOUNDARY = "sentrix-frame"
STALE_OFFLINE_S = 2.0
STARTED_AT = time.time()


def validate_loopback_host(host: str) -> str:
    """Allow binding only to 127.0.0.1 so other devices on the network cannot watch the webcam."""
    cleaned = (host or "").strip()
    if cleaned != "127.0.0.1":
        raise ValueError(
            f"Refusing WEBCAM_HOST={cleaned!r}: webcam_server.py must listen only on 127.0.0.1."
        )
    return "127.0.0.1"


def is_browser_http_request(headers) -> bool:
    """Reject direct browser calls so video only flows through the authenticated Node server."""
    if not headers:
        return False
    origin = headers.get("Origin") or headers.get("origin")
    sec_fetch_site = headers.get("Sec-Fetch-Site") or headers.get("sec-fetch-site")
    return bool(origin or sec_fetch_site)


class SingleInstanceLock:
    """Cross-platform non-blocking OS lock released automatically when the process exits."""

    def __init__(self, lock_path: Path) -> None:
        self.lock_path = lock_path
        self._fh = None

    def acquire(self) -> bool:
        self.lock_path.parent.mkdir(parents=True, exist_ok=True)
        fh = open(self.lock_path, "a+b")
        try:
            fh.seek(0)
            if os.name == "nt":
                import msvcrt

                # Ensure file has at least 1 byte for byte-range lock on Windows.
                fh.seek(0, os.SEEK_END)
                if fh.tell() == 0:
                    fh.write(b"0")
                    fh.flush()
                fh.seek(0)
                msvcrt.locking(fh.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl

                fcntl.flock(fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            fh.seek(0)
            fh.truncate()
            fh.write(f"{os.getpid()}\n".encode("ascii"))
            fh.flush()
            self._fh = fh
            return True
        except OSError:
            fh.close()
            return False

    def release(self) -> None:
        if self._fh is None:
            return
        try:
            if os.name == "nt":
                import msvcrt

                self._fh.seek(0)
                msvcrt.locking(self._fh.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                import fcntl

                fcntl.flock(self._fh.fileno(), fcntl.LOCK_UN)
        except OSError:
            pass
        try:
            self._fh.close()
        except OSError:
            pass
        self._fh = None


def open_camera_with_fallback(
    cv2_mod,
    index: int,
    width: int,
    height: int,
    platform_name: str | None = None,
):
    """Open webcam and verify it yields one real frame.

    On Windows, tries MSMF first and falls back to cv2.CAP_DSHOW if MSMF fails
    to open or cannot grab a real frame.
    Returns (cap, backend_name, first_frame) or (None, None, None).
    """
    plat = platform_name or sys.platform
    if plat == "win32":
        candidates = [
            ("MSMF", getattr(cv2_mod, "CAP_MSMF", None)),
            ("DSHOW", getattr(cv2_mod, "CAP_DSHOW", None)),
        ]
    else:
        candidates = [("DEFAULT", None)]

    for backend_name, backend_flag in candidates:
        cap = None
        try:
            cap = (
                cv2_mod.VideoCapture(index, backend_flag)
                if backend_flag is not None
                else cv2_mod.VideoCapture(index)
            )
            if not cap.isOpened():
                cap.release()
                continue
            cap.set(cv2_mod.CAP_PROP_FRAME_WIDTH, width)
            cap.set(cv2_mod.CAP_PROP_FRAME_HEIGHT, height)
            ok, frame = cap.read()
            if ok and frame is not None and getattr(frame, "size", 0) > 0:
                return cap, backend_name, frame
            cap.release()
        except Exception:
            if cap is not None:
                try:
                    cap.release()
                except Exception:
                    pass
    return None, None, None


class WebcamState:
    def __init__(
        self,
        index: int = 0,
        name: str = "Laptop Webcam",
        width: int = 640,
        height: int = 480,
        target_fps: int = 10,
        stale_offline_s: float = STALE_OFFLINE_S,
        warn_fn=None,
    ) -> None:
        self.index = index
        self.name = name
        self.width = width
        self.height = height
        self.target_fps = max(1, min(30, target_fps))
        self.stale_offline_s = stale_offline_s
        self._warn_fn = warn_fn or (lambda msg: print(msg, file=sys.stderr, flush=True))

        self.lock = threading.Lock()
        self.condition = threading.Condition(self.lock)
        self.running = False
        self.online = False
        self.backend: str | None = None
        self.last_jpeg: bytes | None = None
        self.last_frame_at_ms: int | None = None
        self.last_frame_mono: float | None = None
        self.frame_seq = 0
        self.error: str | None = "Starting webcam..."
        self.error_count = 0
        self.reopen_count = 0
        self.actual_width: int | None = None
        self.actual_height: int | None = None
        self.frame_times: list[float] = []
        self.clients = 0
        self._warning_active = False

    def _emit_outage_warning_locked(self, reason: str) -> None:
        """Emit exactly ONE short warning per outage transition (never thousands)."""
        self.online = False
        self.error = reason
        if not self._warning_active:
            self._warning_active = True
            self.error_count += 1
            self._warn_fn(f"[webcam_server] WARNING: {reason} Reopening camera...")

    def _mark_recovered_locked(self, backend: str) -> None:
        was_warned = self._warning_active
        self._warning_active = False
        self.online = True
        self.backend = backend
        self.error = None
        if was_warned:
            self._warn_fn(f"[webcam_server] Camera recovered ({backend}).")

    def mark_stale_if_expired(self, now_mono: float | None = None) -> bool:
        """If no frame arrived within stale_offline_s (2 s), mark offline and warn once."""
        now_m = time.monotonic() if now_mono is None else now_mono
        with self.lock:
            if (
                self.last_frame_mono is not None
                and (now_m - self.last_frame_mono) >= self.stale_offline_s
            ):
                if self.online or not self._warning_active:
                    self._emit_outage_warning_locked(
                        f"No camera frame received for {self.stale_offline_s:.0f} s."
                    )
                    self.condition.notify_all()
                return True
            return False

    def _measure_fps_locked(self) -> float | None:
        cutoff = time.time() - 3.0
        while self.frame_times and self.frame_times[0] < cutoff:
            self.frame_times.pop(0)
        if not self.online:
            return None
        if len(self.frame_times) < 2:
            return 0.0
        span = max(0.001, self.frame_times[-1] - self.frame_times[0])
        return round((len(self.frame_times) - 1) / span, 1)

    def get_status(self) -> dict:
        self.mark_stale_if_expired()
        with self.lock:
            return {
                "simulated": False,
                "name": self.name,
                "protocol": "mjpeg",
                "backend": self.backend,
                "online": self.online,
                "frozen": False,
                "width": self.actual_width,
                "height": self.actual_height,
                "targetFps": self.target_fps,
                "fps": self._measure_fps_locked(),
                "framesSent": self.frame_seq,
                "clients": self.clients,
                "errorCount": self.error_count,
                "reopenCount": self.reopen_count,
                "lastFrameAt": self.last_frame_at_ms,
                "uptimeMs": int((time.time() - STARTED_AT) * 1000),
                "error": self.error,
            }

    def _store_frame(self, cv2_mod, frame, backend_name: str) -> bool:
        enc_ok, buf = cv2_mod.imencode(".jpg", frame, [int(cv2_mod.IMWRITE_JPEG_QUALITY), 80])
        if not enc_ok:
            return False
        jpeg = buf.tobytes()
        now_ms = int(time.time() * 1000)
        now_m = time.monotonic()
        h, w = frame.shape[:2]
        with self.lock:
            self._mark_recovered_locked(backend_name)
            self.last_jpeg = jpeg
            self.last_frame_at_ms = now_ms
            self.last_frame_mono = now_m
            self.frame_seq += 1
            self.actual_width = int(w)
            self.actual_height = int(h)
            self.frame_times.append(time.time())
            self.condition.notify_all()
        return True

    def capture_loop(self) -> None:
        os.environ.setdefault("OPENCV_LOG_LEVEL", "ERROR")
        import cv2

        try:
            cv2.utils.logging.setLogLevel(cv2.utils.logging.LOG_LEVEL_ERROR)
        except Exception:
            pass

        interval = 1.0 / self.target_fps
        cap = None
        active_backend = None
        last_good_mono = time.monotonic()

        while self.running:
            if cap is None or not cap.isOpened():
                with self.lock:
                    if self.frame_seq > 0 or self.reopen_count > 0:
                        self.reopen_count += 1
                cap, active_backend, first_frame = open_camera_with_fallback(
                    cv2, self.index, self.width, self.height
                )
                if cap is None or first_frame is None:
                    with self.lock:
                        self._emit_outage_warning_locked(
                            f"Webcam index {self.index} failed to deliver frames (MSMF/DSHOW)."
                        )
                        self.condition.notify_all()
                    time.sleep(1.5)
                    continue
                if self._store_frame(cv2, first_frame, active_backend or "UNKNOWN"):
                    last_good_mono = time.monotonic()
                    print(
                        f"[webcam_server] Camera ready on backend={active_backend} "
                        f"({first_frame.shape[1]}x{first_frame.shape[0]}).",
                        flush=True,
                    )

            t0 = time.time()
            ok, frame = cap.read()
            now_m = time.monotonic()
            if not ok or frame is None or getattr(frame, "size", 0) == 0:
                if (now_m - last_good_mono) >= self.stale_offline_s or not ok:
                    with self.lock:
                        self._emit_outage_warning_locked(
                            f"No valid frame from {active_backend or 'webcam'}."
                        )
                        self.condition.notify_all()
                    try:
                        cap.release()
                    except Exception:
                        pass
                    cap = None
                    active_backend = None
                    time.sleep(1.0)
                else:
                    time.sleep(0.1)
                continue

            if self._store_frame(cv2, frame, active_backend or "UNKNOWN"):
                last_good_mono = now_m
            elif (now_m - last_good_mono) >= self.stale_offline_s:
                with self.lock:
                    self._emit_outage_warning_locked(
                        f"No camera frame received for {self.stale_offline_s:.0f} s."
                    )
                    self.condition.notify_all()
                try:
                    cap.release()
                except Exception:
                    pass
                cap = None
                active_backend = None
                time.sleep(1.0)
                continue

            elapsed = time.time() - t0
            if elapsed < interval:
                time.sleep(interval - elapsed)

        if cap is not None:
            try:
                cap.release()
            except Exception:
                pass


class ExclusiveThreadingHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = False


def make_handler(state: WebcamState):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args) -> None:
            pass

        def _send_json(self, code: int, body: dict) -> None:
            data = json.dumps(body).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_OPTIONS(self) -> None:
            self._send_json(403, {"error": "Direct browser calls to webcam server are forbidden."})

        def do_GET(self) -> None:
            if is_browser_http_request(self.headers):
                self._send_json(403, {"error": "Direct browser calls to webcam server are forbidden. Use server proxy."})
                return

            path = urlparse(self.path).path
            if path in ("/health", "/status"):
                self._send_json(200, state.get_status())
                return

            if path == "/snapshot":
                state.mark_stale_if_expired()
                with state.lock:
                    jpeg = state.last_jpeg
                    online = state.online
                    ts = state.last_frame_at_ms
                    seq = state.frame_seq
                    err = state.error
                if not online or jpeg is None:
                    self._send_json(503, {"error": err or "Webcam offline or no frame available."})
                    return
                self.send_response(200)
                self.send_header("Content-Type", "image/jpeg")
                self.send_header("Content-Length", str(len(jpeg)))
                self.send_header("Cache-Control", "no-store")
                self.send_header("X-Sentrix-Camera-Name", state.name)
                self.send_header("X-Sentrix-Frame-Time", str(ts or 0))
                self.send_header("X-Sentrix-Frame-Seq", str(seq))
                self.send_header("X-Sentrix-Simulated", "false")
                self.end_headers()
                self.wfile.write(jpeg)
                return

            if path == "/stream":
                state.mark_stale_if_expired()
                with state.lock:
                    if not state.online and state.last_jpeg is None:
                        self._send_json(503, {"error": state.error or "Webcam offline."})
                        return
                    state.clients += 1
                    aw = state.actual_width
                    ah = state.actual_height

                try:
                    self.send_response(200)
                    self.send_header("Content-Type", f"multipart/x-mixed-replace; boundary={BOUNDARY}")
                    self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, private")
                    self.send_header("Pragma", "no-cache")
                    self.send_header("Connection", "close")
                    self.send_header("X-Sentrix-Camera-Name", state.name)
                    if aw:
                        self.send_header("X-Sentrix-Camera-Width", str(aw))
                    if ah:
                        self.send_header("X-Sentrix-Camera-Height", str(ah))
                    self.send_header("X-Sentrix-Simulated", "false")
                    self.end_headers()

                    last_sent = -1
                    while state.running:
                        state.mark_stale_if_expired()
                        with state.lock:
                            if state.frame_seq == last_sent:
                                state.condition.wait(timeout=1.0)
                            if not state.online or state.last_jpeg is None:
                                break
                            if state.frame_seq == last_sent:
                                continue
                            jpeg = state.last_jpeg
                            ts = state.last_frame_at_ms or 0
                            last_sent = state.frame_seq

                        header = (
                            f"--{BOUNDARY}\r\n"
                            f"Content-Type: image/jpeg\r\n"
                            f"Content-Length: {len(jpeg)}\r\n"
                            f"X-Sentrix-Frame-Time: {ts}\r\n"
                            f"X-Sentrix-Frame-Seq: {last_sent}\r\n\r\n"
                        ).encode("ascii")
                        self.wfile.write(header)
                        self.wfile.write(jpeg)
                        self.wfile.write(b"\r\n")
                        self.wfile.flush()
                except (BrokenPipeError, ConnectionResetError, OSError):
                    pass
                finally:
                    with state.lock:
                        state.clients = max(0, state.clients - 1)
                return

            self._send_json(404, {"error": "Not found"})

    return Handler


def main() -> int:
    try:
        host = validate_loopback_host(os.environ.get("WEBCAM_HOST", "127.0.0.1"))
    except ValueError as exc:
        print(f"[webcam_server] ERROR: {exc}", file=sys.stderr)
        return 1

    port = int(os.environ.get("WEBCAM_PORT", "4003"))
    index = int(os.environ.get("WEBCAM_INDEX", "0"))
    width = int(os.environ.get("WEBCAM_WIDTH", "640"))
    height = int(os.environ.get("WEBCAM_HEIGHT", "480"))
    fps = int(os.environ.get("WEBCAM_FPS", "10"))
    name = os.environ.get("WEBCAM_NAME", "Laptop Webcam")

    lock_path = Path(tempfile.gettempdir()) / f"sentrix-webcam-server-{index}.lock"
    instance_lock = SingleInstanceLock(lock_path)
    if not instance_lock.acquire():
        print(
            f"[webcam_server] ERROR: Another copy of webcam_server.py is already running "
            f"for camera index {index}. Stop the existing copy first.",
            file=sys.stderr,
        )
        return 1

    try:
        try:
            state = WebcamState(index=index, name=name, width=width, height=height, target_fps=fps)
            server = ExclusiveThreadingHTTPServer((host, port), make_handler(state))
        except OSError as exc:
            print(
                f"[webcam_server] ERROR: Port {host}:{port} is already in use ({exc}). "
                f"Stop the existing webcam_server.py copy first.",
                file=sys.stderr,
            )
            return 1

        state.running = True
        cam_thread = threading.Thread(target=state.capture_loop, daemon=True)
        cam_thread.start()

        print(f"[webcam_server] Serving {name} (index={index}) at http://{host}:{port} (/stream | /snapshot | /status)", flush=True)
        print("[webcam_server] Listening strictly on 127.0.0.1. Direct browser requests are refused (403).", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            state.running = False
            server.server_close()
        return 0
    finally:
        instance_lock.release()


if __name__ == "__main__":
    raise SystemExit(main())
