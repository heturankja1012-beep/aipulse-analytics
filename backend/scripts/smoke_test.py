"""End-to-end smoke test against a running local API (default http://127.0.0.1:8000)."""
import json
import sys
import time
from pathlib import Path

import httpx

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000"
ROOT = Path(__file__).resolve().parents[2]
client = httpx.Client(base_url=BASE, timeout=300.0)


def show(label, response, expect=(200, 201)):
    ok = response.status_code in expect
    print(f"{'OK  ' if ok else 'FAIL'} {label}: {response.status_code}")
    if not ok:
        print(response.text[:1500])
        raise SystemExit(1)
    return response


# Health
health = show("health", client.get("/api/health"))
print("  ", health.json())

# Auth
email = f"demo{int(time.time())}@example.com"
reg = show("register", client.post("/api/auth/register", json={"full_name": "Demo Analyst", "email": email, "password": "DemoPass123"}))
token = reg.json()["access_token"]
headers = {"Authorization": f"Bearer {token}"}
client.headers.update(headers)
me = show("me", client.get("/api/auth/me"))
print("   user:", me.json()["email"])

# Admin login
admin_login = show("admin login", client.post("/api/auth/login", json={"email": "admin@aipulse.ai", "password": "Admin@12345!"}))
admin_headers = {"Authorization": f"Bearer {admin_login.json()['access_token']}"}

# Upload datasets
datasets = {}
for key, filename in [("house", "house_prices.csv"), ("churn", "customer_churn.csv"), ("sales", "sales_forecast.csv")]:
    with open(ROOT / "sample_data" / filename, "rb") as handle:
        res = show(f"upload {filename}", client.post("/api/datasets/upload", files={"file": (filename, handle, "text/csv")}, data={"name": filename.replace(".csv", "").title()}))
    datasets[key] = res.json()["id"]
    d = res.json()
    print(f"   rows={d['row_count']} cols={d['column_count']} quality={d['quality_score']} grade={d['profile']['quality']['grade']}")

# Detail + clean
detail = show("dataset detail", client.get(f"/api/datasets/{datasets['house']}")).json()
print("   columns:", [c["name"] for c in detail["profile"]["columns"]])
clean = show("clean dataset", client.post(f"/api/datasets/{datasets['house']}/clean", json={"drop_duplicates": True, "missing_strategy": "auto", "drop_high_missing": True, "high_missing_threshold": 0.6})).json()
print("   cleaned:", clean["row_count"], "quality:", clean["quality_score"], "actions:", clean["cleaning"]["actions"])

# Train regression
started = time.time()
train_body = {"dataset_id": datasets["house"], "name": "House Price Prediction", "target_column": "price", "task_type": "auto", "model_mode": "auto", "tune": True}
reg_res = show("train house regression", client.post("/api/trainings", json=train_body))
run = reg_res.json()
print(f"   task={run['task_type']} best={run['best_model_name']} test={run['metrics_summary']['best_test_score']} cv={run['metrics_summary']['best_cv_mean']} time={time.time()-started:.1f}s")
print("   models:", [(m["name"], m["metrics"].get("r2"), m["cv"].get("mean")) for m in run["models"]])
house_run = run["id"]
best_model = next(m for m in run["models"] if m["is_best"])

# Train classification
started = time.time()
cls_res = show("train churn classification", client.post("/api/trainings", json={"dataset_id": datasets["churn"], "name": "Customer Churn Prediction", "target_column": "churn", "task_type": "auto", "model_mode": "auto", "tune": True}))
crun = cls_res.json()
print(f"   task={crun['task_type']} best={crun['best_model_name']} test={crun['metrics_summary']['best_test_score']} cv={crun['metrics_summary']['best_cv_mean']} time={time.time()-started:.1f}s")
print("   models:", [(m["name"], m["metrics"].get("accuracy"), m["cv"].get("mean")) for m in crun["models"]])
churn_run = crun["id"]
churn_model = next(m for m in crun["models"] if m["is_best"])

# Train time series
started = time.time()
ts_res = show("train sales time series", client.post("/api/trainings", json={"dataset_id": datasets["sales"], "name": "Sales Forecast", "target_column": "sales", "time_column": "date", "task_type": "regression", "model_mode": "manual", "selected_models": ["random_forest", "gradient_boosting", "linear"], "tune": True}))
trun = ts_res.json()
print(f"   task={trun['task_type']} best={trun['best_model_name']} test_r2={trun['metrics_summary']['best_test_score']} time_series_points={len(trun['charts'].get('time_series', []))} time={time.time()-started:.1f}s")

# Available models
avail = show("available models", client.get("/api/predictions/available-models")).json()
print("   available:", [(m["name"], m["training_name"], len(m["features"])) for m in avail["items"]])
h_model = next(m for m in avail["items"] if m["training_id"] == house_run and m["is_best"])
c_model = next(m for m in avail["items"] if m["training_id"] == churn_run and m["is_best"])

# Single regression prediction
inputs = {"area_sqft": 1850, "bedrooms": 3, "bathrooms": 2, "age_years": 10, "location": "suburban", "garage": 1, "distance_to_city_km": 9.5}
pred = show("single regression prediction", client.post("/api/predictions/single", json={"model_id": h_model["id"], "inputs": inputs})).json()
print("   prediction:", pred["prediction"])
print("   top explanation:", pred["explanations"][0]["text"] if pred["explanations"] else "none")

# Single classification prediction
customer = {"tenure_months": 3, "monthly_charges": 98.5, "total_charges": 295.0, "contract_type": "month-to-month", "internet_service": "fiber optic", "support_calls": 4, "age": 26, "autopay": "no"}
cpred = show("single classification prediction", client.post("/api/predictions/single", json={"model_id": c_model["id"], "inputs": customer})).json()
print("   prediction:", cpred["prediction"])
print("   top explanation:", cpred["explanations"][0]["text"] if cpred["explanations"] else "none")

# Add actual
actual_res = show("add actual", client.post(f"/api/predictions/{cpred['id']}/actual", json={"actual": 1})).json()
print("   actual comparison:", actual_res["summary"].get("actual_comparison"))

# Batch regression
with open(ROOT / "sample_data" / "batch_house_predictions.csv", "rb") as handle:
    batch = show("batch regression prediction", client.post("/api/predictions/batch", data={"model_id": h_model["id"]}, files={"file": ("batch_house_predictions.csv", handle, "text/csv")})).json()
print("   batch summary:", batch["summary"])
print("   first row:", {k: batch["prediction"][0][k] for k in ("row", "value", "actual", "error")})

# Batch classification
with open(ROOT / "sample_data" / "batch_customer_predictions.csv", "rb") as handle:
    cbatch = show("batch classification prediction", client.post("/api/predictions/batch", data={"model_id": c_model["id"]}, files={"file": ("batch_customer_predictions.csv", handle, "text/csv")})).json()
print("   batch summary:", {k: cbatch["summary"].get(k) for k in ("count", "class_counts", "average_confidence", "actual_comparison")})

# Batch actual update (first 3 values as strings)
values = [row.get("actual") for row in cbatch["prediction"]]
upd = show("batch actual update", client.post(f"/api/predictions/{cbatch['id']}/actual", json={"actual": values})).json()
print("   comparison:", upd["summary"].get("actual_comparison"))

# Drift
drift = show("drift check", client.post(f"/api/trainings/{churn_run}/drift", json={"dataset_id": datasets["churn"]})).json()
print("   drift:", drift["status"], "max PSI:", drift["max_psi"], "-", drift["message"][:120])

# Reports
for fmt in ("pdf", "excel"):
    rep = show(f"training report {fmt}", client.post(f"/api/reports/training/{house_run}", params={"format": fmt})).json()
    print("   report:", rep["filename"], rep["size_bytes"], "bytes")
    dl = show(f"download training {fmt}", client.get(rep["download_url"]))
    print("   downloaded bytes:", len(dl.content))
for fmt in ("pdf", "excel"):
    rep = show(f"classification training report {fmt}", client.post(f"/api/reports/training/{churn_run}", params={"format": fmt})).json()
    print("   report:", rep["filename"], rep["size_bytes"], "bytes")
for fmt in ("pdf", "excel"):
    rep = show(f"single prediction report {fmt}", client.post(f"/api/reports/prediction/{pred['id']}", params={"format": fmt})).json()
    print("   report:", rep["filename"], rep["size_bytes"], "bytes")
    dl = show(f"download prediction {fmt}", client.get(rep["download_url"]))
    print("   downloaded bytes:", len(dl.content))
for fmt in ("pdf", "excel"):
    rep = show(f"batch prediction report {fmt}", client.post(f"/api/reports/prediction/{batch['id']}", params={"format": fmt})).json()
    print("   report:", rep["filename"], rep["size_bytes"], "bytes")

# History
hist = show("prediction history", client.get("/api/predictions", params={"limit": 5, "q": "House"})).json()
print("   history total with q=House:", hist["total"], "items:", len(hist["items"]))
hist_all = show("prediction history all", client.get("/api/predictions")).json()
print("   total predictions:", hist_all["total"])
detail_pred = show("prediction detail", client.get(f"/api/predictions/{pred['id']}")).json()
print("   explanations in detail:", len(detail_pred.get("explanations") or []))

# Dashboard
dash = show("dashboard", client.get("/api/dashboard")).json()
print("   dashboard stats:", dash["stats"])

# API key + v1
keyres = show("create api key", client.post("/api/auth/api-keys", json={"name": "Smoke test key"})).json()
v1headers = {"X-API-Key": keyres["key"]}
v1models = show("v1 models", client.get("/api/v1/models", headers=v1headers)).json()
print("   v1 models:", len(v1models["items"]))
v1pred = show("v1 predict", client.post("/api/v1/predict", headers=v1headers, json={"model_id": h_model["id"], "inputs": inputs})).json()
print("   v1 prediction:", v1pred["prediction"].get("value"), "id:", v1pred["prediction_id"])
show("revoke api key", client.delete(f"/api/auth/api-keys/{keyres['id']}"))
show("v1 rejects revoked key", client.get("/api/v1/models", headers=v1headers), expect=(401,))

# Admin
admin_stats = show("admin stats", client.get("/api/admin/stats", headers=admin_headers)).json()
print("   admin stats:", admin_stats["stats"])
admin_users = show("admin users", client.get("/api/admin/users", headers=admin_headers)).json()
print("   users:", len(admin_users["items"]))
forbidden = client.get("/api/admin/stats")
print("   non-admin admin access:", forbidden.status_code)
assert forbidden.status_code in (401, 403)

# Validation checks
bad_login = client.post("/api/auth/login", json={"email": email, "password": "wrong"})
print("   bad login status:", bad_login.status_code)
assert bad_login.status_code == 401
bad_upload = client.post("/api/datasets/upload", files={"file": ("evil.exe", b"MZ\x00\x00malware", "application/octet-stream")})
print("   bad upload status:", bad_upload.status_code)
assert bad_upload.status_code == 400

print("\nALL SMOKE CHECKS PASSED")
print(json.dumps({"house_run": house_run, "churn_run": churn_run, "sales_run": trun["id"], "email": email}, indent=2))
