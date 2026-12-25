# Smart Farming IoT Kit â€” AI-Based Irrigation Recommendation

Mini Project-I (24AIM57), Department of AI & ML, New Horizon College of Engineering.
**Team:** Parinith N Reddy (1NH24AI102), Premchand (1NH24AI108)

Sensors â†’ ESP32 â†’ FastAPI backend â†’ ML recommendation â†’ web dashboard â†’ pump.
Instead of watering at a fixed moisture threshold, the system predicts whether the soil will become dry
within the next 3 hours (Logistic Regression, 92.8% F1, chosen from 5 benchmarked models), forecasts soil
moisture 1â€“6 hours ahead, explains each decision, and blocks faulty sensor readings from switching the pump.

## Documents

| Document | |
|---|---|
| Project report | [PDF](docs/Project_Report.pdf) Â· [Word](docs/Project_Report.docx) |
| Final review presentation | [PowerPoint](docs/Final_Review_Presentation.pptx) |
| Review 2 presentation | [PowerPoint](docs/Review2_Presentation.pptx) |
| Review 1 presentation | [PowerPoint](docs/Review1_Presentation.pptx) |

## Screenshots

| Live dashboard | AI insights |
|---|---|
| ![Dashboard](images/screens/dashboard.png) | ![AI insights](images/screens/insights_top.png) |

![Hardware components](images/hardware/all_components.jpg)

## Folder layout

| Folder | What it is |
|---|---|
| `backend/` | FastAPI server, SQLite database (`backend/data/farm.db`), irrigation recommender |
| `simulator/` | Fake ESP32 that sends sensor readings until the real hardware is ready |
| `firmware/` | ESP32 program (Arduino IDE): soil sensor â†’ GPIO 34, DHT22 â†’ GPIO 4, relay â†’ GPIO 26 |
| `images/hardware/` | Photos of the components used in the prototype |
| `frontend/` | React + Vite + Tailwind + Recharts dashboard |
| `ml/` | Dataset script and model training (`make_dataset.py`, `train.py`) |
| `backend/models/` | Trained models + `metrics.json` (created by `ml/train.py`) |
| `docs/` | Project report and review presentations |

## First-time setup

```powershell
cd backend
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
cd ..\frontend
npm install
cd ..
backend\.venv\Scripts\python ml\make_dataset.py
backend\.venv\Scripts\python ml\train.py
```
Training takes about 15 seconds. Without trained models the backend falls back to rules.

## Run it (three terminals)

**Terminal 1 â€“ backend**
```powershell
cd backend
.venv\Scripts\python -m uvicorn main:app --reload --port 8000
```
Interactive API docs: http://127.0.0.1:8000/docs

**Terminal 2 â€“ simulator**
```powershell
backend\.venv\Scripts\python simulator\simulator.py --backfill-hours 168
```
`--backfill-hours 168` creates a week of history the first time (skip it on later runs).
Other options: `--speed 1200` (faster drying), `--anomalies` (faulty readings), `--start-moisture 30`.

**Terminal 3 â€“ website**
```powershell
cd frontend
npm run dev
```
Open http://localhost:5173

## Website pages

| Page | What it shows |
|---|---|
| Dashboard | Live moisture / temperature / humidity / pump, AI recommendation with confidence, 6-hour moisture chart, quick pump button |
| History | 1hâ€“30d charts with dry/target lines, avg/min/max, CSV download |
| AI Insights | Live dry-risk prediction + 6 h moisture forecast, model comparison, feature importance, confusion matrix, forecast accuracy, sensor faults |
| Pump Control | AI-automatic vs manual mode, start/stop with duration, irrigation log |
| Settings | Crop presets and moisture thresholds |

## API

| Method | Path | Used by | Purpose |
|---|---|---|---|
| POST | `/api/readings` | ESP32 | Send `{soil_moisture, temperature, humidity}`; reply contains the pump command |
| GET | `/api/readings/latest` | Dashboard | Latest reading + device online/offline |
| GET | `/api/readings?range=24h` | Dashboard | Chart history (`1h`, `6h`, `24h`, `7d`, `30d`) |
| GET | `/api/readings/export.csv?range=7d` | Dashboard | Download data as CSV |
| GET | `/api/recommendation` | Dashboard | Current irrigation recommendation |
| GET / POST | `/api/pump` | Dashboard | Pump status / manual `{action: "on"\|"off", duration_minutes}` |
| GET | `/api/pump/command` | ESP32 | Poll pump state separately |
| GET | `/api/pump/log` | Dashboard | Irrigation history |
| GET / PUT | `/api/settings` | Dashboard | Mode (`auto`/`manual`), crop, moisture thresholds |

## Machine learning

| Part | Model | What it does |
|---|---|---|
| Irrigation classifier | Best of Logistic Regression, Decision Tree, Random Forest, SVM, Neural Network (MLP), chosen by F1 | Predicts whether soil moisture will drop below the crop's dry threshold within 3 hours |
| Moisture forecast | Random Forest Regressor, one per horizon | Soil moisture 1â€“6 hours ahead if not watered |
| Fault detection | Isolation Forest + sudden-jump rule | Flags faulty sensor values; they are ignored for pump control |

Features: soil moisture, temperature, humidity, vapour pressure deficit, time of day (sin/cos), crop dry threshold.
Evaluation uses a time-based split (first 80% of days train, last 20% test) so the model is tested on days it never saw.
Shared feature code lives in `backend/ml_features.py`, so training and live prediction use identical features.

Extra API endpoints: `GET /api/model/metrics`, `GET /api/forecast`, `GET /api/anomalies`.

To retrain on data stored by the real ESP32: `backend\.venv\Scripts\python ml\make_dataset.py --from-db`, then `ml\train.py`.

## How the pump decision works

- **Auto mode:** on every reading the recommender decides. If it says *irrigate*, the pump runs for the
  recommended minutes, and stops early once soil moisture reaches the target.
- **Manual mode:** only the dashboard buttons control the pump.
- `backend/recommender.py` uses the trained classifier (irrigate if dry-risk â‰¥ 50% or already below the
  threshold) and falls back to rules if no model is trained. Duration is calculated from the gap to the target.
- A reading that jumps suddenly (e.g. to 0%) is treated as a sensor fault and cannot switch the pump on.
