"""
unattended_object_detector.py — Unattended Object Detection

Monitors bags, backpacks, handbags, suitcases across frames.
Flags UNATTENDED when ALL of these are true:
  1. Object has been stationary for >= STATIONARY_THRESHOLD seconds
  2. No tracked person is within OWNER_PROXIMITY_PX of its centre

Uses the SAME yolov8n.pt already loaded — no extra model.

COCO classes monitored:
  24 = backpack
  26 = handbag
  28 = suitcase

Threat integration:
  - Unattended object  → +35 score, Medium risk escalation
  - Alert logged with person_id = -1  (scene-level, not person-specific)
  - Orange bbox drawn with elapsed-time label

Visual output:
  - Orange bounding box
  - "UNATTENDED SUITCASE 45s" label above box
  - Small filled dot at object centre
"""

import time
import numpy as np
import cv2

# ── Config ───────────────────────────────────────────────────────
MONITORED_CLASSES = {
    24: "BACKPACK",
    26: "HANDBAG",
    28: "SUITCASE",
}

STATIONARY_THRESHOLD = 20.0   # seconds stationary before flagging
OWNER_PROXIMITY_PX   = 130    # px — person within this = owner present
MOVEMENT_RESET_PX    = 18     # px centre must move to reset stationary timer
OBJ_CONF_THRESHOLD   = 0.40
UNATTENDED_BONUS     = 35
RUN_EVERY_N_FRAMES   = 5

UNATTENDED_COLOUR    = (0, 140, 255)   # orange BGR


class UnattendedObjectDetector:
    """
    Tracks bag-like objects; reports those left without an owner.

    Init once:
        uod = UnattendedObjectDetector(detector.model)

    Call each frame:
        events = uod.update(frame, tracks)
        for ev in events:
            draw_unattended_overlay(frame, ev)
            insert_alert(...)   # person_id = -1
    """

    def __init__(self, model, run_every_n_frames: int = RUN_EVERY_N_FRAMES):
        self.model        = model
        self.run_every    = run_every_n_frames
        self._frame_count = 0
        self._objects     = {}   # {obj_id: _TrackedObject}
        self._next_id     = 1
        self._last_events = []

    def update(self, frame: np.ndarray, tracks: np.ndarray) -> list:
        """
        Args:
            frame  : BGR OpenCV image
            tracks : np.ndarray (N,5) [[x1,y1,x2,y2,pid],...]
        Returns:
            list[UnattendedEvent] — only flagged/unattended items
        """
        self._frame_count += 1

        # On skipped frames, just re-check proximity against current tracks
        if self._frame_count % self.run_every != 0:
            return self._check_proximity(tracks)

        # ── Run YOLO ─────────────────────────────────────────────
        detected = []
        try:
            results = self.model(frame, verbose=False)[0]
            for box in results.boxes:
                cls_id = int(box.cls[0])
                conf   = float(box.conf[0])
                if cls_id not in MONITORED_CLASSES or conf < OBJ_CONF_THRESHOLD:
                    continue
                x1, y1, x2, y2 = map(int, box.xyxy[0])
                cx = (x1 + x2) // 2
                cy = (y1 + y2) // 2
                detected.append({
                    "cls_id": cls_id,
                    "label":  MONITORED_CLASSES[cls_id],
                    "bbox":   (x1, y1, x2, y2),
                    "cx": cx, "cy": cy,
                    "conf": conf,
                })
        except Exception as e:
            print("[UnattendedDetector] error:", e)
            return self._last_events

        # ── Match detections to existing tracked objects ──────────
        matched = set()
        for det in detected:
            cx, cy  = det["cx"], det["cy"]
            best_id = None
            best_d  = MOVEMENT_RESET_PX * 4   # match window

            for oid, obj in self._objects.items():
                d = _dist(cx, cy, obj.cx, obj.cy)
                if d < best_d:
                    best_d  = d
                    best_id = oid

            if best_id is not None:
                obj   = self._objects[best_id]
                moved = _dist(cx, cy, obj.cx, obj.cy) > MOVEMENT_RESET_PX
                obj.update(cx, cy, det["bbox"], det["conf"], moved)
                matched.add(best_id)
            else:
                oid = self._next_id
                self._next_id += 1
                self._objects[oid] = _TrackedObject(
                    oid, det["cls_id"], det["label"],
                    cx, cy, det["bbox"], det["conf"]
                )
                matched.add(oid)

        # Remove objects not detected this frame
        for oid in [k for k in self._objects if k not in matched]:
            del self._objects[oid]

        return self._check_proximity(tracks)

    def _check_proximity(self, tracks: np.ndarray) -> list:
        """Flag objects that are stationary and have no nearby owner."""
        events = []
        for obj in self._objects.values():
            secs = obj.stationary_seconds()
            if secs < STATIONARY_THRESHOLD:
                continue

            owner_present = False
            for trk in tracks:
                tx1, ty1, tx2, ty2, _ = trk
                px = (tx1 + tx2) / 2
                py = (ty1 + ty2) / 2
                if _dist(obj.cx, obj.cy, px, py) <= OWNER_PROXIMITY_PX:
                    owner_present = True
                    break

            if not owner_present:
                events.append(UnattendedEvent(
                    object_id=obj.oid,
                    label=obj.label,
                    bbox=obj.bbox,
                    conf=obj.conf,
                    stationary_secs=secs,
                    threat_bonus=UNATTENDED_BONUS,
                ))

        self._last_events = events
        return events


# ── Internal state ───────────────────────────────────────────────

class _TrackedObject:
    def __init__(self, oid, cls_id, label, cx, cy, bbox, conf):
        self.oid         = oid
        self.cls_id      = cls_id
        self.label       = label
        self.cx          = cx
        self.cy          = cy
        self.bbox        = bbox
        self.conf        = conf
        self._still_since = time.time()

    def update(self, cx, cy, bbox, conf, moved: bool):
        self.cx   = cx
        self.cy   = cy
        self.bbox = bbox
        self.conf = conf
        if moved:
            self._still_since = time.time()

    def stationary_seconds(self) -> float:
        return time.time() - self._still_since


# ── Public event ─────────────────────────────────────────────────

class UnattendedEvent:
    def __init__(self, object_id, label, bbox, conf, stationary_secs, threat_bonus):
        self.object_id       = object_id
        self.label           = label
        self.bbox            = bbox
        self.conf            = conf
        self.stationary_secs = stationary_secs
        self.threat_bonus    = threat_bonus

    def __repr__(self):
        return f"UnattendedEvent({self.label} {self.stationary_secs:.0f}s +{self.threat_bonus})"


# ── Draw helper ──────────────────────────────────────────────────

def draw_unattended_overlay(frame: np.ndarray, event: UnattendedEvent) -> None:
    """Orange bbox + timer label + centre dot."""
    x1, y1, x2, y2 = event.bbox
    col = UNATTENDED_COLOUR

    cv2.rectangle(frame, (x1, y1), (x2, y2), col, 3)
    cv2.putText(frame,
                "UNATTENDED {} {:.0f}s".format(event.label, event.stationary_secs),
                (x1, max(y1 - 8, 16)),
                cv2.FONT_HERSHEY_SIMPLEX, 0.6, col, 2)

    cx = (x1 + x2) // 2
    cy = (y1 + y2) // 2
    cv2.circle(frame, (cx, cy), 6, col, -1)


# ── Utility ──────────────────────────────────────────────────────

def _dist(x1, y1, x2, y2) -> float:
    return ((x1 - x2)**2 + (y1 - y2)**2) ** 0.5