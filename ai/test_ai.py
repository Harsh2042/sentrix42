"""Unit tests for Phase 18 Python AI modules (no webcam or internet required)."""

from __future__ import annotations

from pathlib import Path
import pytest

from events import DetectionEventTracker, format_detection_message
from webcam_server import (
    SingleInstanceLock,
    WebcamState,
    is_browser_http_request,
    open_camera_with_fallback,
    validate_loopback_host,
)


def test_event_tracker_emits_once_on_appear_and_again_after_absence():
    tracker = DetectionEventTracker(absence_reset_s=5.0)

    # First appearance -> 1 event
    ev1 = tracker.update([{"label": "person", "confidence": 0.72}, {"label": "person", "confidence": 0.85}], now_s=10.0)
    assert len(ev1) == 1
    assert ev1[0]["label"] == "person"
    assert ev1[0]["confidence"] == 0.85

    # Consecutive frames -> NO duplicate event
    ev2 = tracker.update([{"label": "person", "confidence": 0.90}], now_s=11.0)
    ev3 = tracker.update([{"label": "person", "confidence": 0.88}], now_s=14.0)
    assert ev2 == []
    assert ev3 == []

    # Brief disappearance (< 5s) -> still suppressed
    assert tracker.update([], now_s=16.0) == []
    assert tracker.update([{"label": "person", "confidence": 0.80}], now_s=18.0) == []

    # Long absence (>= 5s since last seen at 18.0) -> emits again on re-appearance
    assert tracker.update([], now_s=20.0) == []
    ev4 = tracker.update([{"label": "person", "confidence": 0.77}], now_s=23.5)
    assert len(ev4) == 1
    assert ev4[0]["label"] == "person"


def test_neutral_wording_never_says_intruder_or_threat():
    assert format_detection_message("person", 0.814) == "person detected (81%)"
    assert format_detection_message("cup", None) == "cup detected"
    msg = format_detection_message("intruder threat", 0.9)
    assert "intruder" not in msg.lower()
    assert "threat" not in msg.lower()
    assert "detected" in msg.lower()


def test_webcam_server_refuses_browser_headers():
    assert is_browser_http_request({"Origin": "http://localhost:5173"}) is True
    assert is_browser_http_request({"Sec-Fetch-Site": "cross-site"}) is True
    assert is_browser_http_request({"sec-fetch-site": "same-origin"}) is True
    assert is_browser_http_request({"Host": "127.0.0.1:4003"}) is False
    assert is_browser_http_request({}) is False


def test_webcam_server_allows_only_127_0_0_1():
    assert validate_loopback_host("127.0.0.1") == "127.0.0.1"
    for bad in ("0.0.0.0", "192.168.1.10", "localhost", "::", ""):
        with pytest.raises(ValueError, match="127.0.0.1"):
            validate_loopback_host(bad)


def test_single_instance_lock_blocks_second_copy(tmp_path: Path):
    lock_file = tmp_path / "webcam.lock"
    first = SingleInstanceLock(lock_file)
    second = SingleInstanceLock(lock_file)
    assert first.acquire() is True
    assert second.acquire() is False
    first.release()
    assert second.acquire() is True
    second.release()


def test_windows_camera_falls_back_from_msmf_to_dshow():
    class FakeFrame:
        size = 100
        shape = (4, 4, 3)

    calls = []

    class FakeCap:
        def __init__(self, flag):
            self.flag = flag
            self.released = False

        def isOpened(self):
            return True

        def set(self, _prop, _val):
            pass

        def read(self):
            calls.append(self.flag)
            # MSMF (flag=1) fails to grab a real frame; DSHOW (flag=2) succeeds.
            if self.flag == 1:
                return (False, None)
            return (True, FakeFrame())

        def release(self):
            self.released = True

    class FakeCv2:
        CAP_MSMF = 1
        CAP_DSHOW = 2
        CAP_PROP_FRAME_WIDTH = 3
        CAP_PROP_FRAME_HEIGHT = 4

        @staticmethod
        def VideoCapture(_index, flag=None):
            return FakeCap(flag)

    cap, backend, frame = open_camera_with_fallback(FakeCv2, 0, 640, 480, platform_name="win32")
    assert cap is not None
    assert backend == "DSHOW"
    assert frame is not None
    assert calls == [1, 2]


def test_webcam_marks_offline_after_2s_and_warns_only_once():
    warnings = []
    st = WebcamState(stale_offline_s=2.0, warn_fn=warnings.append)
    st.online = True
    st.last_frame_mono = 10.0

    # Under 2 s: stays online, no warnings.
    assert st.mark_stale_if_expired(now_mono=11.5) is False
    assert st.online is True
    assert warnings == []

    # Past 2 s: flips offline and emits exactly ONE short warning even across repeated checks.
    assert st.mark_stale_if_expired(now_mono=12.1) is True
    assert st.mark_stale_if_expired(now_mono=13.5) is True
    assert st.mark_stale_if_expired(now_mono=18.0) is True
    assert st.online is False
    assert st.error_count == 1
    assert len(warnings) == 1


def test_detector_refuses_missing_local_model_offline(tmp_path: Path):
    from detector import load_offline_model

    missing = tmp_path / "does-not-exist.pt"
    with pytest.raises(FileNotFoundError, match="download_model.py"):
        load_offline_model(missing)
