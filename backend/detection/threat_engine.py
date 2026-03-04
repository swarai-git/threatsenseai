import datetime

SCORE_HUMAN      = 10
SCORE_NIGHT      = 25
SCORE_ZONE_ENTRY = 40
SCORE_LOITERING  = 20

RISK_LOW    = "Low"
RISK_MEDIUM = "Medium"
RISK_HIGH   = "High"

# Set automatically by app.py based on mode
# "live" → uses real clock
# "demo" → forced True (demo videos are night footage)
CURRENT_MODE = "live"


def is_night_time():
    # Demo mode: always night because demo videos are recorded at night
    if CURRENT_MODE == "demo":
        return True

    # Live mode: use real system clock
    hour = datetime.datetime.now().hour
    return hour >= 22 or hour < 6


def compute_threat(person_detected, in_zone, loiter_seconds, override_night=None):
    score   = 0
    reasons = []

    if person_detected:
        score += SCORE_HUMAN
        reasons.append(("Human Detected", SCORE_HUMAN))

    night = is_night_time() if override_night is None else override_night
    if night:
        score += SCORE_NIGHT
        reasons.append(("Night Time", SCORE_NIGHT))

    if in_zone:
        score += SCORE_ZONE_ENTRY
        reasons.append(("Restricted Zone Entry", SCORE_ZONE_ENTRY))

    if loiter_seconds >= 30:
        score += SCORE_LOITERING
        reasons.append(("Loitering " + str(int(loiter_seconds)) + " sec", SCORE_LOITERING))

    if score <= 30:
        risk = RISK_LOW
    elif score <= 70:
        risk = RISK_MEDIUM
    else:
        risk = RISK_HIGH

    return score, risk, _build_explanation(risk, reasons, score)


def _build_explanation(risk, reasons, score):
    if not reasons:
        return "No threat detected."
    parts = ", ".join(name + " (+" + str(pts) + ")" for name, pts in reasons)
    return risk + " Risk Alert: " + parts + ". Total Score: " + str(score) + "."