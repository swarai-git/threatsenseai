# ThreatSense AI-DVR

AI-powered surveillance threat detection: YOLOv8 person detection + SORT tracking + zone monitoring + Flask API.

## Quick Start

```bash
python -m venv venv && source venv/bin/activate
pip install -r backend/requirements.txt

# Demo mode (loops demo.mp4)
cd backend && python app.py --mode demo

# Live mode (webcam)
cd backend && python app.py --mode live
```

Press Q in the OpenCV window to quit.

## REST API

| Endpoint        | Method | Description                           |
|-----------------|--------|---------------------------------------|
| /alerts         | GET    | All DB alerts (newest first)          |
| /current_status | GET    | Live per-person threat snapshot       |
| /set_mode       | POST   | Body: {"mode":"live"} or {"mode":"demo"} |

## Threat Scoring

| Factor                  | Points |
|-------------------------|--------|
| Human detected          | +10    |
| After 22:00 night rule  | +25    |
| Restricted zone entry   | +40    |
| Loitering > 30 sec      | +20    |

Risk levels: Low (0-30) | Medium (31-70) | High (71+)

## Customise the Restricted Zone

Edit detection/zone_manager.py:
  ZONE_X1/Y1/X2/Y2 = pixel coordinates for your scene
  ZONE_NAME = descriptive label shown on screen

## Performance

Tested on Ryzen 5 / 8 GB RAM / CPU only.
Uses yolov8n.pt (nano) for real-time speed (~10-15 FPS).
