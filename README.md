# AIPulse Analytics — AI-Powered Prediction & Analytics System

A full-stack academic project: upload a dataset, clean it, train and compare several machine-learning models, predict single records or batches, understand predictions, monitor drift, and download professional PDF/Excel reports. The app is a real working system — FastAPI + SQLite + scikit-learn backend and a React + Tailwind + Chart.js frontend — not a frontend mock-up.

---

## 1. What the system does

| Area | Features |
|---|---|
| **Accounts** | Register / login (JWT), PBKDF2-SHA256 password hashing, profile update, password change, role-based access (analyst / admin), API keys (`X-API-Key`) |
| **Dashboard** | Total predictions, honest best-model metrics, recent predictions, prediction trend, quick actions |
| **Datasets** | Upload CSV / XLSX / JSON, manual data entry, preview, column statistics, quality score with suggestions, correlation heatmap, distributions, cleaning (duplicates, missing values, high-missing columns, text trimming, constant columns), reset cleaning, delete |
| **Training** | Task auto-detection (regression / classification), feature selection, time column for forecasting, all models or a chosen subset, leakage prevention, 5-fold CV for comparison, randomized hyperparameter tuning, saved model artifacts |
| **Models** | Algorithm zoo: Linear/Logistic Regression, Decision Tree, Random Forest, Gradient Boosting, SVM (SVR/SVC), KNN, Neural Network (MLP), optional XGBoost. Comparison table, CV results, training vs test metrics, confusion matrix, ROC curve, feature importance, actual-vs-predicted, residuals, explanation of the winner |
| **Predict** | Single-record form with hints and category inputs, batch CSV/XLSX prediction (up to 2,000 rows), automatic or manual model selection, uncertainty intervals (regression), class probabilities (classification), local explanations (which features pushed the result up/down), download results CSV/Excel/PDF, save to history |
| **History** | Search / filter saved predictions, open details, enter actual values later and compare predicted vs actual, download reports, delete record |
| **Drift monitoring** | Population Stability Index (PSI) per feature and target when new data or actuals are available |
| **Reports** | Training reports (11 sections) and prediction reports, in PDF (ReportLab, with charts) and Excel (OpenPyXL, multiple sheets). Saved on the server and listed on the Reports page |
| **Admin** | Platform stats, usage charts, user management (role change, enable/disable, delete with all data), activity log with search |
| **REST API** | `/api/v1/models`, `/api/v1/models/{id}`, `/api/v1/predict` with API key or bearer token. Interactive docs at `/docs` |
| **UI** | Responsive SaaS layout, light and dark mode, charts with PNG export, loading/empty/error states, toast notifications |

### Honest metrics (important)

* Models are compared with **cross-validation on the training data only**. The best mean CV score selects the winner.
* The **held-out test set (20%) is never used** for tuning or model selection. Reported test metrics are computed once on that untouched split.
* A **time column** triggers a chronological split (earliest 80% train, latest 20% test) so the model is not evaluated on the past.
* Preprocessing (imputation, scaling, one-hot encoding) lives inside each scikit-learn `Pipeline`, so it is fitted per CV fold — no leakage from validation folds.
* Regression SVR and MLP train on a scaled target (`TransformedTargetRegressor`), and their test metrics are converted back to the original units.
* Accuracy is shown only as measured on the test split. Small datasets have noisy metrics; a high score is not a guarantee of future accuracy.
* XGBoost and SHAP are **optional**. This project was developed on Python 3.14 where those wheels were not available, so they are disabled automatically; feature importance uses tree/linear importances and permutation importance, and local explanations use a model-agnostic one-feature perturbation method (a LIME-style local approximation). The code enables XGBoost automatically when `xgboost` is importable.

---

## 2. Technology stack

**Frontend:** React 18, Vite 6, Tailwind CSS 3.4, Chart.js 4 (`react-chartjs-2`), lucide-react, react-router-dom 6.

**Backend:** Python, FastAPI, Uvicorn, SQLAlchemy 2, SQLite (default; any SQLAlchemy URL works), Pydantic 2, PyJWT, python-dotenv, python-multipart.

**Machine learning / data:** scikit-learn, pandas, NumPy, joblib. Optional XGBoost.

**Reports / charts:** ReportLab (PDF), OpenPyXL (Excel), matplotlib (Agg backend for PDF charts).

**Testing / tooling:** `backend/scripts/smoke_test.py` (end-to-end HTTP test), `backend/scripts/generate_sample_data.py`, `httpx`, `pytest`.

**Deployment:** Docker (multi-stage), docker-compose.

---

## 3. Project structure

```
internship/
├── backend/
│   ├── app/
│   │   ├── main.py                 # FastAPI app, lifespan, CORS, static SPA serving
│   │   ├── config.py               # Environment settings
│   │   ├── database.py             # Engine + session
│   │   ├── models.py               # User, Dataset, TrainingRun, TrainedModel, Prediction, Report, ApiKey, Activity
│   │   ├── schemas.py              # Pydantic request models
│   │   ├── serializers.py          # JSON shapes
│   │   ├── security.py             # PBKDF2 hashing, JWT, API key hashing
│   │   ├── deps.py                 # Auth dependencies, RBAC, activity logging
│   │   ├── routers/
│   │   │   ├── auth.py             # /api/auth/*
│   │   │   ├── dashboard.py        # /api/dashboard
│   │   │   ├── datasets.py         # /api/datasets/*
│   │   │   ├── trainings.py        # /api/trainings/*
│   │   │   ├── predictions.py      # /api/predictions/*
│   │   │   ├── reports.py          # /api/reports/*
│   │   │   ├── admin.py            # /api/admin/*
│   │   │   └── api_v1.py           # /api/v1/* (API key or bearer)
│   │   └── services/
│   │       ├── data_service.py     # File validation/loading, profiling, quality score, cleaning
│   │       ├── ml_engine.py        # Pipelines, tuning, CV, metrics, charts, importance, explanations
│   │       ├── prediction_service.py # Single/batch prediction, local explanations, actuals, PSI drift
│   │       └── reports.py          # PDF (ReportLab) and Excel (OpenPyXL) generators
│   ├── scripts/
│   │   ├── generate_sample_data.py # Re-creates sample_data/
│   │   └── smoke_test.py           # End-to-end API test
│   ├── requirements.txt
│   └── storage/                    # Created at runtime: app.db, uploads/, models/, reports/
├── frontend/
│   ├── src/
│   │   ├── main.jsx, App.jsx       # Providers + routes (protected and admin routes)
│   │   ├── pages/                  # AuthPage, Dashboard, Datasets, DatasetDetail, Train, Models,
│   │   │                           # ModelDetail, Predict, History, Reports, Profile, Admin
│   │   ├── components/             # Layout, Brand, ui.jsx, charts.jsx
│   │   ├── context/                # AuthContext, ThemeContext, ToastContext
│   │   └── lib/                    # api.js, charts.js, format.js
│   ├── package.json, vite.config.js, tailwind.config.js, index.html
├── sample_data/                    # Ready-to-upload datasets
├── Dockerfile, docker-compose.yml, .dockerignore
├── .env.example, .gitignore
└── README.md
```

---

## 4. Installation and run (local, Windows / macOS / Linux)

Requirements: **Python 3.11+** (developed on 3.14) and **Node.js 18+ / Bun 1.x** (build tool for the frontend).

### Step 1 — Backend

```bash
# from the project root
python -m venv .venv

# Windows (Git Bash / PowerShell)
.venv/Scripts/python.exe -m pip install -r backend/requirements.txt
# macOS / Linux
# source .venv/bin/activate && pip install -r backend/requirements.txt
```

Optional: copy `.env.example` to `backend/.env` and edit values. Without it, safe development defaults are used and a default admin is created.

### Step 2 — Frontend build

```bash
cd frontend
npm install          # or: bun install
npm run build        # or: bun run build   → creates frontend/dist
cd ..
```

### Step 3 — Start the application

```bash
cd backend
../.venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Open **http://127.0.0.1:8000**. The API serves the built React app, so one process runs everything. Interactive API docs: **http://127.0.0.1:8000/docs**.

Default admin account (created on first start):

* Email: `admin@aipulse.ai`
* Password: `Admin@12345!`

The login page has a **Use demo admin** button. You can also register a new analyst account. Change the admin password (Profile → Change password) or set `ADMIN_EMAIL` / `ADMIN_PASSWORD` before first start.

### Frontend development mode (hot reload)

Run the backend on port 8000, then in another terminal:

```bash
cd frontend
npm run dev        # http://127.0.0.1:5173, proxies /api to 127.0.0.1:8000
```

### First run in the browser (suggested flow)

1. Sign in as admin (or register).
2. **Datasets → Upload** `sample_data/house_prices.csv` (or `customer_churn.csv`). Check the quality score and preview. Optionally run cleaning.
3. **Train Model** → choose the dataset, target `price`, keep features selected, leave *Auto-select best model* on, enable tuning, start training. Wait roughly 40–90 seconds.
4. Open **Models** → click the run to see the comparison table, CV results, charts and the explanation of the best model.
5. **Predict** → pick the model, type values (or load an example), predict. Try **Batch** with `sample_data/batch_house_predictions.csv`.
6. **History** → open a prediction, add actual values to see the comparison and drift.
7. **Reports** → generate the training PDF and Excel report.
8. **Profile & API** → create an API key; try `/docs` or the curl example.
9. **Admin Panel** (admin only) → users, stats and activity log.

---

## 5. Sample data (`sample_data/`)

| File | Rows × cols | Task | Suggested target | Notes |
|---|---|---|---|---|
| `house_prices.csv` | 659 × 9 | Regression | `price` | Area, bedrooms, bathrooms, age, location, condition, garage, distance to city |
| `customer_churn.csv` | 910 × 10 | Classification | `churned` | Tenure, monthly charges, contract, support calls, satisfaction, etc. |
| `sales_forecast.csv` | 546 × 6 | Regression (time series) | `sales` | Sequential `date` column — pick it as the time column for a chronological split and forecast chart |
| `batch_house_predictions.csv` | 5 × 8 | Batch input | — | Feature columns only (no `price`) for batch prediction |
| `batch_customer_predictions.csv` | 8 × 10 | Batch input | — | Feature columns + an `actual_churned` column for comparison |

Regenerate them with `python backend/scripts/generate_sample_data.py`. Files are synthetic and for demonstration only.

---

## 6. Expected output

* **Quality score**: 0–100 with grade (`A`–`F`) and suggestions. Clean sample data scores high (roughly 95–100).
* **Training (house_prices, auto + tuning)**: 8 regression models compared (XGBoost skipped when not installed). R², MAE, RMSE, MAPE for each. Typically tree ensembles / boosting / SVR reach a high R² (about 0.9+) on this synthetic, noise-controlled data. **Exact numbers vary** with the random tuning search and the installed library versions.
* **Training (customer_churn, auto + tuning)**: 7 classification models; accuracy, precision, recall, F1, ROC-AUC and confusion matrix. Typically ~0.85–0.95 on this synthetic data.
* **Prediction**: a number ± interval for regression, or a class label with probabilities for classification, plus a short list of factors that raised or lowered the result.
* **Reports**: PDF of roughly 10–40 KB with embedded charts and 11 sections; Excel with multiple sheets (overview, comparison, predictions, importance, etc.).
* **Smoke test**: prints each check and ends with `ALL SMOKE CHECKS PASSED`.

> Numbers are estimates on synthetic data. Real datasets will normally score lower. That is expected and honest.

---

## 7. REST API summary

Full interactive documentation: `/docs` (Swagger UI) and `/openapi.json`.

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| GET | `/api/health` | — | Health + feature flags |
| POST | `/api/auth/register` | — | Create analyst account, returns token |
| POST | `/api/auth/login` | — | Get bearer token |
| GET/PUT | `/api/auth/me` | Bearer | Profile; update name or password |
| GET/POST/DELETE | `/api/auth/api-keys[/{id}]` | Bearer | List, create, revoke API keys |
| GET | `/api/dashboard` | Bearer | Dashboard data |
| GET/POST | `/api/datasets` | Bearer | List / upload dataset |
| POST | `/api/datasets/manual` | Bearer | Create dataset from manual table entry |
| GET/DELETE | `/api/datasets/{id}` | Bearer (owner) | Details / delete |
| POST | `/api/datasets/{id}/clean`, `/reset-cleaning` | Bearer (owner) | Clean / reset |
| GET/POST | `/api/trainings` | Bearer | List runs / start training |
| GET/DELETE | `/api/trainings/{id}` | Bearer (owner) | Run details / delete |
| GET | `/api/predictions/available-models` | Bearer | Trained models with feature metadata |
| GET | `/api/predictions` | Bearer | Searchable history |
| POST | `/api/predictions/single`, `/batch` | Bearer | Generate predictions |
| GET/DELETE | `/api/predictions/{id}` | Bearer (owner) | Details, inputs, explanations, comparison / delete |
| POST | `/api/predictions/{id}/actual` | Bearer (owner) | Add actual values, get comparison + drift |
| GET | `/api/reports` | Bearer | List saved reports |
| POST | `/api/reports/training/{training_id}?format=pdf\|excel` | Bearer (owner) | Generate training report |
| POST | `/api/reports/prediction/{prediction_id}?format=pdf\|excel` | Bearer (owner) | Generate prediction report |
| GET/DELETE | `/api/reports/{id}/download`, `/api/reports/{id}` | Bearer (owner) | Download / delete |
| GET | `/api/admin/stats`, `/users`, `/activities` | Admin | Admin data |
| PATCH/DELETE | `/api/admin/users/{id}` | Admin | Change role/status, delete user |
| GET | `/api/v1/models[/{id}]` | API key or Bearer | External API |
| POST | `/api/v1/predict` | API key or Bearer | External prediction with explanations |

**Example external call**

```bash
curl -X POST "http://127.0.0.1:8000/api/v1/predict" \
  -H "X-API-Key: YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model_id": "YOUR_MODEL_ID", "inputs": {"area_sqft": 1800, "bedrooms": 3, "location": "Suburb"}}'
```

Find `model_id` via `GET /api/v1/models` or the Models page. All API predictions are saved to history.

---

## 8. Security

* Passwords: PBKDF2-HMAC-SHA256 with a per-user random salt (stdlib `hashlib.pbkdf2_hmac`), constant-time compare.
* Tokens: JWT HS256 with expiry (`ACCESS_TOKEN_EXPIRE_MINUTES`). Frontend sends `Authorization: Bearer …`.
* API keys: generated with `secrets`, shown once, stored only as SHA-256 hash, revocable.
* RBAC: every query scopes records by `user_id`; admin routes require `role == "admin"`; admins cannot disable, demote or delete themselves.
* Uploads: extension allowlist (`.csv`, `.xlsx`, `.xls`, `.json`), size limit (`MAX_UPLOAD_MB`, default 15 MB), row limits (`MAX_DATASET_ROWS`, `MAX_BATCH_ROWS`), content parsed as data only (never executed). Prediction result CSV is built and downloaded in the browser.
* SPA path traversal guard and `/api/*` unknown routes return JSON 404.
* Stored files are served only through authenticated endpoints that check ownership.
* **Before production:** set a long random `SECRET_KEY`, change `ADMIN_PASSWORD`, serve behind HTTPS, restrict `CORS_ORIGINS`, use a non-SQLite database if multiple workers are needed.

---

## 9. Docker

```bash
docker compose up --build
```

Open http://localhost:8000. The compose file stores the database, uploads, models and reports in the named volume `aipulse_storage`. Pass secrets via environment variables or an `.env` file next to `docker-compose.yml`:

```env
SECRET_KEY=replace-with-a-long-random-string
ADMIN_EMAIL=admin@yourdomain.com
ADMIN_PASSWORD=your-strong-password
```

The Dockerfile builds the frontend with Bun in stage 1 and runs FastAPI + Uvicorn on Python 3.12 in stage 2, with a healthcheck on `/api/health`.

> Cloud: any container host works (Render, Railway, Fly.io, Azure Container Apps, AWS ECS…). Set the same environment variables and expose port 8000. For persistent storage, mount a disk or use a managed PostgreSQL and set `DATABASE_URL`. The image was written for this project but was **not** built in the development environment (Docker was not run here).

---

## 10. Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `SECRET_KEY` | dev value | JWT signing key — **change in production** |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `720` | Token lifetime |
| `ENVIRONMENT` | `development` | Label; warns on default admin password in `production` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | `admin@aipulse.ai` / `Admin@12345!` | Admin seeded on first start |
| `DATABASE_URL` | `sqlite:///backend/storage/app.db` | SQLAlchemy URL |
| `STORAGE_DIR` | `backend/storage` | Uploads, models, reports, DB |
| `FRONTEND_DIST` | `frontend/dist` | Built SPA folder |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Allowed browser origins (dev server) |
| `MAX_UPLOAD_MB` | `15` | Upload size limit |
| `MAX_DATASET_ROWS` | `50000` | Dataset row limit |
| `MAX_BATCH_ROWS` | `2000` | Batch prediction row limit |

The backend reads `backend/.env` (via python-dotenv).

---

## 11. Testing

With the server running on port 8000:

```bash
.venv/Scripts/python.exe backend/scripts/smoke_test.py http://127.0.0.1:8000
```

The script registers a test user, uploads and cleans datasets, trains regression and classification runs, tests single/batch predictions, explanations, actuals and drift, reports (PDF/Excel), API keys, `/api/v1`, admin access control and unauthorized access. Success ends with `ALL SMOKE CHECKS PASSED`.

Expected duration is a few minutes because several real models are tuned with cross-validation. A full smoke run creates test records in `backend/storage/app.db`; delete `backend/storage/` (with the server stopped) for a clean database, or keep the test user's records.

---

## 12. Error handling and debugging

| Symptom | Likely cause | Fix |
|---|---|---|
| `Cannot reach the server` in the UI | Backend not running or wrong port | Start uvicorn on `127.0.0.1:8000`; in Vite dev mode keep it running so `/api` proxy works |
| Blank page at `/` in dev | Frontend not built / running from Vite wrongly | Use `npm run dev` on 5173 with backend on 8000, or `npm run build` then restart backend so it serves `frontend/dist` |
| `/api/health` shows `frontend_built: false` | `frontend/dist` missing or `FRONTEND_DIST` wrong | Run `npm run build` in `frontend/`, restart backend |
| 401 after some time | Token expired (`ACCESS_TOKEN_EXPIRE_MINUTES`) | Sign in again |
| 403 on `/admin` | Account role is not `admin` | Use the admin account or change role in DB/Admin panel |
| Upload rejected: type | File extension not in allowlist | Use `.csv`, `.xlsx`, `.xls` or `.json` |
| Upload rejected: size / rows | Over `MAX_UPLOAD_MB` / `MAX_DATASET_ROWS` | Reduce file or raise env limits |
| "Training failed" with column error | Target or feature column missing / not usable | Check the column selection; target cannot be a feature; text targets with thousands of unique values are rejected |
| Training is slow | Tuning and several models with CV | Turn tuning off, choose fewer models, or use a smaller dataset. `RandomizedSearchCV` is capped at 4 candidates × 3 folds for speed |
| XGBoost missing from results | Optional package not installed | `pip install xgboost` (if a wheel exists for your Python version) and restart; otherwise the other models are used |
| Model list has no row with `target` | Column contains too many missing values or wrong type | Clean the dataset or choose a different target |
| "Prediction failed" with feature error | Missing or invalid input for a required column | Fill every field; numeric fields must be numbers; categories must be values seen in training (unknown categories are handled but may reduce quality) |
| Batch file rejected | Columns do not match the model's features | Use the template download on the Predict page; column names are case-sensitive |
| PDF/Excel report fails | ReportLab/OpenPyXL error or empty predictions | Check server log for traceback; generate a training report first, prediction reports need a saved prediction |
| Charts empty | No compatible columns (e.g. heatmap needs 2 numeric columns) | Upload data with numeric features; classification charts need class labels |
| `database is locked` (SQLite) | Multiple writers at once | Retry; for heavy concurrent use switch to PostgreSQL via `DATABASE_URL` |
| `ModuleNotFoundError` | Packages not installed in the active venv | Run `.venv/Scripts/python.exe -m pip install -r backend/requirements.txt` and start uvicorn with the same interpreter |
| Port 8000 already in use | Old server still running | Stop it or use `--port 8001` (then set Vite proxy or open that port) |

Server logs: the uvicorn terminal prints each request and full tracebacks for unexpected errors. The API returns `{"detail": "..."}` with a readable message; the UI shows it in an error box or toast.

---

## 13. Limitations and notes

* **Optional packages:** XGBoost and SHAP are import-guarded and were not installed in the development environment (Python 3.14 wheels were unavailable). The system works fully without them; explanations use permutation importance and a model-agnostic local perturbation method instead of SHAP/LIME.
* **Training is synchronous HTTP:** a training request returns when all selected models finish. Large datasets or all models with tuning can take minutes. Use fewer models or disable tuning for quick runs.
* **SQLite** is used for development. Models are saved as joblib files under `backend/storage/models/<user_id>/`.
* **Time-series handling** is a chronological train/test split plus lag/date features — not a full forecasting library.
* **Drift monitoring** uses PSI on new prediction inputs and on actual-vs-predicted targets when actuals are added; it needs enough samples to be meaningful.
* **Report charts** are rendered server-side with matplotlib; frontend charts are Chart.js.
* The Docker image definition and compose file are provided but were not built during development.

---

## 14. Academic project checklist (Step 1–12 mapping)

1. **Architecture** — separated routers/services/models; SQLite schema; JWT auth; SPA served by API.
2. **Frontend** — React pages for every workflow, shared UI/chart components, contexts for auth, theme, toasts.
3. **Backend APIs** — versioned REST endpoints, Pydantic validation, consistent error messages.
4. **Data upload/preprocessing** — `services/data_service.py`, cleaning endpoint, quality scoring.
5. **Model training** — `services/ml_engine.py` pipelines and algorithm registry.
6. **Auto selection & evaluation** — CV mean selection, untouched test set, metrics, comparison, explanation.
7. **Prediction engine** — `services/prediction_service.py` single/batch, intervals, probabilities, explanations.
8. **Charts & analytics** — Chart.js pages, correlation heatmap, confusion matrix, ROC, feature importance, trend.
9. **Reports** — `services/reports.py` PDF + Excel with charts and 11 sections.
10. **History & DB** — saved predictions, search, actuals, drift, delete.
11. **Testing & optimization** — end-to-end smoke script, faster capped tuning, scaled-target wrappers for SVR/MLP.
12. **Deployment** — env config, Dockerfile, docker-compose, production SPA serving.
