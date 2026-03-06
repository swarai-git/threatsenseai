"""
gun_detector.py — Firearm Detection (Custom Model Required)

WHY SEPARATE FROM weapon_detector.py:
  Standard yolov8n.pt (COCO 80 classes) has NO firearm class.
  A second, custom-trained YOLOv8 model is needed for guns.

══════════════════════════════════════════════════════════════
  HOW TO GET THE MODEL  (do ONE of these)
══════════════════════════════════════════════════════════════

  OPTION A — Hugging Face (recommended, free, no sign-up):
    Run this in your terminal from the backend/ folder:

      curl -L https://huggingface.co/arnabdhar/YOLOv8-nano-gun-detection/resolve/main/model.pt -o gun_model.pt

  OPTION B — Roboflow Universe (browser download):
    1. Visit: https://universe.roboflow.com/weopon-detection/weapon-detection-using-yolov8
    2. Click "Download Dataset" → YOLOv8 PyTorch → Export
    3. Rename best.pt → gun_model.pt
    4. Place in backend/

  OPTION C — Train your own (best accuracy):
    Dataset: https://universe.roboflow.com/joao-assalim-xmovq/weapon-2/dataset/2
      from ultralytics import YOLO
      model = YOLO("yolov8n.pt")
      model.train(data="data.yaml", epochs=50, imgsz=640)
      # output: runs/detect/train/weights/best.pt → rename → gun_model.pt

══════════════════════════════════════════════════════════════
  MODEL CLASS NAMES (typical Roboflow/HuggingFace weapon models)
══════════════════════════════════════════════════════════════
  Most use: 0="gun"/"handgun"/"pistol", 1="rifle", 2="knife"
  This file auto-detects class names from the loaded model.
  If your model uses different names, add them to GUN_CLASS_NAMES.

BEHAVIOUR:
  - gun_model.pt missing → WARNING printed, system runs normally
  - Gun detected near person  → +75 score, force High, red banner
  - Gun detected, no person   → scene-level High alert logged to DB
  - Banner flashes between two messages using time-based toggle
"""

import os
import time
import numpy as np
import cv2

# ── Config ───────────────────────────────────────────────────────
MODEL_PATH = os.path.join(
    os.path.dirname(os.path.abspath(__file__)),
    "..", "gun_model.pt"
)

GUN_CONF_THRESHOLD = 0.50    # 50% — higher bar reduces false positives
PROXIMITY_PX       = 150     # px from person centre → "person holding gun"
GUN_THREAT_BONUS   = 75      # instant High (base 10 + 75 = 85 ≥ THRESH_HIGH 80)
RUN_EVERY_N_FRAMES = 3

# Class names from weapon models that mean "firearm"
# Edit this set if your model uses different names
GUN_CLASS_NAMES = {
    "gun", "handgun", "pistol", "rifle",
    "firearm", "weapon", "long_gun", "shotgun", "revolver"
}

GUN_COLOUR    = (0, 0, 255)
BANNER_COLOUR = (0, 0, 180)


class GunDetector:
    """
    Loads a separate custom YOLOv8 model for firearm detection.

    Init once (outside loop):
        gd = GunDetector()
        if not gd.available:
            print("gun detection disabled")

    Call each frame:
        events = gd.detect(frame, tracks)
        for ev in events:
            weapon_bonus_map[ev.person_id] += ev.threat_bonus
            draw_gun_overlay(frame, ev)
    """

    def __init__(self, model_path: str = MODEL_PATH,
                 run_every_n_frames: int = RUN_EVERY_N_FRAMES):
        self.model        = None
        self.available    = False
        self.run_every    = run_every_n_frames
        self._frame_count = 0
        self._last_events = []
        self._class_map   = {}   # {cls_id: name} for gun classes only
        self._load(model_path)

    # ── Private ──────────────────────────────────────────────────

    def _load(self, path: str):
        if not os.path.exists(path):
            print("\n[GunDetector] ══════════════════════════════════════")
            print("[GunDetector]  gun_model.pt NOT FOUND at:")
            print("[GunDetector]  {}".format(path))
            print("[GunDetector]  Gun detection is DISABLED.")
            print("[GunDetector]  To enable, download a model:")
            print("[GunDetector]  cd backend && curl -L https://huggingface.co/")
            print("[GunDetector]  arnabdhar/YOLOv8-nano-gun-detection/resolve/")
            print("[GunDetector]  main/model.pt -o gun_model.pt")
            print("[GunDetector] ══════════════════════════════════════\n")
            return

        try:
            from ultralytics import YOLO
            self.model = YOLO(path)
            names      = self.model.names   # {0: 'gun', 1: ...}

            self._class_map = {
                idx: name
                for idx, name in names.items()
                if name.lower() in GUN_CLASS_NAMES
            }

            if not self._class_map:
                print("[GunDetector] ⚠  Model loaded but NO gun classes matched.")
                print("[GunDetector]    Model classes:", list(names.values()))
                print("[GunDetector]    Add your class names to GUN_CLASS_NAMES.")
                # Still mark available — maybe user will fix GUN_CLASS_NAMES
                self.available = True
            else:
                self.available = True
                print("[GunDetector] ✓  Loaded:", path)
                print("[GunDetector]    Active classes:", self._class_map)

        except Exception as e:
            print("[GunDetector] ERROR loading model:", e)

    # ── Public ───────────────────────────────────────────────────

    def detect(self, frame: np.ndarray, tracks: np.ndarray) -> list:
        """
        Args:
            frame  : BGR OpenCV image
            tracks : np.ndarray (N,5) [[x1,y1,x2,y2,pid],...]
        Returns:
            list[GunEvent]
        """
        if not self.available:
            return []

        self._frame_count += 1
        if self._frame_count % self.run_every != 0:
            return self._last_events

        events = []
        try:
            results = self.model(frame, conf=GUN_CONF_THRESHOLD, verbose=False)[0]
            for box in results.boxes:
                cls_id = int(box.cls[0])
                conf   = float(box.conf[0])

                if cls_id not in self._class_map:
                    continue

                label        = self._class_map[cls_id].upper()
                x1, y1, x2, y2 = map(int, box.xyxy[0])
                gx = (x1 + x2) // 2
                gy = (y1 + y2) // 2

                nearest_pid  = -1
                nearest_dist = float("inf")
                for trk in tracks:
                    tx1, ty1, tx2, ty2, pid = trk
                    px = (tx1 + tx2) / 2
                    py = (ty1 + ty2) / 2
                    d  = ((gx - px)**2 + (gy - py)**2) ** 0.5
                    if d < nearest_dist:
                        nearest_dist = d
                        nearest_pid  = int(pid)

                if nearest_dist > PROXIMITY_PX:
                    nearest_pid = -1

                events.append(GunEvent(
                    label=label, conf=conf,
                    bbox=(x1, y1, x2, y2),
                    threat_bonus=GUN_THREAT_BONUS,
                    person_id=nearest_pid,
                ))
                print("[GunDetector] ⚠  GUN DETECTED: {} conf={:.0f}% pid={}".format(
                    label, conf * 100, nearest_pid))

        except Exception as e:
            print("[GunDetector] inference error:", e)

        self._last_events = events
        return events


class GunEvent:
    def __init__(self, label, conf, bbox, threat_bonus, person_id):
        self.label        = label
        self.conf         = conf
        self.bbox         = bbox
        self.threat_bonus = threat_bonus
        self.person_id    = person_id
        self.timestamp    = time.time()

    def __repr__(self):
        return f"GunEvent({self.label} {self.conf:.2f} pid={self.person_id} +{self.threat_bonus})"


def draw_gun_overlay(frame: np.ndarray, event: GunEvent) -> None:
    """
    Draws:
      - Double-outlined red bbox (high visibility)
      - Confidence label
      - Full-width flashing red banner (drawn last, overrides weapon banner)
    """
    x1, y1, x2, y2 = event.bbox

    # White outer outline for contrast on dark/busy backgrounds
    cv2.rectangle(frame, (x1 - 3, y1 - 3), (x2 + 3, y2 + 3), (255, 255, 255), 2)
    # Red inner box
    cv2.rectangle(frame, (x1, y1), (x2, y2), GUN_COLOUR, 3)

    cv2.putText(frame,
                "{} {:.0f}%".format(event.label, event.conf * 100),
                (x1, max(y1 - 8, 16)),
                cv2.FONT_HERSHEY_SIMPLEX, 0.7, GUN_COLOUR, 2)

    # Flashing banner — alternates every 0.5s
    h, w = frame.shape[:2]
    cv2.rectangle(frame, (0, 0), (w, 54), BANNER_COLOUR, -1)

    msg = ("!! GUN DETECTED — ALERT SECURITY IMMEDIATELY !!"
           if int(time.time() * 2) % 2 == 0
           else " ARMED PERSON — HIGH THREAT LEVEL ")

    text_x = max(w // 2 - 310, 5)
    cv2.putText(frame, msg, (text_x, 36),
                cv2.FONT_HERSHEY_SIMPLEX, 0.82, (255, 255, 255), 2)