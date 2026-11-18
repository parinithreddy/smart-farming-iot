"""Loads the trained models from backend/models and runs them on live data.

If the models haven't been trained yet, `available()` is False and the backend
falls back to the rule-based recommender. Models are reloaded automatically
when ml/train.py writes new files.
"""
import json
import statistics
from pathlib import Path

import joblib
import pandas as pd

from ml_features import FORECAST_HOURS, JUMP_THRESHOLD, feature_row

MODELS = Path(__file__).parent / "models"
_cache: dict = {}


def _load(name: str):
    path = MODELS / name
    if not path.exists():
        return None
    mtime = path.stat().st_mtime
    hit = _cache.get(name)
    if hit and hit[0] == mtime:
        return hit[1]
    obj = json.loads(path.read_text()) if name.endswith(".json") else joblib.load(path)
    _cache[name] = (mtime, obj)
    return obj


def available() -> bool:
    return (MODELS / "irrigation_classifier.joblib").exists()


def metrics():
    return _load("metrics.json")


def dry_probability(soil, temp, hum, hour, moisture_min) -> tuple[float, str]:
    """Probability that the soil drops below `moisture_min` within the prediction horizon."""
    clf = _load("irrigation_classifier.joblib")
    X = pd.DataFrame([feature_row(soil, temp, hum, hour, moisture_min)])[clf["features"]]
    return float(clf["model"].predict_proba(X)[0, 1]), clf["name"]


def forecast(soil, temp, hum, hour) -> list[dict] | None:
    """Predicted soil moisture 1..6 hours ahead if no water is added."""
    fc = _load("forecast_models.joblib")
    if not fc:
        return None
    X = pd.DataFrame([feature_row(soil, temp, hum, hour)])[fc["features"]]
    out = []
    for h in FORECAST_HOURS:
        change = float(fc["models"][h].predict(X)[0])
        out.append({"hours": h, "soil_moisture": round(max(0.0, min(100.0, soil + change)), 1)})
    return out


def is_jump(value: float, previous: list[float]) -> bool:
    """Sudden change vs the median of the previous few readings = likely sensor fault."""
    return bool(previous) and abs(value - statistics.median(previous[-5:])) > JUMP_THRESHOLD


def find_anomalies(rows: list[dict], watering: list[tuple[float, float]]) -> list[dict]:
    """rows: readings in time order. watering: (start, end) of pump runs, which legitimately raise moisture."""
    an = _load("anomaly_model.joblib")
    if not rows:
        return []
    iso_flags = [False] * len(rows)
    if an:
        X = pd.DataFrame([feature_row(r["soil_moisture"], r["temperature"], r["humidity"], 12) for r in rows])
        iso_flags = list(an["model"].predict(X[an["features"]]) == -1)

    out, history = [], []
    for i, (r, iso) in enumerate(zip(rows, iso_flags)):
        near_watering = any(s - 30 <= r["ts"] <= e + 600 for s, e in watering)
        jump = is_jump(r["soil_moisture"], history)
        if jump and near_watering and r["soil_moisture"] > statistics.median(history[-5:]):
            jump = False  # watering legitimately raises moisture; a drop is still a fault
        if jump and r["soil_moisture"] > 0:
            # A fault is a spike that goes away again. If the next readings stay at the new
            # level, the field really got wetter (rain, hand watering) - not a fault.
            after = [x["soil_moisture"] for x in rows[i + 1:i + 4]]
            if after and not is_jump(r["soil_moisture"], after):
                jump = False
        if jump or iso:
            prev = statistics.median(history[-5:]) if history else None
            if jump and r["soil_moisture"] == 0:
                reason = "Sensor reads 0% (disconnected or faulty)"
            elif jump:
                reason = f"Sudden jump from ~{prev:.0f}% to {r['soil_moisture']:.0f}%"
            else:
                reason = "Unusual combination of readings (Isolation Forest)"
            out.append({**r, "reason": reason, "detector": "jump rule" if jump else "Isolation Forest"})
        else:
            history.append(r["soil_moisture"])  # keep faulty values out of the baseline
    return out
