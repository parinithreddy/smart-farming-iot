"""Feature engineering shared by training (ml/train.py) and the live backend.

Keeping this in one place guarantees the model sees the same features in
training and in production.
"""
import math

CLASSIFIER_FEATURES = ["soil_moisture", "temperature", "humidity", "vpd", "hour_sin", "hour_cos", "moisture_min"]
FORECAST_FEATURES = ["soil_moisture", "temperature", "humidity", "vpd", "hour_sin", "hour_cos"]
ANOMALY_FEATURES = ["soil_moisture", "temperature", "humidity", "vpd"]

PREDICTION_HORIZON_HOURS = 3   # classifier answers: "will the soil be dry within 3 hours?"
FORECAST_HOURS = [1, 2, 3, 4, 5, 6]
JUMP_THRESHOLD = 15.0          # % change between consecutive readings treated as a sensor fault


def vpd_kpa(temperature: float, humidity: float) -> float:
    """Vapour pressure deficit (kPa): how strongly the air pulls water out of soil and leaves."""
    es = 0.6108 * math.exp(17.27 * temperature / (temperature + 237.3))
    return es * (1 - humidity / 100)


def hour_cyclic(hour: float) -> tuple[float, float]:
    """Encode the hour of day so that 23:00 and 00:00 are close together."""
    angle = 2 * math.pi * hour / 24
    return math.sin(angle), math.cos(angle)


def feature_row(soil_moisture, temperature, humidity, hour, moisture_min=None) -> dict:
    hs, hc = hour_cyclic(hour)
    row = {
        "soil_moisture": soil_moisture,
        "temperature": temperature,
        "humidity": humidity,
        "vpd": vpd_kpa(temperature, humidity),
        "hour_sin": hs,
        "hour_cos": hc,
    }
    if moisture_min is not None:
        row["moisture_min"] = moisture_min
    return row
