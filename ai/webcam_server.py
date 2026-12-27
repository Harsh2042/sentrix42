"""Laptop webcam MJPEG server (Phase 18).

Streams the laptop webcam as multipart/x-mixed-replace MJPEG, matching the exact
HTTP contract of pretend-camera (/stream, /snapshot, /status, /health).
Switching to a real ESP32-CAM or IP camera later requires only changing CAMERA_URL.

Security:
- Strictly binds to 127.0.0.1 only (refuses any non-loopback WEBCAM_HOST such as 0.0.0.0 or a LAN IP).
- Refuses direct browser HTTP calls (Origin / Sec-Fetch-Site / OPTIONS -> 403).
- No recording, no face recognition, no CORS headers.
"""

from __future__ import annotations

import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

BOUNDARY = "sentrix-frame"
STARTED_AT = time.time()


def is_browser_http_request(headers) -> bool:
    """Reject direct browser calls so video only flows through the authenticated Node server."""
    if not headers:
        return False
    origin = headers.get("Origin") or headers.get("origin")
    sec_fetch_site = headers.get("Sec-Fetch-Site") or headers.get("sec-fetch-site")
    return bool(origin or sec_fetch_site)


class WebcamState:
    def __init__(
        self,
        index: int = 0,
        name: str = "Laptop Webcam",
        width: int = 640,
        height: int = 480,
        target_fps: int = 10,
    ) -> None:
        self.index = index
        self.name = name
        self.width = width
        self.height = height
        self.target_fps = max(1, min(30, target_fps))
        self.lock = threading.Lock()
        self.condition = threading.Condition(self.lock)
        self.running = False
        self.online = False
        self.last_jpeg: bytes | None = None
        self.last_frame_at_ms: int | None = None
        self.frame_seq = 0
        self.error: str | None = "Starting webcam..."
        self.actual_width: int | None = None
        self.actual_height: int | None = None
        self.frame_times: list[float] = []
        self.clients = 0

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
        with self.lock:
            return {
                "simulated": False,
                "name": self.name,
                "protocol": "mjpeg",
                "online": self.online,
                "frozen": False,
                "width": self.actual_width,
                "height": self.actual_height,
                "targetFps": self.target_fps,
                "fps": self._measure_fps_locked(),
                "framesSent": self.frame_seq,
                "clients": self.clients,
                "lastFrameAt": self.last_frame_at_ms,
                "uptimeMs": int((time.time() - STARTED_AT) * 1000),
                "error": self.error,
            }

    def capture_loop(self) -> None:
        import cv2

        interval = 1.0 / self.target_fps
        cap = None
        while self.running:
            if cap is None or not cap.isOpened():
                cap = cv2.VideoCapture(self.index)
                if not cap.isOpened():
                    with self.lock:
                        self.online = False
                        self.error = f"Webcam index {self.index} unavailable or in use."
                        self.condition.notify_all()
                    time.sleep(2.0)
                    continue
                cap.set(cv2.CAP_PROP_FRAME_WIDTH, self.width)
                cap.set(cv2.CAP_PROP_FRAME_HEIGHT, self.height)

            t0 = time.time()
            ok, frame = cap.read()
            if not ok or frame is None:
                with self.lock:
                    self.online = False
                    self.error = "Webcam frame read failed."
                    self.condition.notify_all()
                cap.release()
                cap = None
                time.sleep(1.0)
                continue

            enc_ok, buf = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), 80])
            if not enc_ok:
                time.sleep(0.1)
                continue
            jpeg = buf.tobytes()
            now_ms = int(time.time() * 1000)
            h, w = frame.shape[:2]
            with self.lock:
                self.online = True
                self.error = None
                self.last_jpeg = jpeg
                self.last_frame_at_ms = now_ms
                self.frame_seq += 1
                self.actual_width = int(w)
                self.actual_height = int(h)
                self.frame_times.append(time.time())
                self.condition.notify_all()

            elapsed = time.time() - t0
            if elapsed < interval:
                time.sleep(interval - elapsed)

        if cap is not None:
            cap.release()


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
                        with state.lock:
                            if state.frame_seq == last_sent:
                                state.condition.wait(timeout=2.0)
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


def validate_loopback_host(host: str) -> str:
    """Allow binding only to 127.0.0.1 so other devices on the network cannot watch the webcam."""
    cleaned = (host or "").strip()
    if cleaned != "127.0.0.1":
        raise ValueError(
            f"Refusing WEBCAM_HOST={cleaned!r}: webcam_server.py must listen only on 127.0.0.1."
        )
    return "127.0.0.1"


def main() -> int:
    import sys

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

    state = WebcamState(index=index, name=name, width=width, height=height, target_fps=fps)
    state.running = True
    cam_thread = threading.Thread(target=state.capture_loop, daemon=True)
    cam_thread.start()

    server = ThreadingHTTPServer((host, port), make_handler(state))
    print(f"[webcam_server] Serving {name} (index={index}) at http://{host}:{port} (/stream | /snapshot | /status)")
    print("[webcam_server] Direct browser requests are refused (403). Point server CAMERA_URL here.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        state.running = False
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
