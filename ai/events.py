"""Pure, testable detection event tracking and neutral wording helpers.

Rules enforced here:
- Save ONE history event when an object label appears, NOT on every frame.
- Use neutral wording ("<label> detected"), never "intruder" or "threat".
- No face recognition or identity claims.
"""

from __future__ import annotations

FORBIDDEN_TERMS = ("intruder", "threat", "attacker", "suspect", "enemy")


def format_detection_message(label: str, confidence: float | None = None) -> str:
    clean = str(label or "object").strip().lower()
    if not clean:
        clean = "object"
    for bad in FORBIDDEN_TERMS:
        clean = clean.replace(bad, "object")
    if isinstance(confidence, (int, float)):
        pct = max(0, min(100, round(float(confidence) * 100)))
        return f"{clean} detected ({pct}%)"
    return f"{clean} detected"


class DetectionEventTracker:
    """Emits a label once when it appears, and again only after it has been
    absent for at least `absence_reset_s` seconds.
    """

    def __init__(self, absence_reset_s: float = 5.0) -> None:
        self.absence_reset_s = max(0.5, float(absence_reset_s))
        self._last_seen: dict[str, float] = {}
        self._active: set[str] = set()

    def update(self, detections: list[dict], now_s: float) -> list[dict]:
        """Returns the subset of detections (highest confidence per label)
        that represent newly-appeared objects in this frame.
        """
        # Expire labels absent for >= absence_reset_s
        for lbl in list(self._active):
            last = self._last_seen.get(lbl, -1e18)
            if now_s - last >= self.absence_reset_s:
                self._active.discard(lbl)

        best_by_label: dict[str, dict] = {}
        for det in detections:
            lbl = str(det.get("label") or "").strip().lower()
            if not lbl:
                continue
            conf = float(det.get("confidence") or 0.0)
            prev = best_by_label.get(lbl)
            if prev is None or conf > float(prev.get("confidence") or 0.0):
                best_by_label[lbl] = det

        new_events: list[dict] = []
        for lbl, det in best_by_label.items():
            if lbl not in self._active:
                new_events.append(det)
                self._active.add(lbl)
            self._last_seen[lbl] = now_s

        return new_events
