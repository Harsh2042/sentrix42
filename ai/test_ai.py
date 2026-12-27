"""Unit tests for Phase 18 Python AI modules (no webcam or internet required)."""

from __future__ import annotations

from pathlib import Path
import pytest

from events import DetectionEventTracker, format_detection_message
from webcam_server import is_browser_http_request, validate_loopback_host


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


def test_detector_refuses_missing_local_model_offline(tmp_path: Path):
    from detector import load_offline_model

    missing = tmp_path / "does-not-exist.pt"
    with pytest.raises(FileNotFoundError, match="download_model.py"):
        load_offline_model(missing)
