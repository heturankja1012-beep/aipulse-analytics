"""Model training, tuning, evaluation and explanation."""
from __future__ import annotations

import math
import warnings
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.compose import ColumnTransformer, TransformedTargetRegressor
from sklearn.impute import SimpleImputer
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LinearRegression, LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    mean_absolute_error,
    mean_squared_error,
    precision_score,
    r2_score,
    recall_score,
    roc_auc_score,
    roc_curve,
)
from sklearn.model_selection import KFold, RandomizedSearchCV, StratifiedKFold, cross_validate, train_test_split
from sklearn.neighbors import KNeighborsClassifier, KNeighborsRegressor
from sklearn.neural_network import MLPClassifier, MLPRegressor
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from sklearn.svm import SVC, SVR
from sklearn.tree import DecisionTreeClassifier, DecisionTreeRegressor
from sklearn.ensemble import (
    GradientBoostingClassifier,
    GradientBoostingRegressor,
    RandomForestClassifier,
    RandomForestRegressor,
)

from .data_service import clean_dataframe, column_kind, records_from_df, _clean_value

warnings.filterwarnings("ignore", category=UserWarning)
warnings.filterwarnings("ignore", category=FutureWarning)

try:  # Optional dependency
    from xgboost import XGBClassifier, XGBRegressor

    HAS_XGBOOST = True
except Exception:  # pragma: no cover - depends on the local environment
    HAS_XGBOOST = False


class TrainingError(ValueError):
    """A user-facing training error."""


ALGO_NAMES = {
    "linear": "Linear Regression",
    "logistic": "Logistic Regression",
    "decision_tree": "Decision Tree",
    "random_forest": "Random Forest",
    "gradient_boosting": "Gradient Boosting",
    "svm": "Support Vector Machine",
    "knn": "K-Nearest Neighbors",
    "neural_network": "Neural Network (MLP)",
    "xgboost": "XGBoost",
}
REGRESSION_ORDER = ["linear", "decision_tree", "random_forest", "gradient_boosting", "svm", "knn", "neural_network", "xgboost"]
CLASSIFICATION_ORDER = ["logistic", "decision_tree", "random_forest", "gradient_boosting", "svm", "knn", "neural_network", "xgboost"]


def _base_estimator(algo: str, task: str, seed: int = 42):
    # Build only the requested estimator. Optional packages must not be touched when absent.
    if algo == "xgboost":
        if not HAS_XGBOOST:
            raise TrainingError("XGBoost is not installed in this environment.")
        if task == "regression":
            return XGBRegressor(n_estimators=250, max_depth=4, learning_rate=0.05, subsample=0.9, colsample_bytree=0.9, random_state=seed, n_jobs=-1, verbosity=0)
        return XGBClassifier(n_estimators=250, max_depth=4, learning_rate=0.05, subsample=0.9, colsample_bytree=0.9, random_state=seed, n_jobs=-1, verbosity=0, eval_metric="logloss")
    if task == "regression":
        return {
            "linear": LinearRegression(),
            "decision_tree": DecisionTreeRegressor(random_state=seed),
            "random_forest": RandomForestRegressor(n_estimators=200, random_state=seed, n_jobs=-1),
            "gradient_boosting": GradientBoostingRegressor(random_state=seed),
            # SVR and MLP are sensitive to target scale, so the target is standardised inside the estimator.
            "svm": TransformedTargetRegressor(regressor=SVR(), transformer=StandardScaler()),
            "knn": KNeighborsRegressor(),
            "neural_network": TransformedTargetRegressor(regressor=MLPRegressor(hidden_layer_sizes=(64, 32), max_iter=600, early_stopping=True, n_iter_no_change=20, random_state=seed), transformer=StandardScaler()),
        }[algo]
    return {
        "logistic": LogisticRegression(max_iter=2000, random_state=seed),
        "decision_tree": DecisionTreeClassifier(random_state=seed),
        "random_forest": RandomForestClassifier(n_estimators=200, random_state=seed, n_jobs=-1),
        "gradient_boosting": GradientBoostingClassifier(random_state=seed),
        "svm": SVC(probability=True, random_state=seed),
        "knn": KNeighborsClassifier(),
        "neural_network": MLPClassifier(hidden_layer_sizes=(64, 32), max_iter=600, early_stopping=True, n_iter_no_change=20, random_state=seed),
    }[algo]


def _param_space(algo: str, task: str) -> dict[str, list]:
    if task == "regression":
        spaces = {
            "linear": {},
            "decision_tree": {"max_depth": [None, 3, 5, 7, 10, 14], "min_samples_split": [2, 5, 10], "min_samples_leaf": [1, 2, 4]},
            "random_forest": {"n_estimators": [100, 180, 250], "max_depth": [None, 6, 10, 16], "min_samples_leaf": [1, 2, 4], "max_features": ["sqrt", 0.7, 1.0]},
            "gradient_boosting": {"n_estimators": [80, 150, 250], "learning_rate": [0.03, 0.05, 0.1], "max_depth": [2, 3, 4], "subsample": [0.8, 1.0]},
            "svm": {"regressor__C": [0.5, 1, 5, 10, 50], "regressor__gamma": ["scale", 0.1, 0.03], "regressor__epsilon": [0.05, 0.1, 0.2]},
            "knn": {"n_neighbors": [3, 5, 7, 9, 13, 17], "weights": ["uniform", "distance"], "p": [1, 2]},
            "neural_network": {"regressor__alpha": [0.0001, 0.001, 0.01], "regressor__hidden_layer_sizes": [(64,), (64, 32), (128, 64)]},
            "xgboost": {"n_estimators": [150, 250, 350], "max_depth": [3, 4, 6], "learning_rate": [0.03, 0.05, 0.1], "subsample": [0.8, 1.0], "colsample_bytree": [0.8, 1.0]},
        }
    else:
        spaces = {
            "logistic": {"C": [0.01, 0.1, 1, 10, 100], "class_weight": [None, "balanced"]},
            "decision_tree": {"criterion": ["gini", "entropy"], "max_depth": [None, 3, 5, 8, 12], "min_samples_split": [2, 5, 10], "min_samples_leaf": [1, 2, 4]},
            "random_forest": {"n_estimators": [100, 180, 250], "max_depth": [None, 6, 10, 16], "min_samples_leaf": [1, 2, 4], "max_features": ["sqrt", 0.7], "class_weight": [None, "balanced"]},
            "gradient_boosting": {"n_estimators": [80, 150, 250], "learning_rate": [0.03, 0.05, 0.1], "max_depth": [2, 3, 4], "subsample": [0.8, 1.0]},
            "svm": {"C": [0.5, 1, 5, 10, 50], "gamma": ["scale", 0.1, 0.03], "kernel": ["rbf", "linear"]},
            "knn": {"n_neighbors": [3, 5, 7, 9, 13, 17], "weights": ["uniform", "distance"], "p": [1, 2]},
            "neural_network": {"alpha": [0.0001, 0.001, 0.01], "hidden_layer_sizes": [(64,), (64, 32), (128, 64)]},
            "xgboost": {"n_estimators": [150, 250, 350], "max_depth": [3, 4, 6], "learning_rate": [0.03, 0.05, 0.1], "subsample": [0.8, 1.0], "colsample_bytree": [0.8, 1.0]},
        }
    return spaces.get(algo, {})


def detect_task(series: pd.Series) -> str:
    non_null = series.dropna()
    unique = non_null.nunique()
    if pd.api.types.is_numeric_dtype(non_null) and not pd.api.types.is_bool_dtype(non_null):
        return "regression" if unique > 10 else "classification"
    if unique <= 1:
        raise TrainingError("The target column has only one value. Choose a target with variation.")
    if unique <= 20 and unique <= max(2, int(len(non_null) * 0.05)):
        return "classification"
    raise TrainingError("Could not detect the task from the target. Choose regression or classification manually, or pick another target.")


def build_feature_meta(train_df: pd.DataFrame, features: list[str]) -> list[dict]:
    meta: list[dict] = []
    for name in features:
        series = train_df[name]
        kind = column_kind(series)
        if kind == "numeric":
            non_null = pd.to_numeric(series, errors="coerce").dropna()
            fill = float(non_null.median()) if len(non_null) else 0.0
            qs = [float(non_null.quantile(q)) for q in (0.1, 0.25, 0.5, 0.75, 0.9)] if len(non_null) else [0.0] * 5
            drift_edges = [-math.inf, qs[1], qs[2], qs[3], math.inf]
            drift_expected = [0.25, 0.25, 0.25, 0.25]
            if len(non_null):
                try:
                    counts, _ = np.histogram(non_null.to_numpy(dtype=float), bins=drift_edges)
                    drift_expected = [float(c) / max(1, len(non_null)) for c in counts]
                except Exception:
                    pass
            meta.append(
                {
                    "name": name,
                    "kind": "numeric",
                    "fill": fill,
                    "mean": float(non_null.mean()) if len(non_null) else 0.0,
                    "std": float(non_null.std()) if len(non_null) > 1 else 0.0,
                    "min": float(non_null.min()) if len(non_null) else 0.0,
                    "max": float(non_null.max()) if len(non_null) else 0.0,
                    "quantiles": qs,
                    "drift_edges": drift_edges,
                    "drift_expected": drift_expected,
                }
            )
        else:
            text = series.dropna().astype(str)
            modes = text.mode()
            fill = str(modes.iloc[0]) if len(modes) else "Missing"
            counts = text.value_counts()
            total = max(1, len(text))
            categories = [str(x) for x in counts.index[:30]]
            meta.append(
                {
                    "name": name,
                    "kind": "categorical",
                    "fill": fill,
                    "categories": categories,
                    "proportions": {str(k): round(float(v) / total, 4) for k, v in counts.head(30).items()},
                }
            )
    return meta


def prepare_features(df: pd.DataFrame, feature_meta: list[dict]) -> pd.DataFrame:
    """Convert raw values to the exact dtypes used during training."""
    out = pd.DataFrame(index=df.index)
    for item in feature_meta:
        name = item["name"]
        series = df[name] if name in df.columns else pd.Series([None] * len(df), index=df.index)
        if item["kind"] == "numeric":
            out[name] = pd.to_numeric(series, errors="coerce").astype(float)
        else:
            def cat(value: Any) -> str:
                if value is None:
                    return "Missing"
                try:
                    if pd.isna(value):
                        return "Missing"
                except (TypeError, ValueError):
                    pass
                return str(value)

            out[name] = series.map(cat).astype(object)
    return out


def make_pipeline(feature_meta: list[dict], estimator) -> Pipeline:
    numeric = [m["name"] for m in feature_meta if m["kind"] == "numeric"]
    categorical = [m["name"] for m in feature_meta if m["kind"] == "categorical"]
    transformers = []
    if numeric:
        transformers.append(("num", Pipeline([("imputer", SimpleImputer(strategy="median")), ("scaler", StandardScaler())]), numeric))
    if categorical:
        transformers.append(
            (
                "cat",
                Pipeline(
                    [
                        ("imputer", SimpleImputer(strategy="constant", fill_value="Missing")),
                        ("onehot", OneHotEncoder(handle_unknown="ignore", sparse_output=False, max_categories=30)),
                    ]
                ),
                categorical,
            )
        )
    preprocess = ColumnTransformer(transformers, remainder="drop", sparse_threshold=0)
    return Pipeline([("preprocess", preprocess), ("model", estimator)])


def _round(value: Any, digits: int = 4) -> Any:
    if value is None:
        return None
    if isinstance(value, (int, np.integer)):
        return int(value)
    try:
        number = float(value)
    except (TypeError, ValueError):
        return value
    if math.isnan(number) or math.isinf(number):
        return None
    return round(number, digits)


def _stringify_label(value) -> str:
    """Turn a class value into a clean text label (1.0 -> "1", not "1.0")."""
    if isinstance(value, (bool, np.bool_)):
        return str(bool(value))
    if isinstance(value, (int, np.integer)):
        return str(int(value))
    if isinstance(value, (float, np.floating)):
        number = float(value)
        if math.isfinite(number) and number.is_integer():
            return str(int(number))
        return str(number)
    text = str(value).strip()
    try:
        number = float(text)
        if math.isfinite(number) and number.is_integer() and text.lower() not in ("nan", "inf", "-inf", "+inf"):
            return str(int(number))
    except ValueError:
        pass
    return text


def _regression_metrics(y_true, y_pred) -> dict:
    mae = float(mean_absolute_error(y_true, y_pred))
    mse = float(mean_squared_error(y_true, y_pred))
    mape = None
    try:
        nonzero = np.abs(y_true) > 1e-9
        if nonzero.any():
            mape = float(np.mean(np.abs((y_true[nonzero] - y_pred[nonzero]) / y_true[nonzero])) * 100)
    except Exception:
        mape = None
    return {
        "mae": _round(mae),
        "mse": _round(mse),
        "rmse": _round(math.sqrt(mse)),
        "r2": _round(r2_score(y_true, y_pred)),
        "mape": _round(mape, 2),
    }


def _classification_metrics(y_true, y_pred, proba, classes) -> dict:
    try:
        cm = confusion_matrix(y_true, y_pred, labels=classes)
        cm_list = [[int(v) for v in row] for row in cm]
    except Exception:
        cm_list = []
    roc_auc = None
    if proba is not None:
        try:
            if len(classes) == 2:
                roc_auc = float(roc_auc_score(y_true, proba[:, 1], pos_label=classes[1]))
            elif len(classes) > 2:
                roc_auc = float(roc_auc_score(y_true, proba, multi_class="ovr", average="weighted", labels=classes))
        except Exception:
            roc_auc = None
    return {
        "accuracy": _round(accuracy_score(y_true, y_pred)),
        "precision": _round(precision_score(y_true, y_pred, average="weighted", zero_division=0)),
        "recall": _round(recall_score(y_true, y_pred, average="weighted", zero_division=0)),
        "f1": _round(f1_score(y_true, y_pred, average="weighted", zero_division=0)),
        "roc_auc": _round(roc_auc),
        "confusion_matrix": cm_list,
    }


def _primary_value(metrics: dict, task: str) -> float | None:
    return metrics.get("r2") if task == "regression" else metrics.get("accuracy")


def _safe_proba(pipeline: Pipeline, X: pd.DataFrame) -> np.ndarray | None:
    try:
        if hasattr(pipeline, "predict_proba"):
            return pipeline.predict_proba(X)
    except Exception:
        return None
    return None


def _plot_sample(rows: list[dict], limit: int = 250) -> list[dict]:
    if len(rows) <= limit:
        return rows
    idx = np.linspace(0, len(rows) - 1, limit).astype(int)
    return [rows[i] for i in idx]


def train_models(
    df: pd.DataFrame,
    config: dict,
    run_id: str,
    model_dir: Path,
) -> dict:
    """Train, tune, compare and explain models.

    config keys: target_column, feature_columns, task_type, model_mode,
    selected_models, tune, time_column, name.
    """
    model_dir.mkdir(parents=True, exist_ok=True)
    target = config["target_column"]
    if target not in df.columns:
        raise TrainingError(f"Target column '{target}' was not found in the dataset.")
    tune = bool(config.get("tune", True))
    time_column = config.get("time_column") or None
    if time_column and (time_column not in df.columns or time_column == target):
        raise TrainingError("Choose a valid time column that is not the target.")
    if time_column in (config.get("feature_columns") or []):
        raise TrainingError("The time column cannot also be a feature.")

    raw_rows, raw_cols = df.shape
    # Clean in-memory. Feature selection is applied after cleaning so dropped columns are reported.
    clean, cleaning_summary = clean_dataframe(
        df,
        {
            "drop_duplicates": True,
            "drop_missing_target": True,
            "missing_strategy": "auto",
            "drop_high_missing": True,
            "high_missing_threshold": 0.6,
        },
        target_column=target,
    )

    task = config.get("task_type", "auto")
    if task == "auto":
        task = detect_task(clean[target])
    if task not in ("regression", "classification"):
        raise TrainingError("Task type must be regression or classification.")

    y_raw = clean[target]
    if task == "regression":
        y_series = pd.to_numeric(y_raw, errors="coerce")
        valid = y_series.notna()
        clean = clean.loc[valid].reset_index(drop=True)
        y_series = y_series.loc[valid].reset_index(drop=True)
        if len(clean) < 12:
            raise TrainingError("Regression needs at least 12 valid rows after cleaning. Add more data.")
        y = y_series.astype(float)
        target_kind = "numeric"
    else:
        valid = y_raw.notna()
        clean = clean.loc[valid].reset_index(drop=True)
        y = y_raw.loc[valid].map(_stringify_label).reset_index(drop=True)
        if len(clean) < 10:
            raise TrainingError("Classification needs at least 10 valid rows after cleaning. Add more data.")
        counts = y.value_counts()
        if len(counts) < 2:
            raise TrainingError("Classification needs at least two classes in the target.")
        if counts.min() < 2:
            raise TrainingError("Each target class needs at least 2 rows. Add more examples for rare classes.")
        target_kind = "categorical"

    # Choose features.
    requested = config.get("feature_columns") or []
    excluded: list[dict] = []
    if requested:
        invalid = [c for c in requested if c not in clean.columns]
        if invalid:
            raise TrainingError("These feature columns were not found after cleaning: " + ", ".join(invalid))
        if target in requested:
            raise TrainingError("The target column cannot be used as a feature.")
        features = [c for c in requested if c != target and c != time_column]
        if not features:
            raise TrainingError("Select at least one feature column.")
    else:
        features = []
        n = len(clean)
        for col in clean.columns:
            if col in (target, time_column):
                continue
            if clean[col].nunique(dropna=True) <= 1:
                excluded.append({"column": col, "reason": "Constant column (only one value)."})
                continue
            kind = column_kind(clean[col])
            if kind == "datetime":
                excluded.append({"column": col, "reason": "Date/time column. Select a time column to chart forecasts."})
                continue
            if kind == "categorical":
                unique = clean[col].nunique(dropna=True)
                if unique > 40 and unique / max(1, n) > 0.3:
                    excluded.append({"column": col, "reason": "High-cardinality text or ID column."})
                    continue
            features.append(col)
        if not features:
            raise TrainingError("No usable feature columns were found. Select features manually.")

    # Drop rows where every selected feature is missing.
    feature_frame = clean[features].copy()
    all_missing = feature_frame.isna().all(axis=1)
    if all_missing.any():
        clean = clean.loc[~all_missing].reset_index(drop=True)
        y = y.loc[~all_missing].reset_index(drop=True)
        feature_frame = clean[features].copy()
    if len(clean) < 10:
        raise TrainingError("Too few complete rows remain after cleaning. Add more data or change features.")

    # Train/test split. Classification is stratified when possible.
    n = len(clean)
    test_size = 0.2 if n >= 30 else max(2, int(round(n * 0.25)))
    stratify = y if (task == "classification" and y.value_counts().min() >= 2 and n >= 20) else None
    try:
        X_train, X_test, y_train, y_test = train_test_split(
            feature_frame, y, test_size=test_size, random_state=42, stratify=stratify
        )
    except ValueError:
        X_train, X_test, y_train, y_test = train_test_split(feature_frame, y, test_size=test_size, random_state=42)
    if len(X_train) < 6 or len(X_test) < 2:
        raise TrainingError("Not enough rows for a train/test split. Add more data.")
    test_original_index = X_test.index.tolist()
    X_train = X_train.reset_index(drop=True)
    X_test = X_test.reset_index(drop=True)
    y_train = y_train.reset_index(drop=True)
    y_test = y_test.reset_index(drop=True)

    feature_meta = build_feature_meta(X_train, features)
    meta_by_name = {m["name"]: m for m in feature_meta}
    numeric_features = [f for f in features if meta_by_name[f]["kind"] == "numeric"]
    categorical_features = [f for f in features if meta_by_name[f]["kind"] == "categorical"]
    X_train_prepared = prepare_features(X_train, feature_meta)
    X_test_prepared = prepare_features(X_test, feature_meta)

    classes: list[str] = sorted(y.unique().tolist()) if task == "classification" else []
    if task == "classification":
        min_class = int(y_train.value_counts().min())
        n_splits = max(2, min(3, min_class))
        cv = StratifiedKFold(n_splits=n_splits, shuffle=True, random_state=42)
        scoring = "roc_auc" if len(classes) == 2 else "f1_weighted"
        primary_metric = "accuracy"
    else:
        n_splits = max(2, min(3, len(X_train) // 10))
        cv = KFold(n_splits=n_splits, shuffle=True, random_state=42)
        scoring = "r2"
        primary_metric = "r2"

    order = REGRESSION_ORDER if task == "regression" else CLASSIFICATION_ORDER
    available = [a for a in order if (a != "xgboost" or HAS_XGBOOST)]
    skipped: list[str] = []
    if "xgboost" not in available:
        skipped.append("XGBoost (optional package is not installed)")
    # Keep training time reasonable on large data.
    if len(clean) > 4000:
        for slow in ("svm", "neural_network"):
            if slow in available:
                available.remove(slow)
                skipped.append(f"{ALGO_NAMES[slow]} (skipped for large datasets)")
    if len(clean) > 12000 and "knn" in available:
        available.remove("knn")
        skipped.append("K-Nearest Neighbors (skipped for large datasets)")

    if config.get("model_mode") == "manual":
        selected = [a for a in (config.get("selected_models") or []) if a in available]
        if not selected:
            raise TrainingError("Select at least one available model, or use automatic model selection.")
        candidates = selected
    else:
        candidates = available
    if not candidates:
        raise TrainingError("No models are available for this task.")

    results: list[dict] = []
    fitted: dict[str, dict] = {}
    for algo in candidates:
        base = _base_estimator(algo, task)
        pipeline = make_pipeline(feature_meta, base)
        space = _param_space(algo, task) if tune else {}
        param_grid = {f"model__{k}": v for k, v in space.items()}
        tuning_used = False
        if tune and param_grid:
            total = 1
            for values in param_grid.values():
                total *= len(values)
            search = RandomizedSearchCV(
                pipeline,
                param_distributions=param_grid,
                n_iter=min(4, total),
                scoring=scoring,
                cv=cv,
                random_state=42,
                n_jobs=1,
                refit=True,
                error_score="raise",
            )
            try:
                search.fit(X_train_prepared, y_train)
            except Exception as exc:
                skipped.append(f"{ALGO_NAMES[algo]} (failed during tuning: {exc})")
                continue
            estimator = search.best_estimator_
            best_params = {k.replace("model__", ""): _jsonable(v) for k, v in search.best_params_.items()}
            tuning_used = True
        else:
            try:
                pipeline.fit(X_train_prepared, y_train)
            except Exception as exc:
                skipped.append(f"{ALGO_NAMES[algo]} (failed to train: {exc})")
                continue
            estimator = pipeline
            best_params = {}

        # Cross-validation on the training split only. The test split stays untouched.
        try:
            cv_result = cross_validate(
                clone(estimator), X_train_prepared, y_train, cv=cv, scoring=scoring, return_train_score=True, n_jobs=1
            )
            cv_scores = [float(v) for v in cv_result["test_score"]]
            cv_summary = {
                "mean": _round(float(np.mean(cv_scores))),
                "std": _round(float(np.std(cv_scores))),
                "folds": [_round(v) for v in cv_scores],
                "train_mean": _round(float(np.mean(cv_result["train_score"]))),
                "scoring": scoring,
                "n_splits": n_splits,
            }
        except Exception:
            cv_summary = {"mean": None, "std": None, "folds": [], "train_mean": None, "scoring": scoring, "n_splits": n_splits}

        train_pred = estimator.predict(X_train_prepared)
        test_pred = estimator.predict(X_test_prepared)
        proba = _safe_proba(estimator, X_test_prepared) if task == "classification" else None
        if task == "classification":
            train_proba = _safe_proba(estimator, X_train_prepared)
            train_metrics = _classification_metrics(y_train, train_pred, train_proba, classes)
            test_metrics = _classification_metrics(y_test, test_pred, proba, classes)
        else:
            train_metrics = _regression_metrics(y_train.to_numpy(dtype=float), np.asarray(train_pred, dtype=float))
            test_metrics = _regression_metrics(y_test.to_numpy(dtype=float), np.asarray(test_pred, dtype=float))
        test_metrics["confusion_labels"] = [c for c in classes if c in set(y_test.tolist()) | set(test_pred.tolist())] if task == "classification" else []

        # Store predictions for charts. Keep original row positions to align time values.
        test_index = test_original_index
        if task == "regression":
            rows = []
            for pos, (idx, actual, pred) in enumerate(zip(test_index, y_test.tolist(), np.asarray(test_pred, dtype=float))):
                rows.append({"index": pos, "actual": _round(actual, 4), "predicted": _round(pred, 4)})
        else:
            rows = []
            for pos, (actual, pred) in enumerate(zip(y_test.tolist(), test_pred.tolist())):
                rows.append({"index": pos, "actual": str(actual), "predicted": str(pred), "confidence": _round(float(np.max(proba[pos])), 4) if proba is not None else None})

        bundle = {
            "pipeline": estimator,
            "feature_meta": feature_meta,
            "features": features,
            "task_type": task,
            "target": target,
            "target_kind": target_kind,
            "classes": classes,
            "algorithm": algo,
            "model_name": ALGO_NAMES[algo],
            "tuned": tuning_used,
            "params": best_params,
            "cv": cv_summary,
            "run_id": run_id,
            "time_column": time_column,
        }
        artifact_path = model_dir / f"{run_id}_{algo}.joblib"
        joblib.dump(bundle, artifact_path)
        item = {
            "algorithm": algo,
            "name": ALGO_NAMES[algo],
            "artifact_path": str(artifact_path),
            "metrics": test_metrics,
            "train_metrics": train_metrics,
            "cv": cv_summary,
            "params": best_params,
            "test_pred": test_pred,
            "test_proba": proba,
            "test_rows": rows,
            "estimator": estimator,
            "bundle": bundle,
            "test_index": test_original_index,
        }
        results.append(item)
        fitted[algo] = item

    if not results:
        raise TrainingError("No model could be trained. " + ("; ".join(skipped) if skipped else "Check the dataset."))

    # Best model: highest cross-validation mean; the held-out test set is only for reporting.
    def score_key(item: dict) -> tuple[float, float]:
        cv_mean = item["cv"].get("mean")
        test_val = _primary_value(item["metrics"], task)
        return (
            float(cv_mean) if cv_mean is not None else -math.inf,
            float(test_val) if test_val is not None else -math.inf,
        )

    best = max(results, key=score_key)
    for item in results:
        item["is_best"] = item is best

    # Overfitting diagnostics and explanations.
    overfit_gap = None
    if best["cv"].get("train_mean") is not None and best["cv"].get("mean") is not None:
        overfit_gap = float(best["cv"]["train_mean"]) - float(best["cv"]["mean"])

    # Permutation importance on the held-out test set (bounded for speed).
    importance_rows: list[dict] = []
    try:
        n_perm = min(len(X_test_prepared), 400)
        X_perm = X_test_prepared.iloc[:n_perm]
        y_perm = y_test.iloc[:n_perm]
        perm = permutation_importance(
            best["estimator"], X_perm, y_perm, scoring="r2" if task == "regression" else "accuracy",
            n_repeats=3, random_state=42, n_jobs=1
        )
        for name, mean, std in zip(features, perm.importances_mean, perm.importances_std):
            importance_rows.append({"feature": name, "importance": _round(float(mean), 5), "std": _round(float(std), 5)})
        importance_rows.sort(key=lambda r: r["importance"] if r["importance"] is not None else -999, reverse=True)
        importance_rows = importance_rows[:15]
    except Exception:
        importance_rows = []
    if not importance_rows:
        # Fallback: native feature importance aggregated to original columns.
        try:
            est = best["estimator"].named_steps["model"]
            raw = getattr(est, "feature_importances_", None)
            names = best["estimator"].named_steps["preprocess"].get_feature_names_out()
            totals: dict[str, float] = {}
            if raw is not None:
                for fname, value in zip(names, raw):
                    source = next((f for f in sorted(features, key=len, reverse=True) if fname.endswith(f) or f"__{f}_" in fname), None)
                    if source:
                        totals[source] = totals.get(source, 0.0) + abs(float(value))
                total = sum(totals.values()) or 1.0
                importance_rows = [{"feature": k, "importance": _round(v / total, 5), "std": 0.0} for k, v in sorted(totals.items(), key=lambda kv: -kv[1])[:15]]
        except Exception:
            importance_rows = []

    # Build charts from the best model.
    charts = _build_charts(best, task, classes, features, feature_meta, X_test, y_test, clean, time_column, test_index)
    charts["cv"] = [{"model": r["name"], "mean": r["cv"].get("mean"), "std": r["cv"].get("std")} for r in results]
    charts["feature_importance"] = importance_rows
    numeric_for_corr = [c for c in clean.columns if pd.api.types.is_numeric_dtype(clean[c]) and not pd.api.types.is_bool_dtype(clean[c])][:12]
    if len(numeric_for_corr) >= 2:
        corr = clean[numeric_for_corr].corr(numeric_only=True).fillna(0)
        charts["correlation"] = {"columns": numeric_for_corr, "matrix": [[round(float(v), 3) for v in row] for row in corr.to_numpy()]}
    else:
        charts["correlation"] = {"columns": [], "matrix": []}

    # Uncertainty for regression from test residuals.
    if task == "regression":
        test_residuals = y_test.to_numpy(dtype=float) - np.asarray(best["test_pred"], dtype=float)
        residual_std = float(np.std(test_residuals, ddof=1)) if len(test_residuals) > 1 else float(np.std(test_residuals))
        residual_std = max(residual_std, 1e-9)
        abs_res = np.sort(np.abs(test_residuals))
        q95 = float(np.quantile(abs_res, 0.95)) if len(abs_res) else 1.96 * residual_std
        best["bundle"]["residual_std"] = residual_std
        best["bundle"]["residual_q95"] = q95
        joblib.dump(best["bundle"], best["artifact_path"])
    else:
        residual_std = None
        q95 = None

    # Feature impact ranking in plain words.
    best_test_score = _primary_value(best["metrics"], task)
    best_cv = best["cv"].get("mean")
    runner_up = sorted([r for r in results if r is not best], key=score_key, reverse=True)
    explanation = _explain_best(best, task, results, runner_up, best_cv, best_test_score, importance_rows, overfit_gap, tune)
    limitations = _limitations(task, len(clean), overfit_gap, best, classes, importance_rows, skipped)
    recommendations = _recommendations(task, best, overfit_gap, len(clean), classes, importance_rows, skipped)

    preprocessing = {
        "rows_raw": int(raw_rows),
        "columns_raw": int(raw_cols),
        "rows_after_cleaning": int(cleaning_summary["rows_after"]),
        "rows_used": int(len(clean)),
        "train_rows": int(len(X_train)),
        "test_rows": int(len(X_test)),
        "test_pct": round(len(X_test) / max(1, len(clean)) * 100, 1),
        "duplicates_removed": int(cleaning_summary["duplicates_removed"]),
        "missing_cells_before": int(cleaning_summary["missing_cells_before"]),
        "missing_cells_after_cleaning": int(cleaning_summary["missing_cells_after"]),
        "columns_dropped": cleaning_summary["columns_dropped"],
        "features_numeric": numeric_features,
        "features_categorical": categorical_features,
        "excluded_columns": excluded,
        "skipped_models": skipped,
        "target_classes": classes,
        "target_kind": target_kind,
        "time_column": time_column,
        "cv_folds": n_splits,
        "tuning": "Randomized search with up to 4 candidates per model and 3-fold cross-validation where data allows." if tune else "Tuning was off. Models use their default settings.",
        "split": "Random 80/20 train/test split (stratified for classification). The test set is held out from tuning and model selection.",
        "imputation": "Numeric missing values use the training median. Categorical missing values use the label 'Missing'. Standard scaling and one-hot encoding are applied inside each pipeline to prevent data leakage.",
        "selection_rule": "The best model has the highest mean cross-validation score. Test scores are reported separately.",
    }

    models_out = [
        {
            "algorithm": item["algorithm"],
            "name": item["name"],
            "artifact_path": item["artifact_path"],
            "is_best": item["is_best"],
            "metrics": item["metrics"],
            "train_metrics": item["train_metrics"],
            "cv": item["cv"],
            "params": item["params"],
        }
        for item in results
    ]
    summary = {
        "task_type": task,
        "target_column": target,
        "primary_metric": primary_metric,
        "best_algorithm": best["algorithm"],
        "best_model_name": best["name"],
        "best_test_score": _round(best_test_score),
        "best_cv_mean": _round(best_cv),
        "best_cv_std": best["cv"].get("std"),
        "best_metrics": best["metrics"],
        "train_metrics": best["train_metrics"],
        "overfit_gap": _round(overfit_gap),
        "residual_std": _round(residual_std),
        "residual_q95": _round(q95),
        "model_count": len(results),
        "top_features": [r["feature"] for r in importance_rows[:5]],
        "classes": classes,
    }
    return {
        "task_type": task,
        "primary_metric": primary_metric,
        "best_algorithm": best["algorithm"],
        "best_model_name": best["name"],
        "explanation": explanation,
        "limitations": limitations,
        "recommendations": recommendations,
        "preprocessing": preprocessing,
        "charts": charts,
        "feature_importance": importance_rows,
        "metrics_summary": summary,
        "models": models_out,
    }


def _jsonable(value: Any) -> Any:
    if isinstance(value, (np.integer,)):
        return int(value)
    if isinstance(value, (np.floating,)):
        return float(value)
    if isinstance(value, (np.bool_,)):
        return bool(value)
    if isinstance(value, tuple):
        return [_jsonable(v) for v in value]
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    return str(value)


def _build_charts(best, task, classes, features, feature_meta, X_test, y_test, clean, time_column, test_index) -> dict:
    charts: dict[str, Any] = {}
    estimator = best["estimator"]
    rows = best["test_rows"]

    # Original time values for the test rows, aligned by position.
    time_values: list[str | None] = [None] * len(rows)
    if time_column and time_column in clean.columns:
        parsed = pd.to_datetime(clean[time_column], errors="coerce")
        for pos, idx in enumerate(test_index):
            if 0 <= idx < len(parsed) and not pd.isna(parsed.iloc[idx]):
                time_values[pos] = parsed.iloc[idx].isoformat()

    if task == "regression":
        charts["actual_vs_predicted"] = _plot_sample([{**r, "time": time_values[i]} for i, r in enumerate(rows)])
        charts["residuals"] = _plot_sample(
            [{"predicted": r["predicted"], "residual": _round((r["actual"] or 0) - (r["predicted"] or 0), 4)} for r in rows]
        )
        # Distribution: overlay actual and predicted using shared bins.
        actual = np.array([r["actual"] for r in rows], dtype=float)
        predicted = np.array([r["predicted"] for r in rows], dtype=float)
        try:
            combined = np.concatenate([actual, predicted])
            counts, edges = np.histogram(combined, bins=min(12, max(4, int(math.sqrt(len(combined))))))
            a_counts, _ = np.histogram(actual, bins=edges)
            p_counts, _ = np.histogram(predicted, bins=edges)
            charts["distribution"] = {
                "labels": [f"{edges[i]:.2f} – {edges[i + 1]:.2f}" for i in range(len(counts))],
                "actual": [int(v) for v in a_counts],
                "predicted": [int(v) for v in p_counts],
            }
        except Exception:
            charts["distribution"] = {"labels": [], "actual": [], "predicted": []}
    else:
        labels = [c for c in classes if c in set(y_test.tolist()) | set(r["predicted"] for r in rows)]
        matrix = best["metrics"].get("confusion_matrix") or []
        # The best model's stored matrix follows `classes`, so keep that label order.
        if len(matrix) == len(classes):
            label_order = classes
        else:
            label_order = labels
        charts["confusion_matrix"] = {"labels": [str(c) for c in label_order], "matrix": matrix}
        actual_counts = [sum(1 for v in y_test.tolist() if str(v) == str(c)) for c in label_order]
        pred_counts = [sum(1 for r in rows if str(r["predicted"]) == str(c)) for c in label_order]
        charts["distribution"] = {"labels": [str(c) for c in label_order], "actual": actual_counts, "predicted": pred_counts}
        # ROC curve for binary classification.
        proba = best.get("test_proba")
        if len(classes) == 2 and proba is not None:
            try:
                y_bin = (np.array(y_test.astype(str)) == classes[1]).astype(int)
                fpr, tpr, _ = roc_curve(y_bin, proba[:, 1])
                step = max(1, len(fpr) // 80)
                charts["roc"] = {
                    "fpr": [round(float(v), 4) for v in fpr[::step]],
                    "tpr": [round(float(v), 4) for v in tpr[::step]],
                    "auc": best["metrics"].get("roc_auc"),
                }
                if charts["roc"]["fpr"][-1] != 1.0:
                    charts["roc"]["fpr"].append(1.0)
                    charts["roc"]["tpr"].append(1.0)
            except Exception:
                pass

    if time_column:
        timed = []
        for i, r in enumerate(rows):
            if time_values[i]:
                timed.append({"time": time_values[i], "actual": r["actual"], "predicted": r["predicted"]})
        timed.sort(key=lambda r: r["time"])
        charts["time_series"] = _plot_sample(timed, 300)
    else:
        charts["time_series"] = []

    return charts


def _explain_best(best, task, results, runner_up, best_cv, best_test_score, importance, overfit_gap, tune) -> str:
    metric_label = "R²" if task == "regression" else "accuracy"
    parts = [f"{best['name']} is the selected model. It has the highest mean cross-validation {metric_label} ({_fmt(best_cv)}) among {len(results)} trained model(s)."]
    if best_test_score is not None:
        parts.append(f"On the held-out test set it reaches {metric_label} = {_fmt(best_test_score)}.")
    if runner_up:
        second = runner_up[0]
        gap = None
        if best_cv is not None and second["cv"].get("mean") is not None:
            gap = float(best_cv) - float(second["cv"].get("mean"))
        if gap is not None and gap < 0.005:
            parts.append(f"{second['name']} is almost tied (difference {gap:.4f}). Prefer the simpler model if inference speed or interpretation matters.")
        elif gap is not None:
            parts.append(f"It leads {second['name']} by {gap:.4f} in cross-validation {metric_label}.")
    if importance:
        top = [r["feature"] for r in importance[:3] if r["importance"] is not None and r["importance"] > 0]
        if top:
            parts.append("The most influential features are " + ", ".join(top) + ".")
    if overfit_gap is not None and overfit_gap > 0.12:
        parts.append(f"The training-to-validation gap is {overfit_gap:.3f}. This suggests some overfitting, so expect new data to score lower.")
    elif overfit_gap is not None:
        parts.append("Training and cross-validation scores are close, so there is no strong sign of overfitting.")
    if not tune:
        parts.append("Hyperparameter tuning was off for this run.")
    parts.append("Cross-validation guides model selection; the test set is an independent estimate. Real-world accuracy can still be lower when new data differs from the training data.")
    return " ".join(parts)


def _fmt(value: Any) -> str:
    if value is None:
        return "n/a"
    return f"{float(value):.4f}"


def _limitations(task, rows, overfit_gap, best, classes, importance, skipped) -> list[str]:
    items = [
        "No model can guarantee 100% accuracy. Scores are estimates from historical data, not a promise of future results.",
        "The model learns patterns in the supplied dataset. It does not know causes or events that are not in the data.",
        "Predictions are less reliable for input values far outside the range seen during training.",
    ]
    if rows < 300:
        items.append(f"The dataset is small ({rows} rows after cleaning). Metrics can change a lot with a different train/test split.")
    if overfit_gap is not None and overfit_gap > 0.12:
        items.append(f"The selected model shows a train-to-validation gap of {overfit_gap:.3f}. It may overfit; collect more data or use stronger regularization.")
    if best["metrics"].get("r2") is not None and task == "regression" and best["metrics"]["r2"] < 0.5:
        items.append("The best R² score is below 0.5. The current features explain only part of the variation in the target.")
    if task == "classification":
        items.append("Predicted probabilities are model estimates. They are often overconfident and should be calibrated before high-stakes use.")
        if len(classes) > 2:
            items.append("Precision, recall and F1 use a weighted average across classes. Check per-class results if some classes matter more.")
        if any(v is None for v in [best["metrics"].get("roc_auc")]):
            items.append("ROC-AUC could not be computed for this run (for example, a class is missing from the test set).")
    items.append("Categorical values not seen in training are ignored by the encoder. They can reduce prediction quality.")
    if skipped:
        items.append("Some models were skipped: " + "; ".join(skipped) + ".")
    return items


def _recommendations(task, best, overfit_gap, rows, classes, importance, skipped) -> list[str]:
    items = ["Validate the model on new, recent records before you rely on it for decisions."]
    metric = best["metrics"].get("r2") if task == "regression" else best["metrics"].get("accuracy")
    if metric is not None and metric < 0.7:
        items.append("Add more informative features or more rows. Review the feature importance chart to see which inputs matter.")
    if overfit_gap is not None and overfit_gap > 0.12:
        items.append("Reduce model complexity, increase regularization, or collect more training data to close the overfitting gap.")
    if rows < 500:
        items.append("Collect at least a few hundred rows per important pattern to make the evaluation more stable.")
    if task == "classification" and classes and len(classes) <= 12:
        items.append("Review the confusion matrix to find the classes that are often confused, then improve data quality for those classes.")
    if not skipped:
        items.append("Try the manual model option to compare a simpler model. A simpler model can be easier to explain and maintain.")
    items.append("Use the drift check when new data arrives. Retrain if important features shift.")
    return items


def _fmt_metric_name(metric: str) -> str:
    return {"r2": "R² Score", "accuracy": "Accuracy", "roc_auc": "ROC-AUC"}.get(metric, metric.replace("_", " ").title())
