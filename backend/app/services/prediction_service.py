"""Prediction, local explanation, actual comparison and drift monitoring."""
from __future__ import annotations

import math
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.metrics import accuracy_score, mean_absolute_error, mean_squared_error, r2_score

from .ml_engine import prepare_features


class PredictionError(ValueError):
    """A user-facing prediction error."""


def _round(value: Any, digits: int = 6) -> Any:
    if value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return value
    if math.isnan(number) or math.isinf(number):
        return None
    return round(number, digits)


def _fmt_value(value: Any) -> str:
    if value is None:
        return "missing"
    if isinstance(value, (int, float, np.integer, np.floating)):
        number = float(value)
        if number.is_integer():
            return f"{int(number):,}"
        return f"{number:,.4g}"
    return str(value)


def _norm_label(value: Any) -> str:
    """Normalize a class label so 1, "1" and "1.0" compare as equal."""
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


def _labels_match(actual: Any, predicted: Any) -> bool:
    return _norm_label(actual) == _norm_label(predicted)


def load_bundle(model) -> dict:
    path = Path(model.artifact_path)
    if not path.exists():
        raise PredictionError("The saved model file is missing. Train the model again.")
    try:
        return joblib.load(path)
    except Exception as exc:
        raise PredictionError(f"Could not load the trained model: {exc}") from exc


def _one_result(bundle: dict, pipeline, X: pd.DataFrame) -> dict:
    task = bundle["task_type"]
    if task == "regression":
        value = float(pipeline.predict(X)[0])
        z = 1.96
        std = bundle.get("residual_std")
        lower = value - z * float(std) if std is not None else None
        upper = value + z * float(std) if std is not None else None
        return {
            "task_type": "regression",
            "value": _round(value, 6),
            "interval_lower": _round(lower, 6),
            "interval_upper": _round(upper, 6),
            "interval_pct": 95 if std is not None else None,
            "confidence": None,
            "target": bundle["target"],
        }

    label = str(pipeline.predict(X)[0])
    proba = None
    try:
        if hasattr(pipeline, "predict_proba"):
            proba = pipeline.predict_proba(X)[0]
    except Exception:
        proba = None
    classes = list(bundle.get("classes") or [])
    probabilities: list[dict] = []
    confidence = None
    margin = None
    if proba is not None and len(classes) == len(proba):
        pairs = sorted(zip(classes, [float(p) for p in proba]), key=lambda kv: kv[1], reverse=True)
        probabilities = [{"label": str(k), "probability": _round(v, 4)} for k, v in pairs]
        # Trust the label predicted by the pipeline, but align its probability.
        match = next((p for p in pairs if str(p[0]) == label), pairs[0])
        confidence = float(match[1])
        margin = float(pairs[0][1] - pairs[1][1]) if len(pairs) > 1 else None
    return {
        "task_type": "classification",
        "label": label,
        "probability": _round(confidence, 4),
        "confidence": _round(confidence, 4),
        "margin": _round(margin, 4),
        "probabilities": probabilities,
        "target": bundle["target"],
    }


def prepare_single_inputs(bundle: dict, inputs: dict[str, Any]) -> tuple[pd.DataFrame, list[str]]:
    if not isinstance(inputs, dict):
        raise PredictionError("Inputs must be an object with feature names and values.")
    warnings: list[str] = []
    meta = bundle["feature_meta"]
    values: dict[str, Any] = {}
    for item in meta:
        name = item["name"]
        if name not in inputs or inputs[name] is None:
            raise PredictionError(f"Enter a value for '{name}'.")
        raw = inputs[name]
        if item["kind"] == "numeric":
            if isinstance(raw, bool):
                raise PredictionError(f"'{name}' must be a number.")
            if isinstance(raw, str) and raw.strip() == "":
                raise PredictionError(f"'{name}' must be a number.")
            try:
                number = float(str(raw).strip()) if isinstance(raw, str) else float(raw)
            except (TypeError, ValueError):
                raise PredictionError(f"'{name}' must be a number.") from None
            if not math.isfinite(number):
                raise PredictionError(f"'{name}' must be a finite number.")
            low, high = item.get("min"), item.get("max")
            if low is not None and high is not None and (number < low or number > high):
                warnings.append(f"{name} = {_fmt_value(number)} is outside the training range ({_fmt_value(low)} to {_fmt_value(high)}). The prediction is less reliable there.")
            values[name] = number
        else:
            text = str(raw).strip()
            if text == "":
                values[name] = "Missing"
                warnings.append(f"{name} was empty. The model uses its missing-value category.")
            else:
                values[name] = text
                categories = item.get("categories") or []
                if categories and text not in categories:
                    warnings.append(f"'{text}' for {name} was not seen in training. The model ignores this category value.")
    meta_names = [m["name"] for m in meta]
    frame = pd.DataFrame([{name: values.get(name) for name in meta_names}])
    prepared = prepare_features(frame, meta)
    return prepared, warnings


def explain_single(bundle: dict, X_prepared: pd.DataFrame, result: dict) -> list[dict]:
    """Model-agnostic local explanation by replacing one feature at a time."""
    pipeline = bundle["pipeline"]
    meta = bundle["feature_meta"]
    task = bundle["task_type"]
    baseline_values = {m["name"]: m["fill"] for m in meta}
    X_base = prepare_features(pd.DataFrame([baseline_values]), meta)

    if task == "regression":
        full_value = float(pipeline.predict(X_prepared)[0])

        def score(frame: pd.DataFrame) -> float:
            return float(pipeline.predict(frame)[0])

        unit = f"{bundle['target']} units"
    else:
        classes = list(bundle.get("classes") or [])
        label = str(result.get("label"))
        class_index = classes.index(label) if label in classes else 0

        def score(frame: pd.DataFrame) -> float:
            try:
                proba = pipeline.predict_proba(frame)
                return float(proba[0, class_index])
            except Exception:
                return 1.0 if str(pipeline.predict(frame)[0]) == label else 0.0

        full_value = score(X_prepared)
        unit = "percentage points"

    raw_rows: list[dict] = []
    for item in meta:
        name = item["name"]
        alt = X_prepared.copy()
        typical = X_base[name].iloc[0] if name in X_base.columns else None
        alt[name] = typical
        try:
            alt_score = score(alt)
        except Exception:
            alt_score = full_value
        contribution = full_value - alt_score
        raw_rows.append(
            {
                "feature": name,
                "input_value": result.get("_raw_inputs", {}).get(name),
                "typical_value": item["fill"],
                "contribution": contribution,
            }
        )

    total_abs = sum(abs(r["contribution"]) for r in raw_rows) or 1.0
    input_values = X_prepared.iloc[0].to_dict()
    output: list[dict] = []
    for row in raw_rows:
        contrib = float(row["contribution"])
        name = row["feature"]
        value = input_values.get(name)
        typical = row["typical_value"]
        impact = abs(contrib) / total_abs * 100
        if abs(contrib) < 1e-12:
            direction = "neutral"
            if task == "regression":
                text = f"{name} = {_fmt_value(value)} had little or no net influence compared with a typical value ({_fmt_value(typical)})."
            else:
                text = f"{name} = {_fmt_value(value)} had little or no net influence on the predicted class compared with a typical value ({_fmt_value(typical)})."
        else:
            direction = "increases" if contrib > 0 else "decreases"
            if task == "regression":
                text = (
                    f"{name} = {_fmt_value(value)} pushed the predicted {bundle['target']} "
                    f"{'up' if contrib > 0 else 'down'} by about {abs(contrib):,.4g} {unit} "
                    f"compared with a typical value ({_fmt_value(typical)})."
                )
            else:
                text = (
                    f"{name} = {_fmt_value(value)} {'raised' if contrib > 0 else 'lowered'} the probability of "
                    f"'{result.get('label')}' by about {abs(contrib) * 100:.1f} {unit} "
                    f"compared with a typical value ({_fmt_value(typical)})."
                )
        output.append(
            {
                "feature": name,
                "input_value": value if task == "regression" else _fmt_value(value),
                "typical_value": typical,
                "contribution": _round(contrib, 6),
                "direction": direction,
                "impact_pct": _round(impact, 1),
                "text": text,
            }
        )
    output.sort(key=lambda r: abs(r["contribution"] or 0), reverse=True)
    return output


def predict_single(bundle: dict, inputs: dict[str, Any]) -> dict:
    X, warnings = prepare_single_inputs(bundle, inputs)
    result = _one_result(bundle, bundle["pipeline"], X)
    result["_raw_inputs"] = inputs  # temporarily passed to the explainer; removed before storage
    explanations = explain_single(bundle, X, result)
    result.pop("_raw_inputs", None)
    return {"prediction": result, "explanations": explanations, "warnings": warnings}


def predict_batch(bundle: dict, df: pd.DataFrame, actual_column: str | None = None) -> dict:
    feature_meta = bundle["feature_meta"]
    features = [m["name"] for m in feature_meta]
    missing = [f for f in features if f not in df.columns]
    if missing:
        raise PredictionError("The file is missing required feature columns: " + ", ".join(missing))
    if df.empty:
        raise PredictionError("The file has no rows to predict.")

    warnings: list[str] = []
    for item in feature_meta:
        if item["kind"] == "numeric":
            raw = df[item["name"]]
            converted = pd.to_numeric(raw, errors="coerce")
            invalid = int((raw.notna() & converted.isna()).sum())
            if invalid:
                warnings.append(f"{invalid} non-numeric value(s) in {item['name']} were treated as missing and imputed.")

    X = prepare_features(df, feature_meta)
    pipeline = bundle["pipeline"]
    task = bundle["task_type"]
    results: list[dict] = []
    proba_all = None
    if task == "classification":
        try:
            proba_all = pipeline.predict_proba(X) if hasattr(pipeline, "predict_proba") else None
        except Exception:
            proba_all = None

    for i in range(len(df)):
        row_X = X.iloc[[i]]
        result = _one_result(bundle, pipeline, row_X)
        if proba_all is not None:
            # Match computed label probabilities to the row.
            classes = list(bundle.get("classes") or [])
            if len(classes) == proba_all.shape[1]:
                pairs = sorted(zip(classes, [float(p) for p in proba_all[i]]), key=lambda kv: kv[1], reverse=True)
                result["probabilities"] = [{"label": str(k), "probability": _round(v, 4)} for k, v in pairs]
                match = next((p for p in pairs if str(p[0]) == str(result["label"])), pairs[0])
                result["confidence"] = _round(float(match[1]), 4)
                result["probability"] = result["confidence"]
                result["margin"] = _round(float(pairs[0][1] - pairs[1][1]), 4) if len(pairs) > 1 else None
        results.append(result)

    inputs_rows = []
    for i in range(len(df)):
        inputs_rows.append({f: (None if pd.isna(df[f].iloc[i]) else df[f].iloc[i].item() if hasattr(df[f].iloc[i], "item") else df[f].iloc[i]) for f in features})

    actuals = None
    actual_values: list[Any] | None = None
    if actual_column and actual_column in df.columns:
        actual_values = [None if pd.isna(v) else (float(v) if task == "regression" and isinstance(v, (int, float, np.number)) else str(v)) for v in df[actual_column].tolist()]
        if any(v is not None for v in actual_values):
            actuals = actual_values

    output_rows: list[dict] = []
    for i, result in enumerate(results):
        row = {"row": i + 1, "inputs": inputs_rows[i], **result}
        if actuals is not None:
            actual = actuals[i]
            if actual is not None:
                if task == "regression":
                    try:
                        err = float(result["value"]) - float(actual)
                        row["actual"] = float(actual)
                        row["error"] = _round(err, 6)
                        row["abs_error"] = _round(abs(err), 6)
                    except (TypeError, ValueError):
                        pass
                else:
                    row["actual"] = str(actual)
                    row["correct"] = _labels_match(actual, result["label"])
        output_rows.append(row)

    summary: dict[str, Any] = {"count": len(output_rows), "task_type": task, "target": bundle["target"]}
    if task == "regression":
        vals = [float(r["value"]) for r in output_rows]
        summary.update(
            {
                "average_prediction": _round(float(np.mean(vals)), 6),
                "minimum_prediction": _round(float(np.min(vals)), 6),
                "maximum_prediction": _round(float(np.max(vals)), 6),
            }
        )
    else:
        counts: dict[str, int] = {}
        for r in output_rows:
            counts[str(r["label"])] = counts.get(str(r["label"]), 0) + 1
        summary["class_counts"] = counts
        confidences = [float(r["confidence"]) for r in output_rows if r.get("confidence") is not None]
        if confidences:
            summary["average_confidence"] = _round(float(np.mean(confidences)), 4)

    if actuals is not None:
        comparison = _compare_rows(task, output_rows, summary)
        if comparison:
            summary["actual_comparison"] = comparison
    return {"rows": output_rows, "inputs_rows": inputs_rows, "summary": summary, "warnings": warnings, "actuals": actuals}


def _compare_rows(task: str, rows: list[dict], summary: dict) -> dict | None:
    if task == "regression":
        pairs = [(float(r["actual"]), float(r["value"])) for r in rows if r.get("actual") is not None]
        if not pairs:
            return None
        y_true = np.array([p[0] for p in pairs])
        y_pred = np.array([p[1] for p in pairs])
        mse = float(mean_squared_error(y_true, y_pred))
        result = {
            "count": len(pairs),
            "mae": _round(float(mean_absolute_error(y_true, y_pred))),
            "rmse": _round(math.sqrt(mse)),
            "r2": _round(r2_score(y_true, y_pred)) if len(pairs) > 1 else None,
        }
        return result
    pairs = [(str(r["actual"]), str(r["label"])) for r in rows if r.get("actual") is not None]
    if not pairs:
        return None
    correct = sum(1 for a, p in pairs if _labels_match(a, p))
    return {"count": len(pairs), "accuracy": _round(correct / len(pairs)), "correct": correct}


def apply_actuals(bundle: dict, mode: str, current_prediction: Any, actual: Any) -> tuple[Any, Any, dict]:
    """Return (updated_prediction, stored_actual, comparison_summary)."""
    task = bundle["task_type"]
    if mode == "single":
        if isinstance(actual, (dict, list)) or actual is None:
            raise PredictionError("Enter one actual value.")
        if task == "regression":
            try:
                actual_num = float(actual)
            except (TypeError, ValueError):
                raise PredictionError("The actual value must be a number for regression.") from None
            pred = float(current_prediction.get("value"))
            comparison = {
                "count": 1,
                "actual": _round(actual_num, 6),
                "predicted": _round(pred, 6),
                "error": _round(pred - actual_num, 6),
                "abs_error": _round(abs(pred - actual_num), 6),
                "within_interval": bool(
                    current_prediction.get("interval_lower") is not None
                    and current_prediction["interval_lower"] <= actual_num <= current_prediction["interval_upper"]
                )
                if current_prediction.get("interval_lower") is not None
                else None,
            }
            return current_prediction, actual_num, comparison
        actual_label = str(actual)
        predicted_label = str(current_prediction.get("label"))
        comparison = {
            "count": 1,
            "actual": actual_label,
            "predicted": predicted_label,
            "correct": _labels_match(actual_label, predicted_label),
        }
        return current_prediction, actual_label, comparison

    if not isinstance(actual, list) or len(actual) != len(current_prediction):
        raise PredictionError(f"Provide {len(current_prediction)} actual values, one for each predicted row.")
    rows = [dict(r) for r in current_prediction]
    actual_values: list[Any] = []
    for row, value in zip(rows, actual):
        if value is None or (isinstance(value, str) and value.strip() == ""):
            actual_values.append(None)
            continue
        if task == "regression":
            try:
                actual_num = float(value)
            except (TypeError, ValueError):
                raise PredictionError("All actual values must be numbers for regression.") from None
            actual_values.append(actual_num)
            err = float(row["value"]) - actual_num
            row["actual"] = actual_num
            row["error"] = _round(err, 6)
            row["abs_error"] = _round(abs(err), 6)
        else:
            actual_label = str(value)
            actual_values.append(actual_label)
            row["actual"] = actual_label
            row["correct"] = _labels_match(actual_label, row.get("label"))
    comparison = _compare_rows(task, rows, {}) or {"count": 0}
    return rows, actual_values, comparison


# ---------------------------------------------------------------------------
# Drift monitoring
# ---------------------------------------------------------------------------

def compute_drift(bundle: dict, new_df: pd.DataFrame) -> dict:
    feature_meta = bundle["feature_meta"]
    features_out: list[dict] = []
    missing_cols = [m["name"] for m in feature_meta if m["name"] not in new_df.columns]
    for item in feature_meta:
        name = item["name"]
        if name not in new_df.columns:
            continue
        series = new_df[name]
        if item["kind"] == "numeric":
            values = pd.to_numeric(series, errors="coerce").dropna()
            if len(values) == 0:
                features_out.append({"feature": name, "kind": "numeric", "psi": None, "level": "unknown", "note": "No valid numeric values in the new data."})
                continue
            edges = item.get("drift_edges") or [-math.inf, *item.get("quantiles", [0.25, 0.5, 0.75])[1:4], math.inf]
            expected = item.get("drift_expected")
            if not expected:
                qs = item.get("quantiles", [0.1, 0.25, 0.5, 0.75, 0.9])
                edges = [-math.inf, qs[1], qs[2], qs[3], math.inf]
                expected = [0.25, 0.25, 0.25, 0.25]
            counts, _ = np.histogram(values.to_numpy(dtype=float), bins=edges)
            actual = counts / max(1, len(values))
            psi = _psi(expected, actual)
            ref_mean = item.get("mean") or 0.0
            ref_std = item.get("std") or 0.0
            mean_shift = (float(values.mean()) - ref_mean) / ref_std if ref_std > 1e-12 else 0.0
            level = _psi_level(psi)
            features_out.append(
                {
                    "feature": name,
                    "kind": "numeric",
                    "psi": _round(psi, 4),
                    "level": level,
                    "new_mean": _round(float(values.mean()), 4),
                    "reference_mean": _round(ref_mean, 4),
                    "mean_shift_std": _round(mean_shift, 2),
                    "note": f"Mean moved by {mean_shift:+.2f} training standard deviations.",
                }
            )
        else:
            text = series.dropna().astype(str)
            if len(text) == 0:
                features_out.append({"feature": name, "kind": "categorical", "psi": None, "level": "unknown", "note": "No values in the new data."})
                continue
            ref_props = dict(item.get("proportions") or {})
            remainder = max(0.0, 1.0 - sum(ref_props.values()))
            keys = sorted(set(ref_props) | set(text.unique().tolist()))
            total = 0.0
            actual_props: list[float] = []
            expected_props: list[float] = []
            unseen = 0
            for key in keys:
                n = int((text == key).sum())
                actual_p = n / len(text)
                if key in ref_props:
                    expected_p = float(ref_props[key])
                else:
                    expected_p = max(remainder, 1.0 / max(1, len(text)) * 0.01) if not ref_props else min(0.01, max(remainder, 0.005))
                if key not in ref_props:
                    unseen += n
                actual_props.append(actual_p)
                expected_props.append(expected_p)
                total += expected_p
            if total > 0:
                expected_props = [p / total for p in expected_props]
            psi = _psi(expected_props, actual_props)
            unseen_pct = unseen / len(text) * 100
            features_out.append(
                {
                    "feature": name,
                    "kind": "categorical",
                    "psi": _round(psi, 4),
                    "level": _psi_level(psi),
                    "unseen_pct": _round(unseen_pct, 1),
                    "note": f"{unseen_pct:.1f}% of new values were categories not seen in training.",
                }
            )
    valid = [f for f in features_out if f.get("psi") is not None]
    max_psi = max((float(f["psi"]) for f in valid), default=0.0)
    if any(f["level"] == "significant" for f in valid) or any((f.get("unseen_pct") or 0) > 25 for f in valid):
        status = "significant"
        message = "Significant drift detected. The new data differs from the training data. Retrain the model before relying on these predictions."
    elif any(f["level"] == "moderate" for f in valid):
        status = "moderate"
        message = "Moderate drift detected. Watch the predictions and consider retraining soon."
    else:
        status = "stable"
        message = "No meaningful drift detected between the new data and the training data."
    top = sorted(valid, key=lambda f: float(f["psi"]), reverse=True)[:3]
    if top:
        message += " Largest changes: " + ", ".join(f"{f['feature']} (PSI {f['psi']})" for f in top) + "."
    return {
        "status": status,
        "max_psi": _round(max_psi, 4),
        "sample_size": int(len(new_df)),
        "features": features_out,
        "missing_columns": missing_cols,
        "message": message,
        "method": "Population Stability Index (PSI) on training quantile bins for numeric features and category proportions for categorical features. PSI below 0.10 is stable; 0.10–0.25 is moderate; above 0.25 is significant.",
    }


def _psi(expected: list[float] | np.ndarray, actual: list[float] | np.ndarray) -> float:
    exp = np.clip(np.asarray(expected, dtype=float), 1e-6, None)
    act = np.clip(np.asarray(actual, dtype=float), 1e-6, None)
    exp = exp / exp.sum()
    act = act / act.sum()
    return float(np.sum((act - exp) * np.log(act / exp)))


def _psi_level(psi: float) -> str:
    if psi >= 0.25:
        return "significant"
    if psi >= 0.1:
        return "moderate"
    return "stable"
