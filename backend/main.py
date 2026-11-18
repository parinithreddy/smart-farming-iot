"""Smart Farming backend (FastAPI).

Run from the backend folder:
    .venv\\Scripts\\python -m uvicorn main:app --reload --port 8000

The ESP32 (or simulator/simulator.py for now) sends readings to POST /api/readings
and gets the pump command back in the same response.
"""
import csv
import io
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Literal, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

import ml_runtime
from database import db, get_settings, init_db, now, set_setting
from recommender import recommend

@asynccontextmanager
async def lifespan(_app):
    init_db()
    yield


app = FastAPI(title="Smart Farming IoT API", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],  # React dev server
    allow_methods=["*"],
    allow_headers=["*"],
)

DEVICE_OFFLINE_AFTER_S = 30
RANGES = {"1h": 3600, "6h": 6 * 3600, "24h": 86400, "7d": 7 * 86400, "30d": 30 * 86400}
RangeName = Literal["1h", "6h", "24h", "7d", "30d"]


# ---------- models ----------

class ReadingIn(BaseModel):
    soil_moisture: float = Field(ge=0, le=100, description="Soil moisture in %")
    temperature: float = Field(ge=-20, le=70, description="Air temperature in °C")
    humidity: float = Field(ge=0, le=100, description="Relative humidity in %")
    device_id: str = "esp32-01"
    ts: Optional[float] = Field(None, description="Unix time; only used by the simulator's backfill")


class PumpIn(BaseModel):
    action: Literal["on", "off"]
    duration_minutes: float = Field(5, gt=0, le=30)


class SettingsIn(BaseModel):
    mode: Optional[Literal["auto", "manual"]] = None
    crop: Optional[str] = None
    moisture_min: Optional[float] = Field(None, ge=0, le=100)
    moisture_target: Optional[float] = Field(None, ge=0, le=100)


# ---------- pump helpers ----------

def _pump_status(conn) -> dict:
    s = get_settings(conn)
    on = s["pump_on"] == "1"
    trigger = None
    if on and s["pump_event_id"]:
        row = conn.execute("SELECT trigger FROM pump_events WHERE id = ?", (s["pump_event_id"],)).fetchone()
        trigger = row["trigger"] if row else None
    until = float(s["pump_until"] or 0)
    return {
        "pump": "on" if on else "off",
        "mode": s["mode"],
        "trigger": trigger,
        "seconds_left": max(0, round(until - now())) if on else 0,
    }


def _start_pump(conn, seconds: float, trigger: str, reason: str):
    t = now()
    cur = conn.execute(
        "INSERT INTO pump_events(ts_start, planned_seconds, trigger, reason) VALUES (?, ?, ?, ?)",
        (t, seconds, trigger, reason),
    )
    set_setting(conn, "pump_on", 1)
    set_setting(conn, "pump_until", t + seconds)
    set_setting(conn, "pump_event_id", cur.lastrowid)


def _stop_pump(conn):
    s = get_settings(conn)
    if s["pump_event_id"]:
        conn.execute("UPDATE pump_events SET ts_end = ? WHERE id = ? AND ts_end IS NULL",
                     (now(), s["pump_event_id"]))
    set_setting(conn, "pump_on", 0)
    set_setting(conn, "pump_until", 0)
    set_setting(conn, "pump_event_id", "")


def _refresh_pump(conn):
    """Stop the pump once its planned run time is over."""
    s = get_settings(conn)
    if s["pump_on"] == "1" and now() >= float(s["pump_until"] or 0):
        _stop_pump(conn)


def _latest_reading(conn):
    return conn.execute("SELECT * FROM readings ORDER BY ts DESC LIMIT 1").fetchone()


# ---------- routes ----------

@app.get("/api/health")
def health():
    return {"ok": True}


@app.post("/api/readings")
def add_reading(r: ReadingIn):
    """Called by the ESP32 every few seconds. Returns the pump command to apply."""
    ts = r.ts if r.ts is not None else now()
    with db() as conn:
        conn.execute(
            "INSERT INTO readings(ts, device_id, soil_moisture, temperature, humidity) VALUES (?, ?, ?, ?, ?)",
            (ts, r.device_id, r.soil_moisture, r.temperature, r.humidity),
        )
        if r.ts is not None:  # historical backfill: store only, don't drive the pump
            return {"stored": True}

        _refresh_pump(conn)
        settings = get_settings(conn)
        rec = recommend(r.soil_moisture, r.temperature, r.humidity, settings)
        status = _pump_status(conn)

        # Don't let a faulty sensor value (e.g. a sudden 0%) switch the pump on.
        previous = [row["soil_moisture"] for row in conn.execute(
            "SELECT soil_moisture FROM readings WHERE ts < ? ORDER BY ts DESC LIMIT 5", (ts,))]
        recently_watered = status["pump"] == "on" or conn.execute(
            "SELECT 1 FROM pump_events WHERE ts_end > ?", (ts - 600,)).fetchone()
        rising = bool(previous) and r.soil_moisture > previous[0]
        suspect = ml_runtime.is_jump(r.soil_moisture, previous[::-1]) and not (recently_watered and rising)
        if suspect:
            rec = {**rec, "irrigate": False, "duration_minutes": 0,
                   "reason": "Reading looks faulty (sudden jump). Ignored for pump control."}

        if settings["mode"] == "auto" and not suspect:
            if status["pump"] == "off" and rec["irrigate"]:
                _start_pump(conn, rec["duration_minutes"] * 60, "ai", rec["reason"])
            elif (status["pump"] == "on" and status["trigger"] == "ai"
                  and r.soil_moisture >= float(settings["moisture_target"])):
                _stop_pump(conn)  # target reached early

        return {"stored": True, **_pump_status(conn), "recommendation": rec}


@app.get("/api/readings/latest")
def latest():
    with db() as conn:
        row = _latest_reading(conn)
        if not row:
            return {"reading": None, "online": False, "last_seen_seconds": None}
        age = now() - row["ts"]
        return {"reading": dict(row), "online": age < DEVICE_OFFLINE_AFTER_S, "last_seen_seconds": round(age)}


@app.get("/api/readings")
def readings(range: RangeName = "24h", points: int = Query(300, ge=10, le=2000)):
    """History for charts, averaged into at most `points` buckets."""
    span = RANGES[range]
    bucket = max(1.0, span / points)
    with db() as conn:
        rows = conn.execute(
            """
            SELECT CAST(ts / ? AS INTEGER) * ? AS ts,
                   ROUND(AVG(soil_moisture), 1) AS soil_moisture,
                   ROUND(AVG(temperature), 1) AS temperature,
                   ROUND(AVG(humidity), 1) AS humidity
            FROM readings WHERE ts >= ?
            GROUP BY CAST(ts / ? AS INTEGER) ORDER BY ts
            """,
            (bucket, bucket, now() - span, bucket),
        ).fetchall()
    return {"range": range, "bucket_seconds": bucket, "data": [dict(r) for r in rows]}


@app.get("/api/readings/export.csv")
def export_csv(range: RangeName = "7d"):
    with db() as conn:
        rows = conn.execute(
            "SELECT ts, device_id, soil_moisture, temperature, humidity FROM readings WHERE ts >= ? ORDER BY ts",
            (now() - RANGES[range],),
        ).fetchall()
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["timestamp", "device_id", "soil_moisture", "temperature", "humidity"])
    for r in rows:
        w.writerow([datetime.fromtimestamp(r["ts"]).isoformat(timespec="seconds"),
                    r["device_id"], r["soil_moisture"], r["temperature"], r["humidity"]])
    buf.seek(0)
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": f"attachment; filename=readings_{range}.csv"})


@app.get("/api/recommendation")
def get_recommendation():
    with db() as conn:
        row = _latest_reading(conn)
        if not row:
            raise HTTPException(404, "No sensor readings yet")
        return recommend(row["soil_moisture"], row["temperature"], row["humidity"], get_settings(conn))


@app.get("/api/model/metrics")
def model_metrics():
    m = ml_runtime.metrics()
    if not m:
        raise HTTPException(404, "Models not trained yet. Run ml/make_dataset.py and ml/train.py")
    return m


@app.get("/api/forecast")
def get_forecast():
    """Soil moisture for the next 6 hours if the field is not watered."""
    with db() as conn:
        row = _latest_reading(conn)
        settings = get_settings(conn)
    if not row:
        raise HTTPException(404, "No sensor readings yet")
    lt = datetime.fromtimestamp(row["ts"])
    points = ml_runtime.forecast(row["soil_moisture"], row["temperature"], row["humidity"], lt.hour + lt.minute / 60)
    if points is None:
        raise HTTPException(404, "Forecast model not trained yet")
    for p in points:
        p["ts"] = row["ts"] + p["hours"] * 3600
    dry_at = next((p["hours"] for p in points if p["soil_moisture"] < float(settings["moisture_min"])), None)
    return {"now": {"ts": row["ts"], "soil_moisture": row["soil_moisture"]}, "points": points,
            "moisture_min": float(settings["moisture_min"]), "dry_in_hours": dry_at}


@app.get("/api/anomalies")
def anomalies(limit: int = Query(500, ge=10, le=5000)):
    """Check the most recent `limit` readings for faulty sensor values."""
    with db() as conn:
        rows = [dict(r) for r in conn.execute(
            "SELECT id, ts, soil_moisture, temperature, humidity FROM readings ORDER BY ts DESC LIMIT ?", (limit,))]
        rows.reverse()
        since = rows[0]["ts"] if rows else now()
        watering = [(e["ts_start"], e["ts_end"] or now()) for e in conn.execute(
            "SELECT ts_start, ts_end FROM pump_events WHERE ts_end IS NULL OR ts_end >= ?", (since - 600,))]
    found = ml_runtime.find_anomalies(rows, watering)
    return {"checked": len(rows), "anomalies": found[::-1]}


@app.get("/api/pump")
def pump_status():
    with db() as conn:
        _refresh_pump(conn)
        return _pump_status(conn)


@app.get("/api/pump/command")
def pump_command():
    """For the ESP32 if it wants to poll the pump state separately."""
    return pump_status()


@app.post("/api/pump")
def pump_control(p: PumpIn):
    with db() as conn:
        _refresh_pump(conn)
        if p.action == "on":
            if get_settings(conn)["pump_on"] == "1":
                _stop_pump(conn)  # restart with the new duration
            _start_pump(conn, p.duration_minutes * 60, "manual", "Started from dashboard")
        else:
            _stop_pump(conn)
        return _pump_status(conn)


@app.get("/api/pump/log")
def pump_log(limit: int = Query(50, ge=1, le=500)):
    with db() as conn:
        rows = conn.execute("SELECT * FROM pump_events ORDER BY ts_start DESC LIMIT ?", (limit,)).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["duration_seconds"] = round((r["ts_end"] or now()) - r["ts_start"])
        d["running"] = r["ts_end"] is None
        out.append(d)
    return out


@app.get("/api/settings")
def read_settings():
    with db() as conn:
        s = get_settings(conn)
    return {"mode": s["mode"], "crop": s["crop"],
            "moisture_min": float(s["moisture_min"]), "moisture_target": float(s["moisture_target"])}


@app.put("/api/settings")
def update_settings(body: SettingsIn):
    with db() as conn:
        for k, v in body.model_dump(exclude_none=True).items():
            set_setting(conn, k, v)
    return read_settings()
