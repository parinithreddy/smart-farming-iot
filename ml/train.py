"""Train and compare the ML models, then save them for the backend.

    backend\\.venv\\Scripts\\python ml\\make_dataset.py
    backend\\.venv\\Scripts\\python ml\\train.py

Produces (in backend/models/):
  irrigation_classifier.joblib  best of 5 classifiers: "will the soil be dry within 3 hours?"
  forecast_models.joblib        Random Forest regressors: soil moisture 1-6 hours ahead
  anomaly_model.joblib          Isolation Forest for faulty sensor readings
  metrics.json                  everything the AI Insights page shows
"""
import json
import sys
import time
from datetime import datetime
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.calibration import CalibratedClassifierCV
from sklearn.ensemble import IsolationForest, RandomForestClassifier, RandomForestRegressor
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (accuracy_score, confusion_matrix, f1_score, mean_absolute_error,
                             precision_score, r2_score, recall_score, roc_auc_score)
from sklearn.neural_network import MLPClassifier
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC
from sklearn.tree import DecisionTreeClassifier

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
from ml_features import (ANOMALY_FEATURES, CLASSIFIER_FEATURES, FORECAST_FEATURES, FORECAST_HOURS,  # noqa: E402
                         JUMP_THRESHOLD, PREDICTION_HORIZON_HOURS, hour_cyclic, vpd_kpa)

DATA = ROOT / "ml" / "data" / "recorded_readings.csv"
MODELS = ROOT / "backend" / "models"
STEP = 300
STEPS_PER_HOUR = 3600 // STEP
THRESHOLDS = [30, 35, 40]  # dry thresholds of the supported crops (makes the model crop-aware)
SEED = 42


def add_features(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    df["vpd"] = [vpd_kpa(t, h) for t, h in zip(df.temperature, df.humidity)]
    cyc = [hour_cyclic(h) for h in df.hour]
    df["hour_sin"] = [c[0] for c in cyc]
    df["hour_cos"] = [c[1] for c in cyc]
    return df


def next_water_index(water: np.ndarray) -> np.ndarray:
    """For every row, the index of the next irrigation/rain (or n if none)."""
    n = len(water)
    out = np.full(n, n)
    nxt = n
    for i in range(n - 1, -1, -1):
        out[i] = nxt
        if water[i]:
            nxt = i
    return out


def build_classification_set(df: pd.DataFrame) -> pd.DataFrame:
    """Label = does soil moisture fall below the crop's dry threshold within the next 3 hours
    (looking only until the next time water is added)?"""
    clean = df.soil_moisture.where(df.is_anomaly == 0).interpolate().to_numpy()
    water = ((df.irrigation_event + df.rain_event) > 0).to_numpy()
    nw = next_water_index(water)
    h = PREDICTION_HORIZON_HOURS * STEPS_PER_HOUR
    n = len(df)
    future_min = np.full(n, np.nan)
    for i in range(n - h):
        end = min(i + h, nw[i] - 1)
        future_min[i] = clean[i:end + 1].min() if end >= i else clean[i]

    base = df[(df.is_anomaly == 0) & ~np.isnan(future_min)].copy()
    base["future_min"] = future_min[base.index]
    parts = []
    for thr in THRESHOLDS:
        p = base.copy()
        p["moisture_min"] = thr
        p["label"] = (p.future_min < thr).astype(int)
        parts.append(p)
    return pd.concat(parts, ignore_index=True)


def evaluate(name, model, Xtr, ytr, Xte, yte):
    t0 = time.perf_counter()
    model.fit(Xtr, ytr)
    secs = time.perf_counter() - t0
    pred = model.predict(Xte)
    proba = model.predict_proba(Xte)[:, 1]
    return {
        "name": name,
        "accuracy": round(accuracy_score(yte, pred), 4),
        "precision": round(precision_score(yte, pred), 4),
        "recall": round(recall_score(yte, pred), 4),
        "f1": round(f1_score(yte, pred), 4),
        "roc_auc": round(roc_auc_score(yte, proba), 4),
        "train_seconds": round(secs, 2),
    }


def train_classifiers(df: pd.DataFrame, split_ts: float) -> dict:
    data = build_classification_set(df)
    tr, te = data[data.ts < split_ts], data[data.ts >= split_ts]
    Xtr, ytr, Xte, yte = tr[CLASSIFIER_FEATURES], tr.label, te[CLASSIFIER_FEATURES], te.label
    print(f"Classifier data: {len(tr)} train / {len(te)} test rows, {ytr.mean():.0%} positive")

    candidates = {
        "Logistic Regression": make_pipeline(StandardScaler(), LogisticRegression(max_iter=1000)),
        "Decision Tree": DecisionTreeClassifier(max_depth=8, min_samples_leaf=10, random_state=SEED),
        "Random Forest": RandomForestClassifier(n_estimators=150, max_depth=12, min_samples_leaf=3,
                                                n_jobs=-1, random_state=SEED),
        "SVM (RBF)": make_pipeline(StandardScaler(), CalibratedClassifierCV(SVC(C=3), ensemble=False)),
        "Neural Network (MLP)": make_pipeline(StandardScaler(), MLPClassifier(
            hidden_layer_sizes=(64, 32), max_iter=400, early_stopping=True, random_state=SEED)),
    }
    results, fitted = [], {}
    for name, model in candidates.items():
        Xfit, yfit = Xtr, ytr
        if name.startswith("SVM") and len(Xtr) > 8000:  # SVM training time grows ~n²
            idx = Xtr.sample(8000, random_state=SEED).index
            Xfit, yfit = Xtr.loc[idx], ytr.loc[idx]
        r = evaluate(name, model, Xfit, yfit, Xte, yte)
        results.append(r)
        fitted[name] = model
        print(f"  {name:22s} acc {r['accuracy']:.3f}  prec {r['precision']:.3f}  rec {r['recall']:.3f}  "
              f"F1 {r['f1']:.3f}  AUC {r['roc_auc']:.3f}  ({r['train_seconds']}s)")

    best = max(results, key=lambda r: (r["f1"], r["roc_auc"]))["name"]
    model = fitted[best]
    tn, fp, fn, tp = confusion_matrix(yte, model.predict(Xte)).ravel()

    sample = te.sample(min(4000, len(te)), random_state=SEED)
    pi = permutation_importance(model, sample[CLASSIFIER_FEATURES], sample.label, scoring="f1",
                                n_repeats=5, random_state=SEED, n_jobs=-1)
    importance = sorted(
        [{"feature": f, "importance": round(max(0.0, float(v)), 4)} for f, v in zip(CLASSIFIER_FEATURES, pi.importances_mean)],
        key=lambda x: -x["importance"])

    joblib.dump({"model": model, "name": best, "features": CLASSIFIER_FEATURES}, MODELS / "irrigation_classifier.joblib")
    print(f"Best classifier: {best}")
    return {
        "target": f"Soil moisture falls below the crop's dry threshold within {PREDICTION_HORIZON_HOURS} hours",
        "horizon_hours": PREDICTION_HORIZON_HOURS,
        "train_rows": len(tr), "test_rows": len(te), "positive_rate": round(float(data.label.mean()), 3),
        "best": best, "models": results,
        "confusion_matrix": {"tn": int(tn), "fp": int(fp), "fn": int(fn), "tp": int(tp)},
        "feature_importance": importance,
    }


def train_forecast(df: pd.DataFrame, split_ts: float) -> dict:
    """One Random Forest per horizon predicting the change in moisture, assuming no watering."""
    m = df.soil_moisture.to_numpy()
    water = ((df.irrigation_event + df.rain_event) > 0).to_numpy()
    bad = df.is_anomaly.to_numpy().astype(bool)
    nw = next_water_index(water)
    models, rows = {}, []
    for hours in FORECAST_HOURS:
        k = hours * STEPS_PER_HOUR
        idx = np.array([i for i in range(len(df) - k) if nw[i] > i + k and not bad[i] and not bad[i + k]])
        sub = df.iloc[idx].copy()
        sub["target"] = m[idx + k] - m[idx]
        tr, te = sub[sub.ts < split_ts], sub[sub.ts >= split_ts]
        reg = RandomForestRegressor(n_estimators=50, max_depth=10, min_samples_leaf=10, n_jobs=-1, random_state=SEED)
        reg.fit(tr[FORECAST_FEATURES], tr.target)
        pred = reg.predict(te[FORECAST_FEATURES])
        mae = mean_absolute_error(te.target, pred)
        base = mean_absolute_error(te.target, np.zeros(len(te)))  # "moisture stays the same"
        rows.append({"hours": hours, "mae": round(mae, 2), "baseline_mae": round(base, 2),
                     "r2": round(r2_score(te.target, pred), 3)})
        models[hours] = reg
        print(f"  forecast +{hours}h: MAE {mae:.2f}% (no-change baseline {base:.2f}%)")
    joblib.dump({"models": models, "features": FORECAST_FEATURES}, MODELS / "forecast_models.joblib")
    return {"model": "Random Forest Regressor (one per horizon)", "horizons": rows}


def jump_flags(m: np.ndarray) -> np.ndarray:
    """Reading differs from the median of the previous 5 by more than JUMP_THRESHOLD."""
    s = pd.Series(m)
    med = s.shift(1).rolling(5, min_periods=1).median()
    return ((s - med).abs() > JUMP_THRESHOLD).fillna(False).to_numpy()


def train_anomaly(df: pd.DataFrame, split_ts: float) -> dict:
    tr, te = df[df.ts < split_ts], df[df.ts >= split_ts]
    iso = IsolationForest(n_estimators=200, contamination=0.004, random_state=SEED)
    iso.fit(tr[ANOMALY_FEATURES])
    iso_flag = iso.predict(te[ANOMALY_FEATURES]) == -1
    # Ignore the 30 minutes after watering: moisture legitimately rises fast then.
    water = ((te.irrigation_event + te.rain_event) > 0).rolling(6, min_periods=1).max().astype(bool).to_numpy()
    jump = jump_flags(te.soil_moisture.to_numpy()) & ~water
    flag = iso_flag | jump
    y = te.is_anomaly.to_numpy()
    print(f"  (Isolation Forest flagged {iso_flag.sum()}, jump rule flagged {jump.sum()})")
    joblib.dump({"model": iso, "features": ANOMALY_FEATURES, "jump_threshold": JUMP_THRESHOLD},
                MODELS / "anomaly_model.joblib")
    res = {
        "method": f"Isolation Forest + sudden-jump rule (>{JUMP_THRESHOLD:g}% vs recent median)",
        "precision": round(precision_score(y, flag, zero_division=0), 3),
        "recall": round(recall_score(y, flag, zero_division=0), 3),
        "f1": round(f1_score(y, flag, zero_division=0), 3),
        "faulty_in_test": int(y.sum()), "flagged": int(flag.sum()),
    }
    print(f"  anomaly detector: precision {res['precision']}, recall {res['recall']}, "
          f"{res['flagged']} flagged / {res['faulty_in_test']} faulty")
    return res


def main():
    MODELS.mkdir(parents=True, exist_ok=True)
    df = add_features(pd.read_csv(DATA)).sort_values("ts").reset_index(drop=True)
    split_ts = df.ts.quantile(0.8)  # time-based split: train on the first 80% of days, test on the rest
    days = (df.ts.max() - df.ts.min()) / 86400
    print(f"Dataset: {len(df)} readings over {days:.1f} days\n")

    print("1) Irrigation classifier")
    clf = train_classifiers(df, split_ts)
    print("\n2) Moisture forecast")
    fc = train_forecast(df, split_ts)
    print("\n3) Anomaly detection")
    an = train_anomaly(df, split_ts)

    metrics = {
        "trained_at": datetime.now().isoformat(timespec="seconds"),
        "dataset": {"readings": len(df), "days": round(days, 1), "interval_minutes": STEP // 60,
                    "split": "Time-based: first 80% of days for training, last 20% for testing"},
        "classifier": clf, "forecast": fc, "anomaly": an,
    }
    (MODELS / "metrics.json").write_text(json.dumps(metrics, indent=2))
    print(f"\nSaved models and metrics to {MODELS.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
