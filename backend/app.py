"""
app.py — ThreatSense AI-DVR  (Complete with Weapon + Gun + Unattended Detection)

New features vs original:
  ✓ Knife / Scissors detection  (weapon_detector.py  — COCO model)
  ✓ Firearm / Gun detection     (gun_detector.py     — custom gun_model.pt)
  ✓ Unattended object detection (unattended_object_detector.py — COCO model)

Threat score impact:
  Knife     → +50, force High
  Gun       → +75, force High   (requires gun_model.pt in backend/)
  Scissors  → +20, force High
  Unattended bag/suitcase → +35, Medium escalation, person_id=-1 in DB
"""

import argparse
import threading
import queue
import datetime
import time
import cv2
import sys
import os

from flask import Flask, jsonify, request
from flask_cors import CORS

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from detection.explainable_ai     import analyze_behavior, build_explanation
from detection.detector           import PersonDetector
from detection.tracker            import SORTTracker
from detection.zone_manager       import ZoneManager
from detection.loitering          import LoiterTracker
from detection.threat_engine      import compute_threat
import detection.threat_engine    as te
from detection.anomaly_detector   import PersonBehaviourTracker
from detection.weapon_detector          import WeaponDetector, draw_weapon_overlay
from detection.gun_detector             import GunDetector, draw_gun_overlay
from detection.unattended_object_detector import (
    UnattendedObjectDetector, draw_unattended_overlay
)


from database.db   import (init_db, insert_alert, fetch_all_alerts,
                            fetch_latest_alert, update_alert_llm_explanation)


app = Flask(__name__)
CORS(app)


_lock = threading.Lock()
_current_status = {
    'mode':           'demo',
    'active_persons': 0,
    'threats':        [],
    'latest_alert':   None,
    'video_file':     'demo1.mp4',
}

_mode             = 'demo'
_video_file       = 'demo1.mp4'
_stop_event       = threading.Event()
_detection_thread = None


def _sync_night_mode(mode):
    te.CURRENT_MODE = mode
    print("[ThreatEngine] DEMO → Night FORCED ON" if mode == "demo"
          else "[ThreatEngine] LIVE → Night uses REAL CLOCK")


# ───────────────────────── API ROUTES ────────────────────────────

@app.route("/alerts", methods=["GET"])
def get_alerts():
    alerts = fetch_all_alerts()
    return jsonify({"status": "ok", "count": len(alerts), "alerts": alerts})


@app.route("/current_status", methods=["GET"])
def current_status():
    with _lock:
        data = dict(_current_status)
    return jsonify({"status": "ok", "data": data})


@app.route("/videos", methods=["GET"])
def list_videos():
    base_dir = os.path.dirname(os.path.abspath(__file__))
    vdir     = os.path.join(base_dir, "videos")
    videos   = []
    if os.path.isdir(vdir):
        videos = sorted(f for f in os.listdir(vdir) if f.endswith(".mp4"))
    return jsonify({"status": "ok", "videos": videos})


@app.route("/explain", methods=["POST"])
def explain():
    body = request.get_json(force=True, silent=True) or {}
    features = {
        "zone_approach": body.get("zone_approach", 0),
        "loitering":     body.get("loitering",     0),
        "speed":         body.get("speed",          0),
        "freeze_time":   body.get("freeze_time",    0),
        "crowd":         body.get("crowd",          0),
    }
    insights    = analyze_behavior(features)
    risk        = body.get("risk", "Low")
    explanation = build_explanation(risk, insights)
    return jsonify({"status": "ok", "explanation": explanation, "insights": insights})


@app.route("/set_mode", methods=["POST"])
def set_mode():
    global _mode, _video_file, _detection_thread, _stop_event

    body      = request.get_json(force=True, silent=True) or {}
    new_mode  = body.get("mode",  "").lower()
    new_video = body.get("video", _video_file)

    if new_mode not in ("live", "demo"):
        return jsonify({"status": "error",
                        "message": "mode must be live or demo"}), 400

    _stop_event.set()
    if _detection_thread and _detection_thread.is_alive():
        _detection_thread.join(timeout=5)

    _mode, _video_file = new_mode, new_video
    _sync_night_mode(new_mode)

    _stop_event       = threading.Event()
    _detection_thread = threading.Thread(
        target=_detection_loop,
        args=(_mode, _video_file, _stop_event),
        daemon=True,
    )
    _detection_thread.start()

    with _lock:
        _current_status["mode"]       = new_mode
        _current_status["video_file"] = new_video

    print("[API] Switched → Mode:{} | Video:{}".format(new_mode, new_video))
    return jsonify({"status": "ok", "mode": new_mode, "video": new_video})


def _risk_colour(risk):
    return {"Low": (0,255,0), "Medium": (0,165,255), "High": (0,0,255)}.get(
        risk, (255,255,255))


# ───────────────────────── DETECTION LOOP ────────────────────────

def _detection_loop(mode, video_file, stop):

    # ── Core detectors ───────────────────────────────────────────
    detector = PersonDetector("yolov8n.pt", confidence=0.4)
    tracker  = SORTTracker(max_age=90, min_hits=1)
    zone     = ZoneManager()
    loiter   = LoiterTracker()

    # ── NEW: Three specialised detectors ─────────────────────────
    #   weapon_detector      — knife/scissors  (reuses detector.model / COCO)
    #   gun_detector         — firearms        (loads gun_model.pt separately)
    #   unattended_detector  — bags left alone (reuses detector.model / COCO)
    weapon_detector     = WeaponDetector(detector.model, run_every_n_frames=3)
    gun_detector        = GunDetector()   # prints warning if gun_model.pt missing
    unattended_detector = UnattendedObjectDetector(detector.model, run_every_n_frames=5)

    # Startup status
    print("\n[Detection] ── Feature Status ──────────────────────────")
    print("[Detection]  Knife/Scissors : ACTIVE (COCO model)")
    print("[Detection]  Gun Detection  : {} {}".format(
        "ACTIVE" if gun_detector.available else "DISABLED",
        "" if gun_detector.available else "— add gun_model.pt to backend/"))
    print("[Detection]  Unattended Obj : ACTIVE (COCO model)")
    print("[Detection] ─────────────────────────────────────────────\n")
    # ─────────────────────────────────────────────────────────────

    risk_priority       = {"Low": 0, "Medium": 1, "High": 2}
    _last_risk          = {}
    _last_score_bracket = {}
    _seen_pids          = set()
    _peripheral_start   = {}
    _behaviour_trackers = {}

    SUSPICIOUS_OBJECTS = {
        24: "backpack", 26: "handbag", 28: "suitcase",
        67: "cell phone", 76: "scissors", 77: "teddy bear",
    }

    # ── Open video source ─────────────────────────────────────────
    if mode == "live":
        cap = cv2.VideoCapture(0)
        if not cap.isOpened():
            cap = cv2.VideoCapture(1)
        if not cap.isOpened():
            print("[Detection] ERROR: No webcam found.")
            return
        print("[Detection] LIVE MODE: webcam opened.")
    else:
        base_dir  = os.path.dirname(os.path.abspath(__file__))
        demo_path = os.path.join(base_dir, "videos", video_file)
        if not os.path.exists(demo_path):
            print("[Detection] ERROR: video not found:", demo_path)
            return
        cap = cv2.VideoCapture(demo_path)
        print("[Detection] DEMO MODE:", video_file)

    print("-" * 70)
    print("  PID | ZONE | PERIPHERAL | LOITER | CROWD | BEHAVIOUR | SCORE | RISK")
    print("-" * 70)

    frame_count  = 0
    fps_measured = 30.0
    fps_timer    = time.time()

    while not stop.is_set():
        ret, frame = cap.read()
        if not ret:
            if mode == "demo":
                cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                continue
            time.sleep(0.1)
            continue

        frame        = cv2.resize(frame, (640, 480))
        frame_count += 1

        # FPS measurement
        elapsed = time.time() - fps_timer
        if elapsed >= 1.0:
            fps_measured = frame_count / elapsed
            frame_count  = 0
            fps_timer    = time.time()

        # ── Person detection + tracking ───────────────────────────
        dets   = detector.detect(frame)
        tracks = tracker.update(dets)

        # ── NEW: Run all three specialised detectors ──────────────
        weapon_events     = weapon_detector.detect(frame, tracks)
        gun_events        = gun_detector.detect(frame, tracks)
        unattended_events = unattended_detector.update(frame, tracks)

        # Build per-person bonus map   {pid: total_bonus_points}
        # and label map                {pid: ["KNIFE", "GUN", ...]}
        weapon_bonus_map = {}
        weapon_label_map = {}   # for explanation string + DB flag

        for ev in weapon_events:
            if ev.person_id >= 0:
                weapon_bonus_map[ev.person_id] = (
                    weapon_bonus_map.get(ev.person_id, 0) + ev.threat_bonus)
                weapon_label_map.setdefault(ev.person_id, []).append(ev.label)

        now_str = datetime.datetime.now().isoformat(timespec="seconds")

        for ev in gun_events:
            if ev.person_id >= 0:
                weapon_bonus_map[ev.person_id] = (
                    weapon_bonus_map.get(ev.person_id, 0) + ev.threat_bonus)
                weapon_label_map.setdefault(ev.person_id, []).append("GUN")
            else:
                # Unattended gun — scene-level High alert, not tied to a person
                insert_alert(
                    now_str, -1, "unattended_gun",
                    0, ev.threat_bonus, "High",
                    "GUN detected — no person nearby. conf={:.0f}%".format(ev.conf * 100),
                )
                print("[GunDetector] ⚠  Unattended gun — scene alert logged")
        # ─────────────────────────────────────────────────────────

        # Existing object-carrying detection (original code, unchanged)
        object_detections = {}
        if frame_count % 5 == 0:
            try:
                results = detector.model(frame, verbose=False)[0]
                for box in results.boxes:
                    cls_id = int(box.cls[0])
                    if cls_id in SUSPICIOUS_OBJECTS:
                        bx1, by1, bx2, by2 = map(int, box.xyxy[0])
                        obj_cx = (bx1 + bx2) // 2
                        obj_cy = (by1 + by2) // 2
                        for trk in tracks:
                            tx1, ty1, tx2, ty2, tpid = trk
                            if tx1 < obj_cx < tx2 and ty1 < obj_cy < ty2:
                                object_detections[int(tpid)] = (
                                    SUSPICIOUS_OBJECTS[cls_id],
                                    float(box.conf[0]),
                                )
            except Exception:
                pass

        active_ids    = set()
        frame_threats = []
        crowd_count   = len(tracks)
        all_bboxes    = [[int(t[0]),int(t[1]),int(t[2]),int(t[3])] for t in tracks]

        # ── Per-person loop ──────────────────────────────────────
        for trk in tracks:
            x1, y1, x2, y2, pid = trk
            pid  = int(pid)
            bbox = [x1, y1, x2, y2]
            active_ids.add(pid)

            if pid not in _seen_pids:
                _seen_pids.add(pid)
                _last_risk[pid]          = "Low"
                _last_score_bracket[pid] = 0
                _behaviour_trackers[pid] = PersonBehaviourTracker(pid)
                print("\n[NEW PERSON] P{} entered scene".format(pid))

            in_zone   = zone.is_inside(bbox, frame)
            near_zone = zone.is_near(bbox, frame, margin=50)

            if in_zone:
                loiter.person_entered(pid)
                _peripheral_start.pop(pid, None)
            else:
                loiter.person_exited(pid)
                if near_zone:
                    if pid not in _peripheral_start:
                        _peripheral_start[pid] = time.time()
                else:
                    _peripheral_start.pop(pid, None)

            ls                 = loiter.get_loiter_time(pid) if in_zone else 0.0
            peripheral_seconds = (time.time() - _peripheral_start[pid]
                                  if pid in _peripheral_start else 0.0)

            bt = _behaviour_trackers[pid]
            if pid in object_detections:
                label, conf        = object_detections[pid]
                bt.carrying_object = True
                bt.carrying_label  = "{} ({:.0f}%)".format(label, conf * 100)
            else:
                bt.carrying_object = False
                bt.carrying_label  = ""

            other_bboxes = [b for b in all_bboxes
                            if b != [int(x1),int(y1),int(x2),int(y2)]]
            bt.update(
                bbox,
                frame_shape=frame.shape,
                near_zone=near_zone,
                other_persons=other_bboxes or None,
                fps=fps_measured,
            )

            avg_speed   = (sum(list(bt.norm_speeds)[-8:]) / 8
                           if len(bt.norm_speeds) >= 8 else 0.0)
            freeze_time = (time.time() - bt.still_since
                           if bt.still_since is not None else 0.0)

            score, risk, expl = compute_threat(
                True, in_zone, ls,
                peripheral_seconds=peripheral_seconds,
                crowd_count=crowd_count,
                behaviour_anomalies=bt.anomalies,
                avg_speed=avg_speed,
                freeze_time=freeze_time,
            )

            # ── NEW: Apply weapon / gun bonus ─────────────────────
            w_bonus = weapon_bonus_map.get(pid, 0)
            if w_bonus > 0:
               score += w_bonus
               score = min(score, 100)   # ← this line added
               risk = "High"
                
            labels = ", ".join(weapon_label_map.get(pid, ["WEAPON"]))
            expl  += " | ⚠ {} DETECTED (+{})".format(labels, w_bonus)
            # ─────────────────────────────────────────────────────

            night_str = "YES x1.5" if te.is_night_time() else "NO"

            if frame_count % 60 == 1:
                print("[DEBUG] P{} in_zone={} near={} score={} risk={} night={}".format(
                    pid, in_zone, near_zone, score, risk, te.is_night_time()))

            frame_threats.append({
                "person_id":           pid,
                "bbox":                [int(x1),int(y1),int(x2),int(y2)],
                "in_zone":             in_zone,
                "near_zone":           near_zone,
                "loiter_seconds":      round(ls, 1),
                "peripheral_seconds":  round(peripheral_seconds, 1),
                "crowd_count":         crowd_count,
                "behaviour_summary":   bt.get_summary(),
                "behaviour_anomalies": bt.get_names(),
                "threat_score":        score,
                "risk_level":          risk,
                "explanation":         expl,
                # ── NEW fields ──────────────────────────────────
                "weapon_detected": any(
                    lbl in weapon_label_map.get(pid, [])
                    for lbl in ["KNIFE", "SCISSORS"]
                ),
                "gun_detected": "GUN" in weapon_label_map.get(pid, []),
                # ────────────────────────────────────────────────
            })

            prev_risk     = _last_risk.get(pid, "Low")
            score_bracket = (score // 10) * 10
            prev_bracket  = _last_score_bracket.get(pid, 0)

            risk_went_up = risk_priority[risk] > risk_priority[prev_risk]
            score_jumped = score_bracket > prev_bracket and score_bracket >= 30

            if risk_went_up or score_jumped:
                insert_alert(now_str, pid, zone.name, ls, score, risk, expl)
                print("\n[ALERT] P{}".format(pid))
                print("  Zone        : {} | Near: {}".format(in_zone, near_zone))
                print("  Loiter      : {:.1f}s | Peripheral: {:.1f}s".format(
                    ls, peripheral_seconds))
                print("  Crowd       : {}".format(crowd_count))
                print("  Behaviours  : {}".format(bt.get_summary()))
                print("  Score       : {}  Risk: {}".format(score, risk))
                print("  Night       : {}".format(night_str))
                # NEW: weapon/gun detail in alert printout
                if w_bonus > 0:
                    print("  ⚠ WEAPON    : {} (+{})".format(
                        ", ".join(weapon_label_map.get(pid, [])), w_bonus))
                print("  Explanation : {}".format(expl))
                print("-" * 70)

            _last_risk[pid]          = risk
            _last_score_bracket[pid] = score_bracket

            # Draw person box
            col = _risk_colour(risk)
            cv2.rectangle(frame, (int(x1),int(y1)), (int(x2),int(y2)), col, 2)

            bar_w = int((min(score, 100) / 100) * (int(x2)-int(x1)))
            cv2.rectangle(frame,
                          (int(x1), int(y2)+2),
                          (int(x1)+bar_w, int(y2)+8), col, -1)

            cv2.putText(frame, "P{} {} ({})".format(pid, risk, score),
                        (int(x1), int(y1)-8),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.55, col, 2)

            names = bt.get_names()
            if names:
                cv2.putText(frame, "! "+names[0],
                            (int(x1), int(y1)-24),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.42, (0,0,255), 1)
                if len(names) > 1:
                    cv2.putText(frame, "! "+names[1],
                                (int(x1), int(y1)-40),
                                cv2.FONT_HERSHEY_SIMPLEX, 0.38, (0,0,200), 1)

            if in_zone and ls > 0:
                cv2.putText(frame, "Zone:{:.0f}s".format(ls),
                            (int(x1), int(y2)+20),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.4, col, 1)
            elif near_zone and peripheral_seconds > 5:
                cv2.putText(frame, "Periph:{:.0f}s".format(peripheral_seconds),
                            (int(x1), int(y2)+20),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.4, (0,165,255), 1)

            if bt.carrying_object:
                cv2.putText(frame, "[{}]".format(bt.carrying_label),
                            (int(x1), int(y2)+35),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.38, (0,100,255), 1)

        # ── Crowd HUD ─────────────────────────────────────────────
        if crowd_count >= 2:
            cv2.putText(frame, "! CROWD: {} persons".format(crowd_count),
                        (10, 75), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0,0,255), 2)

        # ── Cleanup ───────────────────────────────────────────────
        loiter.cleanup_absent(active_ids)
        for pid in list(_peripheral_start.keys()):
            if pid not in active_ids:
                _peripheral_start.pop(pid, None)

        zone.draw(frame)

        # ── HUD bar ───────────────────────────────────────────────
        night_label = "NIGHT x1.5" if te.is_night_time() else "DAY"
        hud = "Mode:{}  People:{}  {}  [{}]  FPS:{:.0f}".format(
            mode.upper(), crowd_count,
            datetime.datetime.now().strftime("%H:%M:%S"),
            night_label, fps_measured)
        cv2.putText(frame, hud, (10, 28),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.65, (0,255,255), 2)

        lbl = "FILE:" + video_file if mode == "demo" else "WEBCAM LIVE"
        clr = (100,200,255) if mode == "demo" else (0,220,100)
        cv2.putText(frame, lbl, (10, 52),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.45, clr, 1)

        # ── NEW: Draw all specialised overlays ────────────────────
        # Order matters: knife first, unattended second,
        # gun LAST so its banner always renders on top of everything
        for ev in weapon_events:
            draw_weapon_overlay(frame, ev)

        for ev in unattended_events:
            draw_unattended_overlay(frame, ev)
            # Log unattended alert once per detection (scene-level)
            insert_alert(
                now_str, -1, "unattended_object",
                ev.stationary_secs, ev.threat_bonus, "Medium",
                "Unattended {} stationary for {:.0f}s — no owner within {}px.".format(
                    ev.label, ev.stationary_secs, 130),
            )
            print("[Unattended] {} left {:.0f}s — alert logged".format(
                ev.label, ev.stationary_secs))

        for ev in gun_events:
            draw_gun_overlay(frame, ev)   # red banner drawn last = always on top
        # ─────────────────────────────────────────────────────────

        with _lock:
            _current_status["mode"]           = mode
            _current_status["active_persons"] = crowd_count
            _current_status["threats"]        = frame_threats
            _current_status["latest_alert"]   = fetch_latest_alert()
            _current_status["video_file"]     = video_file

        cv2.imshow("ThreatSense [{}]".format(mode.upper()), frame)
        if cv2.waitKey(1) & 0xFF == ord("q"):
            stop.set()
            break
        time.sleep(0.01)

    cap.release()
    cv2.destroyAllWindows()
    print("[Detection] Stopped. Total persons seen:", len(_seen_pids))


# ───────────────────────── STARTUP ───────────────────────────────

def start_detection(mode, video_file):
    global _detection_thread, _stop_event, _mode, _video_file

    _mode, _video_file = mode, video_file
    _sync_night_mode(mode)

    if _detection_thread and _detection_thread.is_alive():
        _stop_event.set()
        _detection_thread.join(timeout=5)

    _stop_event       = threading.Event()
    _detection_thread = threading.Thread(
        target=_detection_loop,
        args=(_mode, _video_file, _stop_event),
        daemon=True,
    )
    _detection_thread.start()
    print("[Startup] Detection thread started → Mode:{} | Video:{}".format(
        mode, video_file))


if __name__ == "__main__":

    parser = argparse.ArgumentParser(description="ThreatSense AI-DVR")
    parser.add_argument("--mode",  choices=["live", "demo"], default=None)
    parser.add_argument("--video", default=None)
    parser.add_argument("--host",  default="0.0.0.0")
    parser.add_argument("--port",  type=int, default=5000)
    args = parser.parse_args()

    print("=" * 60)
    print("  ThreatSense AI-DVR — Startup")
    print("=" * 60)

    if args.mode is None:
        print("\n  Select Mode:")
        print("  [1] LIVE  — Webcam")
        print("  [2] DEMO  — Video file")
        choice    = input("\n  Enter 1 or 2: ").strip()
        args.mode = "live" if choice == "1" else "demo"

    if args.mode == "demo" and args.video is None:
        base_dir = os.path.dirname(os.path.abspath(__file__))
        vdir     = os.path.join(base_dir, "videos")

        if not os.path.isdir(vdir):
            print("ERROR: videos/ folder not found.")
            sys.exit(1)

        videos = sorted(f for f in os.listdir(vdir) if f.endswith(".mp4"))
        if not videos:
            print("ERROR: No .mp4 files found in videos/.")
            sys.exit(1)

        print("\n  Available Demo Videos:")
        for i, v in enumerate(videos, 1):
            print("  [{}] {}".format(i, v))

        while True:
            choice = input("\n  Enter video number (1-{}): ".format(len(videos))).strip()
            if choice.isdigit() and 1 <= int(choice) <= len(videos):
                args.video = videos[int(choice) - 1]
                break
            print("  Invalid choice, try again.")

    if args.video is None:
        args.video = "demo1.mp4"

    print("\n" + "=" * 60)
    print("  ThreatSense AI-DVR")
    print("  Mode  :", args.mode.upper())
    if args.mode == "demo":
        print("  Video :", args.video)
        print("  Night : FORCED ON (demo mode)")
    else:
        print("  Camera: Webcam index 0")
        print("  Night : REAL CLOCK")
    print("  API   : http://127.0.0.1:{}".format(args.port))
    print("=" * 60)

    init_db()
    start_detection(args.mode, args.video)
    app.run(host=args.host, port=args.port, debug=False, use_reloader=False)