"""Fake ESP32: sends soil moisture / temperature / humidity to the backend.

It behaves like the real device will: POST a reading every few seconds and
switch its (virtual) pump on/off according to the reply. When the real ESP32
is ready, stop this script and the website keeps working unchanged.

Examples (run from the SmartFarming folder):
    backend\\.venv\\Scripts\\python simulator\\simulator.py
    backend\\.venv\\Scripts\\python simulator\\simulator.py --backfill-hours 72
    backend\\.venv\\Scripts\\python simulator\\simulator.py --speed 1200 --anomalies
"""
import argparse
import math
import random
import time

import requests


def weather(sim_hour: float) -> tuple[float, float]:
    """Daily cycle: warmest around 15:00, humidity moves the opposite way."""
    temp = 27 + 7 * math.sin(2 * math.pi * (sim_hour - 9) / 24) + random.gauss(0, 0.4)
    hum = 65 - 1.6 * (temp - 27) + random.gauss(0, 1.5)
    return round(temp, 1), round(max(15, min(98, hum)), 1)


def drying_per_hour(temp: float, hum: float) -> float:
    """How many % of soil moisture are lost per simulated hour."""
    return max(0.3, 1.2 + 0.09 * (temp - 25) + 0.025 * (60 - hum))


def hour_of(ts: float) -> float:
    lt = time.localtime(ts)
    return lt.tm_hour + lt.tm_min / 60 + lt.tm_sec / 3600


def backfill(api: str, hours: float, device: str) -> float:
    """Create realistic history for the charts (one reading every 5 minutes)."""
    step = 300
    t = time.time() - hours * 3600
    moisture = random.uniform(50, 65)
    n = 0
    session = requests.Session()
    print(f"Backfilling {hours:g} hours of history...")
    while t < time.time() - step:
        temp, hum = weather(hour_of(t))
        moisture -= drying_per_hour(temp, hum) * step / 3600
        if moisture < 35:                # a past irrigation
            moisture = random.uniform(62, 70)
        reading = {"soil_moisture": round(moisture + random.gauss(0, 0.3), 1),
                   "temperature": temp, "humidity": hum, "device_id": device, "ts": t}
        session.post(f"{api}/api/readings", json=reading, timeout=5).raise_for_status()
        t += step
        n += 1
    print(f"  stored {n} historical readings")
    return moisture


def main():
    p = argparse.ArgumentParser(description="Smart Farming sensor simulator")
    p.add_argument("--api", default="http://127.0.0.1:8000")
    p.add_argument("--interval", type=float, default=5, help="real seconds between readings")
    p.add_argument("--speed", type=float, default=600,
                   help="how much faster simulated time runs (600 = 1 real second is 10 minutes)")
    p.add_argument("--pump-rate", type=float, default=1.0, help="moisture %% added per real second of pumping")
    p.add_argument("--start-moisture", type=float, default=None)
    p.add_argument("--backfill-hours", type=float, default=0, help="first create this many hours of history")
    p.add_argument("--anomalies", action="store_true", help="sometimes send faulty readings")
    p.add_argument("--device", default="esp32-01")
    args = p.parse_args()

    try:
        requests.get(f"{args.api}/api/health", timeout=3).raise_for_status()
    except requests.RequestException:
        raise SystemExit(f"Backend not reachable at {args.api}. Start it first (see README).")

    moisture = random.uniform(45, 60)
    if args.backfill_hours > 0:
        moisture = backfill(args.api, args.backfill_hours, args.device)
    if args.start_moisture is not None:
        moisture = args.start_moisture

    sim_clock = time.time()
    pump_on = False
    print(f"Sending a reading every {args.interval:g}s (time x{args.speed:g}). Ctrl+C to stop.")
    while True:
        sim_clock += args.interval * args.speed
        temp, hum = weather(hour_of(sim_clock))
        moisture -= drying_per_hour(temp, hum) * args.interval * args.speed / 3600
        if pump_on:
            moisture += args.pump_rate * args.interval
        moisture = max(5.0, min(95.0, moisture))

        sent = round(moisture + random.gauss(0, 0.4), 1)
        tag = ""
        if args.anomalies and random.random() < 0.03:
            sent, tag = random.choice([(0.0, "  << fault: sensor reads 0"),
                                       (min(100.0, sent + 35), "  << fault: sudden spike")])

        reading = {"soil_moisture": sent, "temperature": temp, "humidity": hum, "device_id": args.device}
        try:
            reply = requests.post(f"{args.api}/api/readings", json=reading, timeout=5).json()
            pump_on = reply.get("pump") == "on"
            rec = reply.get("recommendation", {})
            print(f"{time.strftime('%H:%M:%S', time.localtime(sim_clock))} sim | "
                  f"moisture {sent:5.1f}%  temp {temp:4.1f}°C  hum {hum:4.1f}%  | "
                  f"pump {'ON ' if pump_on else 'off'} | AI: {'irrigate' if rec.get('irrigate') else 'wait'}{tag}")
        except requests.RequestException as e:
            print(f"Could not reach backend: {e}")
        time.sleep(args.interval)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nSimulator stopped.")
