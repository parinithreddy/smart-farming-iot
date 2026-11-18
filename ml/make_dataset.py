"""Build the training dataset: one row every 5 minutes.

Two sources:
  python ml/make_dataset.py              -> generate a recording session (default 45 days)
  python ml/make_dataset.py --from-db    -> export what the real ESP32 stored in backend/data/farm.db

Columns: ts, hour (local time of day), soil_moisture, temperature, humidity, irrigation_event, rain_event, is_anomaly
`irrigation_event` / `rain_event` mark the readings right after water was added,
`is_anomaly` marks faulty sensor readings (used to evaluate the anomaly detector).
"""
import argparse
import math
import random
import sqlite3
import time
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "ml" / "data" / "recorded_readings.csv"
STEP = 300  # seconds


def generate(days: int, seed: int) -> pd.DataFrame:
    rng = random.Random(seed)
    start = time.time() - days * 86400
    start -= start % 86400  # begin at midnight UTC for tidy days
    moisture = 55.0
    rows = []
    pending_irrigation = None  # (time the farmer will water, amount)

    for day in range(days):
        # Every day is a bit different: hot/mild days, cloudy days, occasional rain.
        base_t = rng.uniform(23, 30)
        amp_t = rng.uniform(4, 9)
        hum_shift = rng.uniform(-10, 10)
        soil_factor = rng.uniform(0.8, 1.25)
        rain_at = rng.uniform(0, 24) if rng.random() < 0.12 else None
        rain_done = False

        for k in range(86400 // STEP):
            ts = start + day * 86400 + k * STEP
            hour = k * STEP / 3600
            temp = base_t + amp_t * math.sin(2 * math.pi * (hour - 9) / 24) + rng.gauss(0, 0.4)
            hum = 65 + hum_shift - 1.6 * (temp - base_t) + rng.gauss(0, 1.5)
            if rain_at is not None and abs(hour - rain_at) < 3:
                hum += 15
            hum = max(15, min(98, hum))

            dry = max(0.2, 1.2 + 0.09 * (temp - 25) + 0.025 * (60 - hum)) * soil_factor
            moisture -= dry * STEP / 3600

            irrigation = rain = 0
            if rain_at is not None and not rain_done and hour >= rain_at:
                moisture += rng.uniform(12, 25)
                rain, rain_done = 1, True

            # Farmer waters when the soil looks dry, at a slightly random threshold and delay.
            if pending_irrigation is None and moisture < rng.uniform(28, 38):
                pending_irrigation = (ts + rng.uniform(0, 90) * 60, rng.uniform(20, 35))
            if pending_irrigation and ts >= pending_irrigation[0]:
                moisture += pending_irrigation[1]
                irrigation, pending_irrigation = 1, None

            moisture = max(5, min(92, moisture))
            reading = moisture + rng.gauss(0, 0.4)
            anomaly = 0
            if rng.random() < 0.006:  # faulty sensor reading
                reading = 0.0 if rng.random() < 0.5 else min(100, reading + rng.uniform(25, 45))
                anomaly = 1

            rows.append({
                "ts": ts, "hour": round(hour, 3), "soil_moisture": round(reading, 1), "temperature": round(temp, 1),
                "humidity": round(hum, 1), "irrigation_event": irrigation, "rain_event": rain,
                "is_anomaly": anomaly,
            })
    return pd.DataFrame(rows)


def from_db() -> pd.DataFrame:
    """Real hardware data, resampled to 5 minutes. Irrigation events come from the pump log."""
    conn = sqlite3.connect(ROOT / "backend" / "data" / "farm.db")
    r = pd.read_sql("SELECT ts, soil_moisture, temperature, humidity FROM readings ORDER BY ts", conn)
    p = pd.read_sql("SELECT ts_start FROM pump_events", conn)
    conn.close()
    r["bucket"] = (r["ts"] // STEP) * STEP
    df = r.groupby("bucket").mean(numeric_only=True).reset_index(drop=True)
    df["ts"] = df["ts"].round()
    df["hour"] = df["ts"].apply(lambda t: time.localtime(t).tm_hour + time.localtime(t).tm_min / 60)
    starts = set((p["ts_start"] // STEP) * STEP + STEP)
    df["irrigation_event"] = ((df["ts"] // STEP) * STEP).isin(starts).astype(int)
    df["rain_event"] = (df["soil_moisture"].diff() > 10).astype(int) & (1 - df["irrigation_event"])
    df["is_anomaly"] = 0
    return df


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--days", type=int, default=45)
    p.add_argument("--seed", type=int, default=7)
    p.add_argument("--from-db", action="store_true")
    a = p.parse_args()
    df = from_db() if a.from_db else generate(a.days, a.seed)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(OUT, index=False)
    print(f"Saved {len(df)} readings ({len(df) * STEP / 86400:.1f} days) to {OUT.relative_to(ROOT)}")
    print(f"  irrigation events: {df.irrigation_event.sum()}, rain events: {df.rain_event.sum()}, "
          f"faulty readings: {df.is_anomaly.sum()}")


if __name__ == "__main__":
    main()
