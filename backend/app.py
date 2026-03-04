import argparse
import threading
import datetime
import time
import cv2
import sys
import os

from flask import Flask, jsonify, request
from flask_cors import CORS

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from detection.detector import PersonDetector
from detection.tracker import SORTTracker
from detection.zone_manager import ZoneManager
from detection.loitering import LoiterTracker
from detection.threat_engine import compute_threat
from database.db import init_db, insert_alert, fetch_all_alerts, fetch_latest_alert

app = Flask(__name__)
CORS(app)

_lock = threading.Lock()
_current_status = {
    'mode': 'demo',
    'active_persons': 0,
    'threats': [],
    'latest_alert': None,
    'video_file': 'demo1.mp4'
}

_mode       = 'demo'
_video_file = 'demo1.mp4'
_stop_event = threading.Event()
_detection_thread = None


# ─────────────────────────────────────────────────────────────
# NIGHT MODE SYNC
# demo mode → force night ON  (demo videos are night footage)
# live mode → use real clock  (accurate real world behaviour)
# ─────────────────────────────────────────────────────────────
def _sync_night_mode(mode):
    import detection.threat_engine as te
    te.CURRENT_MODE = mode
    if mode == "demo":
        print("[ThreatEngine] DEMO → Night rule FORCED ON (videos are night footage)")
    else:
        print("[ThreatEngine] LIVE → Night rule uses REAL CLOCK")


# ───────────────── API ENDPOINTS ─────────────────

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
    """
    Frontend calls this to get all available demo videos.
    Returns: {"videos": ["demo1.mp4", "demo2.mp4", "demo3.mp4"]}
    Frontend uses this to build video selector buttons automatically.
    """
    base_dir = os.path.dirname(os.path.abspath(__file__))
    vdir     = os.path.join(base_dir, "videos")
    videos   = []
    if os.path.isdir(vdir):
        videos = sorted([f for f in os.listdir(vdir) if f.endswith(".mp4")])
    return jsonify({"status": "ok", "videos": videos})


@app.route("/set_mode", methods=["POST"])
def set_mode():
    """
    Frontend sends this to switch mode or video.

    Switch to live webcam:
      POST /set_mode  {"mode": "live"}

    Switch to demo video 1:
      POST /set_mode  {"mode": "demo", "video": "demo1.mp4"}

    Switch to demo video 2:
      POST /set_mode  {"mode": "demo", "video": "demo2.mp4"}

    Switch to demo video 3:
      POST /set_mode  {"mode": "demo", "video": "demo3.mp4"}
    """
    global _mode, _video_file, _detection_thread, _stop_event

    body      = request.get_json(force=True, silent=True) or {}
    new_mode  = body.get("mode", "").lower()
    new_video = body.get("video", _video_file)

    if new_mode not in ("live", "demo"):
        return jsonify({"status": "error",
                        "message": "mode must be live or demo"}), 400

    # Stop current detection thread
    _stop_event.set()
    if _detection_thread and _detection_thread.is_alive():
        _detection_thread.join(timeout=5)

    _mode       = new_mode
    _video_file = new_video

    # Sync night mode BEFORE starting thread
    _sync_night_mode(new_mode)

    # Start new detection thread
    _stop_event       = threading.Event()
    _detection_thread = threading.Thread(
        target=_detection_loop,
        args=(_mode, _video_file, _stop_event),
        daemon=True
    )
    _detection_thread.start()

    with _lock:
        _current_status["mode"]       = new_mode
        _current_status["video_file"] = new_video

    print("[API] Switched → Mode:{} | Video:{}".format(new_mode, new_video))
    return jsonify({"status": "ok", "mode": new_mode, "video": new_video})


def _risk_colour(risk):
    return {
        "Low":    (0, 255, 0),
        "Medium": (0, 165, 255),
        "High":   (0, 0, 255)
    }.get(risk, (255, 255, 255))


# ───────────────── DETECTION LOOP ─────────────────

def _detection_loop(mode, video_file, stop):

    detector = PersonDetector("yolov8n.pt", confidence=0.4)
    tracker  = SORTTracker(max_age=90, min_hits=1)

    from detection.tracker import KalmanBoxTracker

    zone   = ZoneManager()
    loiter = LoiterTracker(threshold=30)

    risk_priority        = {"Low": 0, "Medium": 1, "High": 2}
    _last_risk           = {}
    _last_loiter_bracket = {}
    _seen_pids           = set()

    # ── Open video source ──────────────────────────────────────
    if mode == "live":
        cap = cv2.VideoCapture(0)
        if not cap.isOpened():
            print("[Detection] Webcam 0 not found, trying index 1...")
            cap = cv2.VideoCapture(1)
        if not cap.isOpened():
            print("[Detection] ERROR: No webcam found.")
            return
        print("[Detection] LIVE MODE: Webcam opened.")
    else:
        base_dir  = os.path.dirname(os.path.abspath(__file__))
        demo_path = os.path.join(base_dir, "videos", video_file)
        if not os.path.exists(demo_path):
            print("[Detection] ERROR: Video not found:", demo_path)
            vdir = os.path.join(base_dir, "videos")
            if os.path.isdir(vdir):
                print("[Detection] Available:")
                for f in os.listdir(vdir):
                    print("  -", f)
            return
        cap = cv2.VideoCapture(demo_path)
        print("[Detection] DEMO MODE: Playing →", video_file)

    print("-" * 60)
    print("  PID | IN_ZONE | LOITER | SCORE | RISK | NIGHT")
    print("-" * 60)

    # ── Frame loop ──────────────────────────────────────────────
    while not stop.is_set():

        ret, frame = cap.read()
        if not ret:
            if mode == "demo":
                cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                continue
            time.sleep(0.1)
            continue

        frame  = cv2.resize(frame, (640, 480))
        dets   = detector.detect(frame)
        tracks = tracker.update(dets)

        active_ids    = set()
        frame_threats = []
        now_str       = datetime.datetime.now().isoformat(timespec="seconds")

        for trk in tracks:
            x1, y1, x2, y2, pid = trk
            pid  = int(pid)
            bbox = [x1, y1, x2, y2]
            active_ids.add(pid)

            if pid not in _seen_pids:
                _seen_pids.add(pid)
                _last_risk[pid]           = "Low"
                _last_loiter_bracket[pid] = 0
                print("\n[NEW PERSON] P{} entered the scene".format(pid))

            # Zone check
            in_zone = zone.is_inside(bbox, frame)
            if in_zone:
                loiter.person_entered(pid)
            else:
                loiter.person_exited(pid)

            ls = loiter.get_loiter_time(pid) if in_zone else 0.0

            # Threat score
            score, risk, expl = compute_threat(True, in_zone, ls)

            # Get night status from threat engine
            import detection.threat_engine as te
            night_str = "YES(+25)" if te.is_night_time() else "NO"

            frame_threats.append({
                "person_id":      pid,
                "bbox":           [int(x1), int(y1), int(x2), int(y2)],
                "in_zone":        in_zone,
                "loiter_seconds": round(ls, 1),
                "threat_score":   score,
                "risk_level":     risk,
                "explanation":    expl
            })

            # Smart alert — only on escalation or new loiter bracket
            prev_risk      = _last_risk.get(pid, "Low")
            loiter_bracket = int(ls // 30) * 30
            prev_bracket   = _last_loiter_bracket.get(pid, 0)

            risk_went_up       = risk_priority[risk] > risk_priority[prev_risk]
            new_loiter_bracket = (loiter_bracket >= 30 and
                                  loiter_bracket > prev_bracket)

            if risk_went_up or new_loiter_bracket:
                insert_alert(now_str, pid, zone.name, ls, score, risk, expl)
                print("\n[ALERT TRIGGERED]")
                print("  Person ID   : P{}".format(pid))
                print("  In Zone     : {}".format(in_zone))
                print("  Loiter Time : {:.1f} sec".format(ls))
                print("  Threat Score: {}".format(score))
                print("  Risk Level  : {}".format(risk))
                print("  Night Time  : {}".format(night_str))
                print("  Explanation : {}".format(expl))
                print("-" * 60)

            # Always update state every frame
            _last_risk[pid] = risk
            if loiter_bracket > prev_bracket:
                _last_loiter_bracket[pid] = loiter_bracket

            # Draw box
            col = _risk_colour(risk)
            cv2.rectangle(frame,
                          (int(x1), int(y1)), (int(x2), int(y2)), col, 2)
            cv2.putText(frame,
                        "P{} {} ({})".format(pid, risk, score),
                        (int(x1), int(y1) - 8),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.55, col, 2)

            if in_zone and ls > 0:
                cv2.putText(frame,
                            "Loiter: {:.0f}s".format(ls),
                            (int(x1), int(y2) + 18),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.45, col, 1)

        loiter.cleanup_absent(active_ids)
        zone.draw(frame)

        # HUD
        import detection.threat_engine as te
        night_label = "NIGHT" if te.is_night_time() else "DAY"
        hud = "Mode:{}  People:{}  {}  [{}]".format(
            mode.upper(), len(tracks),
            datetime.datetime.now().strftime("%H:%M:%S"),
            night_label)
        cv2.putText(frame, hud, (10, 28),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.65, (0, 255, 255), 2)

        if mode == "demo":
            cv2.putText(frame, "FILE: " + video_file, (10, 52),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.45, (100, 200, 255), 1)
        else:
            cv2.putText(frame, "WEBCAM LIVE", (10, 52),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.45, (0, 220, 100), 1)

        with _lock:
            _current_status["mode"]           = mode
            _current_status["active_persons"] = len(tracks)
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
    print("[Detection] Stopped. Mode:", mode)
    print("[Detection] Unique persons seen this session:", len(_seen_pids))


def start_detection(mode, video_file="demo1.mp4"):
    global _detection_thread, _stop_event, _mode, _video_file

    _mode       = mode
    _video_file = video_file
    _stop_event = threading.Event()

    # Sync night mode before starting thread
    _sync_night_mode(mode)

    _detection_thread = threading.Thread(
        target=_detection_loop,
        args=(mode, video_file, _stop_event),
        daemon=True
    )
    _detection_thread.start()
    print("[App] Started → Mode:{} | Video:{}".format(mode, video_file))


if __name__ == "__main__":

    parser = argparse.ArgumentParser(description="ThreatSense AI-DVR")
    parser.add_argument("--mode",  choices=["live", "demo"], default="demo")
    parser.add_argument("--video", default="demo1.mp4",
                        help="Starting video. Frontend can switch later.")
    parser.add_argument("--host",  default="0.0.0.0")
    parser.add_argument("--port",  type=int, default=5000)
    args = parser.parse_args()

    print("=" * 60)
    print("  ThreatSense AI-DVR")
    print("  Mode  :", args.mode.upper())
    if args.mode == "demo":
        print("  Video :", args.video)
        print("  Night : AUTO FORCED ON (demo videos are night footage)")
    else:
        print("  Video : WEBCAM (index 0)")
        print("  Night : REAL CLOCK")
    print("  API   : http://127.0.0.1:{}".format(args.port))
    print("=" * 60)

    init_db()
    start_detection(args.mode, args.video)
    app.run(host=args.host, port=args.port, debug=False, use_reloader=False)