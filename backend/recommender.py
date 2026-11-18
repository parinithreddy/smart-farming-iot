"""Irrigation recommendation.

Uses the trained ML classifier when backend/models exists (run ml/train.py),
otherwise falls back to simple rules. The rest of the app only depends on
the dict returned by `recommend()`.
"""
from datetime import datetime

import ml_runtime
from ml_features import PREDICTION_HORIZON_HOURS


def _duration(soil_moisture: float, target: float) -> float:
    """Minutes of pumping to bring the soil up to the target (calibrated for the demo pump)."""
    return round(min(15.0, max(2.0, (target - soil_moisture) * 0.35)), 1)


def recommend(soil_moisture: float, temperature: float, humidity: float, settings: dict,
              hour: float | None = None) -> dict:
    moisture_min = float(settings.get("moisture_min", 35))
    target = float(settings.get("moisture_target", 60))
    if hour is None:
        now = datetime.now()
        hour = now.hour + now.minute / 60

    if ml_runtime.available():
        p, model_name = ml_runtime.dry_probability(soil_moisture, temperature, humidity, hour, moisture_min)
        already_dry = soil_moisture < moisture_min
        irrigate = (p >= 0.5 or already_dry) and soil_moisture < target
        if already_dry:
            reason = f"Soil moisture {soil_moisture:.0f}% is already below the {moisture_min:.0f}% dry threshold"
        elif irrigate:
            reason = (f"Model predicts soil will fall below {moisture_min:.0f}% within "
                      f"{PREDICTION_HORIZON_HOURS} h at {temperature:.0f}°C / {humidity:.0f}% humidity")
        else:
            reason = f"Model predicts soil stays above {moisture_min:.0f}% for the next {PREDICTION_HORIZON_HOURS} h"
        return {
            "irrigate": irrigate,
            "duration_minutes": _duration(soil_moisture, target) if irrigate else 0,
            "confidence": round(max(p, 1 - p), 2),
            "dry_probability": round(p, 3),
            "reason": reason,
            "source": model_name,
        }

    # ---- rule-based fallback ----
    heat_stress = max(0.0, temperature - 30) * 0.8 + max(0.0, 40 - humidity) * 0.2
    effective_min = moisture_min + heat_stress
    gap = abs(soil_moisture - effective_min)
    confidence = round(min(0.99, 0.6 + gap / 40), 2)
    if soil_moisture < effective_min:
        reason = f"Soil moisture {soil_moisture:.0f}% is below {effective_min:.0f}%"
        if heat_stress > 0:
            reason += f" (raised from {moisture_min:.0f}% because of heat/dry air)"
        return {"irrigate": True, "duration_minutes": _duration(soil_moisture, target),
                "confidence": confidence, "reason": reason, "source": "rules"}
    return {"irrigate": False, "duration_minutes": 0, "confidence": confidence,
            "reason": f"Soil moisture {soil_moisture:.0f}% is adequate (threshold {effective_min:.0f}%)",
            "source": "rules"}
