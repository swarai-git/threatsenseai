"""
weapon_detector.py — Knife & Scissors Detection (Final)

Critical fix: weapon always associates to nearest tracked person
even if far away — as long as there is at least one person in frame.
This ensures weapon_detected=True reaches the frontend/threat score.
"""

import time
import numpy as np
import cv2
from ultralytics import YOLO

KNIFE_CLASS_ID    = 49
SCISSORS_CLASS_ID = 76

KNIFE_CONF    = 0.20
SCISSORS_CONF = 0.40

RUN_EVERY_N_FRAMES    = 2
DEBUG_MODE            = True
RECLASSIFY_AR_THRESHOLD = 3.0   # only reclassify extremely thin scissors as knife


class WeaponDetector:

    def __init__(self, model=None, run_every_n_frames: int = RUN_EVERY_N_FRAMES):
        print("[WeaponDetector] Loading yolov8s.pt...")
        try:
            self.model = YOLO("yolov8s.pt")
            print("[WeaponDetector] ✓ yolov8s.pt loaded")
        except Exception as e:
            print("[WeaponDetector] ERROR:", e)
            self.model = model

        self.run_every    = run_every_n_frames
        self._frame_count = 0
        self._last_events = []
        self._debug_count = 0

    def detect(self, frame: np.ndarray, tracks: np.ndarray) -> list:
        self._frame_count += 1
        if self._frame_count % self.run_every != 0:
            return self._last_events

        if self.model is None:
            return []

        raw = []

        try:
            results = self.model(
                frame,
                conf=KNIFE_CONF,
                classes=None,
                verbose=False,
                imgsz=640,
            )[0]

            self._debug_count += 1
            if DEBUG_MODE and self._debug_count % 15 == 1:
                detected = {
                    self.model.names.get(int(b.cls[0]), "?"): round(float(b.conf[0]), 2)
                    for b in results.boxes
                }
                print("[WeaponDetector][DEBUG]", detected if detected else "nothing")

            for box in results.boxes:
                cls_id = int(box.cls[0])
                conf   = float(box.conf[0])

                if cls_id not in (KNIFE_CLASS_ID, SCISSORS_CLASS_ID):
                    continue

                x1, y1, x2, y2 = map(int, box.xyxy[0])
                w  = max(x2 - x1, 1)
                h  = max(y2 - y1, 1)
                ar = h / w

                if cls_id == KNIFE_CLASS_ID and conf < KNIFE_CONF:
                    continue
                if cls_id == SCISSORS_CLASS_ID and conf < SCISSORS_CONF:
                    continue

                # Reclassify only extremely tall/thin scissors as knife
                if cls_id == SCISSORS_CLASS_ID and ar > RECLASSIFY_AR_THRESHOLD:
                    print("[WeaponDetector] Scissors→KNIFE reclassified (ar={:.1f})".format(ar))
                    cls_id = KNIFE_CLASS_ID

                raw.append({"cls_id": cls_id, "conf": conf,
                             "bbox": (x1, y1, x2, y2), "ar": ar})

        except Exception as e:
            print("[WeaponDetector] error:", e)
            return self._last_events

        # Deduplicate overlapping (knife wins over scissors)
        events = []
        used   = set()
        raw.sort(key=lambda d: 0 if d["cls_id"] == KNIFE_CLASS_ID else 1)

        for i, det in enumerate(raw):
            if i in used:
                continue
            x1, y1, x2, y2 = det["bbox"]
            cx = (x1 + x2) // 2
            cy = (y1 + y2) // 2

            for j, other in enumerate(raw):
                if i == j or j in used:
                    continue
                ox1, oy1, ox2, oy2 = other["bbox"]
                ocx = (ox1 + ox2) // 2
                ocy = (oy1 + oy2) // 2
                if abs(cx - ocx) < 60 and abs(cy - ocy) < 60:
                    used.add(j)
            used.add(i)

            label  = "KNIFE"   if det["cls_id"] == KNIFE_CLASS_ID else "SCISSORS"
            bonus  = 50        if det["cls_id"] == KNIFE_CLASS_ID else 20
            colour = (0,0,255) if det["cls_id"] == KNIFE_CLASS_ID else (0,80,255)

            # ── CRITICAL FIX: always assign to nearest person ────
            # No distance cutoff — if someone is in frame with a weapon,
            # assume they are associated regardless of pixel distance.
            # This ensures weapon_detected=True reaches the frontend.
            nearest_pid  = -1
            nearest_dist = float("inf")
            for trk in tracks:
                tx1, ty1, tx2, ty2, pid = trk
                px = (tx1 + tx2) / 2
                py = (ty1 + ty2) / 2
                d  = ((cx - px)**2 + (cy - py)**2) ** 0.5
                if d < nearest_dist:
                    nearest_dist = d
                    nearest_pid  = int(pid)
            # nearest_pid stays as found — NO distance cutoff check
            # only leave as -1 if there are literally no tracked persons

            events.append(WeaponEvent(
                label=label, conf=det["conf"],
                bbox=det["bbox"],
                threat_bonus=bonus,
                colour=colour,
                person_id=nearest_pid,
            ))
            print("[WeaponDetector] ⚠  {} conf={:.0f}% ar={:.1f} pid={} dist={:.0f}px".format(
                label, det["conf"] * 100, det["ar"], nearest_pid, nearest_dist))

        self._last_events = events
        return events


class WeaponEvent:
    def __init__(self, label, conf, bbox, threat_bonus, colour, person_id):
        self.label        = label
        self.conf         = conf
        self.bbox         = bbox
        self.threat_bonus = threat_bonus
        self.colour       = colour
        self.person_id    = person_id
        self.timestamp    = time.time()

    def __repr__(self):
        return f"WeaponEvent({self.label} {self.conf:.2f} pid={self.person_id} +{self.threat_bonus})"


def draw_weapon_overlay(frame: np.ndarray, event: WeaponEvent) -> None:
    x1, y1, x2, y2 = event.bbox
    col = event.colour

    cv2.rectangle(frame, (x1-2, y1-2), (x2+2, y2+2), (255, 255, 255), 1)
    cv2.rectangle(frame, (x1, y1), (x2, y2), col, 3)
    cv2.putText(frame,
                "{} {:.0f}%".format(event.label, event.conf * 100),
                (x1, max(y1 - 8, 16)),
                cv2.FONT_HERSHEY_SIMPLEX, 0.7, col, 2)

    h, w = frame.shape[:2]
    cv2.rectangle(frame, (0, 0), (w, 52), (0, 0, 180), -1)
    cv2.putText(frame,
                "!! {} DETECTED — ALERT SECURITY !!".format(event.label),
                (w // 2 - 270, 36),
                cv2.FONT_HERSHEY_SIMPLEX, 0.85, (255, 255, 255), 2)