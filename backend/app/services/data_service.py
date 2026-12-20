"""Dataset loading, validation, profiling and cleaning."""
from __future__ import annotations

import io
import json
import math
from typing import Any

import numpy as np
import pandas as pd

from ..config import MAX_DATASET_ROWS

ALLOWED_EXTENSIONS = {"csv", "xlsx", "json"}


class DataError(ValueError):
    """A validation or parsing error with a user-facing message."""


def _clean_value(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, (float, np.floating)):
        if math.isnan(float(value)) or math.isinf(float(value)):
            return None
        return float(value)
    if isinstance(value, (np.integer,)):
        return int(value)
    if isinstance(value, (np.bool_, bool)):
        return bool(value)
    if isinstance(value, (pd.Timestamp,)):
        return None if pd.isna(value) else value.isoformat()
    if value is pd.NaT:
        return None
    try:
        if pd.isna(value):
            return None
    except (TypeError, ValueError):
        pass
    return value


def records_from_df(df: pd.DataFrame, limit: int | None = None) -> list[dict]:
    part = df.head(limit) if limit else df
    rows: list[dict] = []
    for row in part.itertuples(index=False, name=None):
        rows.append({str(col): _clean_value(val) for col, val in zip(part.columns, row)})
    return rows


def normalize_columns(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    names: list[str] = []
    seen: dict[str, int] = {}
    for i, col in enumerate(df.columns):
        name = str(col).strip() or f"column_{i + 1}"
        if name in seen:
            seen[name] += 1
            name = f"{name}_{seen[name]}"
        else:
            seen[name] = 0
        names.append(name)
    df.columns = names
    return df


def read_bytes(content: bytes, ext: str) -> pd.DataFrame:
    ext = ext.lower().lstrip(".")
    if ext not in ALLOWED_EXTENSIONS:
        raise DataError("Unsupported file type. Use CSV, XLSX or JSON.")
    if not content:
        raise DataError("The uploaded file is empty.")
    try:
        if ext == "csv":
            if b"\x00" in content[:2048]:
                raise DataError("This CSV file contains binary data and cannot be read as text.")
            last_error: Exception | None = None
            for encoding in ("utf-8-sig", "utf-8", "latin-1"):
                try:
                    df = pd.read_csv(io.BytesIO(content), encoding=encoding)
                    break
                except UnicodeDecodeError as exc:
                    last_error = exc
            else:
                raise DataError(f"Could not decode the CSV file: {last_error}")
        elif ext == "json":
            try:
                payload = json.loads(content.decode("utf-8-sig"))
            except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                raise DataError(f"Invalid JSON file: {exc}") from exc
            if isinstance(payload, dict) and isinstance(payload.get("data"), list):
                payload = payload["data"]
            if isinstance(payload, dict) and isinstance(payload.get("rows"), list):
                payload = payload["rows"]
            if not isinstance(payload, list):
                raise DataError("JSON must be an array of records, or an object with a 'data' array.")
            if not payload or not all(isinstance(item, dict) for item in payload):
                raise DataError("JSON must contain at least one object (record).")
            df = pd.json_normalize(payload)
        else:  # xlsx
            if not content.startswith(b"PK"):
                raise DataError("This is not a valid XLSX file.")
            df = pd.read_excel(io.BytesIO(content), engine="openpyxl")
    except DataError:
        raise
    except Exception as exc:  # pandas raises many exception types for bad files
        raise DataError(f"Could not read the {ext.upper()} file: {exc}") from exc
    if df.empty:
        raise DataError("The dataset has no data rows.")
    if len(df) > MAX_DATASET_ROWS:
        raise DataError(f"The dataset has {len(df):,} rows. The limit is {MAX_DATASET_ROWS:,} rows.")
    df = normalize_columns(df)
    if len(df.columns) < 2:
        raise DataError("The dataset needs at least two columns: one feature and one target.")
    return df


def read_file(path: str, ext: str) -> pd.DataFrame:
    with open(path, "rb") as handle:
        return read_bytes(handle.read(), ext)


def save_csv(df: pd.DataFrame, path: str) -> None:
    df.to_csv(path, index=False, encoding="utf-8")


def manual_dataframe(columns: list[str], rows: list[dict[str, Any]]) -> pd.DataFrame:
    clean_columns = [str(c).strip() for c in columns if str(c).strip()]
    if len(set(clean_columns)) != len(clean_columns):
        raise DataError("Column names must be unique.")
    if not clean_columns:
        raise DataError("Add at least one column.")
    data: dict[str, list[Any]] = {col: [] for col in clean_columns}
    for idx, row in enumerate(rows):
        for col in clean_columns:
            value = row.get(col)
            if isinstance(value, str):
                value = value.strip()
                if value == "":
                    value = None
            data[col].append(value)
    df = pd.DataFrame(data)
    # Convert columns that are fully numeric.
    for col in df.columns:
        series = df[col].dropna()
        if len(series) == 0:
            continue
        try:
            converted = pd.to_numeric(series, errors="raise")
            if np.all(np.isfinite(converted.to_numpy(dtype=float))):
                df[col] = pd.to_numeric(df[col], errors="coerce")
        except (ValueError, TypeError):
            df[col] = df[col].astype("string").replace({pd.NA: None})
    return df


def column_kind(series: pd.Series) -> str:
    if pd.api.types.is_numeric_dtype(series) and not pd.api.types.is_bool_dtype(series):
        return "numeric"
    if pd.api.types.is_datetime64_any_dtype(series):
        return "datetime"
    return "categorical"


def _safe_float(value: Any, digits: int = 4) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if math.isnan(number) or math.isinf(number):
        return None
    return round(number, digits)


def dataset_quality(profile: dict) -> tuple[float, str, list[str]]:
    rows = profile["rows"]
    cols = profile["columns"]
    score = 100.0
    suggestions: list[str] = []
    missing_pct = profile["missing_pct"]
    dup_pct = (profile["duplicate_rows"] / rows * 100) if rows else 0
    score -= min(35.0, missing_pct * 1.6)
    if missing_pct > 0:
        suggestions.append(f"Handle {profile['missing_cells']:,} missing cells ({missing_pct:.1f}% of the table).")
    score -= min(20.0, dup_pct * 3.0)
    if profile["duplicate_rows"] > 0:
        suggestions.append(f"Remove {profile['duplicate_rows']:,} duplicate rows.")
    high_missing = [c["name"] for c in cols if c["missing_pct"] >= 40]
    if high_missing:
        score -= min(12.0, len(high_missing) * 3.0)
        suggestions.append("Review columns with 40% or more missing values: " + ", ".join(high_missing[:5]) + ".")
    constant = [c["name"] for c in cols if c["unique"] <= 1]
    if constant:
        score -= min(9.0, len(constant) * 3.0)
        suggestions.append("Remove constant columns that carry no information: " + ", ".join(constant[:5]) + ".")
    if rows < 100:
        score -= 10.0
        suggestions.append("Add more rows. Small datasets give less reliable model scores.")
    elif rows < 300:
        score -= 4.0
        suggestions.append("A few hundred rows is a small sample. Treat scores with caution.")
    numeric = profile["numeric_columns"]
    if numeric < 1:
        score -= 5.0
        suggestions.append("No numeric feature was detected. Check column types in your file.")
    score = max(0.0, min(100.0, round(score, 1)))
    grade = "A" if score >= 85 else "B" if score >= 70 else "C" if score >= 55 else "D"
    if not suggestions:
        suggestions.append("The dataset is clean. You can continue to model training.")
    return score, grade, suggestions


def profile_dataframe(df: pd.DataFrame, preview_limit: int = 15) -> dict:
    rows, cols = df.shape
    total_cells = max(1, rows * cols)
    missing_cells = int(df.isna().sum().sum())
    duplicate_rows = int(df.duplicated().sum())
    columns: list[dict] = []
    for name in df.columns:
        series = df[name]
        non_null = series.dropna()
        kind = column_kind(series)
        info: dict[str, Any] = {
            "name": str(name),
            "dtype": str(series.dtype),
            "kind": kind,
            "missing": int(series.isna().sum()),
            "missing_pct": round(float(series.isna().mean() * 100), 2),
            "unique": int(non_null.nunique()),
            "example": _clean_value(non_null.iloc[0]) if len(non_null) else None,
        }
        if kind == "numeric" and len(non_null):
            info.update(
                {
                    "mean": _safe_float(non_null.mean()),
                    "std": _safe_float(non_null.std()) if len(non_null) > 1 else 0.0,
                    "min": _safe_float(non_null.min()),
                    "max": _safe_float(non_null.max()),
                    "median": _safe_float(non_null.median()),
                    "zeros": int((non_null == 0).sum()),
                }
            )
        elif kind == "categorical" and len(non_null):
            counts = non_null.astype(str).value_counts().head(8)
            info["top_values"] = [{"value": str(k), "count": int(v)} for k, v in counts.items()]
        columns.append(info)

    numeric_cols = [c["name"] for c in columns if c["kind"] == "numeric"]
    categorical_cols = [c["name"] for c in columns if c["kind"] == "categorical"]
    datetime_cols = [c["name"] for c in columns if c["kind"] == "datetime"]

    correlation: dict[str, Any] = {"columns": [], "matrix": []}
    if len(numeric_cols) >= 2:
        corr_df = df[numeric_cols].corr(numeric_only=True).fillna(0)
        correlation = {
            "columns": numeric_cols[:20],
            "matrix": [[round(float(v), 3) for v in row[:20]] for row in corr_df.to_numpy()[:20]],
        }

    distributions: list[dict] = []
    for info in columns:
        if info["kind"] == "numeric" and rows > 0:
            series = df[info["name"]].dropna()
            if len(series) == 0:
                continue
            try:
                counts, edges = np.histogram(series.astype(float), bins=min(10, max(3, int(math.sqrt(len(series))))))
                labels = [f"{edges[i]:.2f} – {edges[i + 1]:.2f}" for i in range(len(counts))]
                distributions.append({"name": info["name"], "kind": "numeric", "labels": labels, "values": [int(x) for x in counts]})
            except ValueError:
                continue
        elif info["kind"] == "categorical" and rows > 0:
            counts = df[info["name"]].astype(str).value_counts().head(8)
            distributions.append(
                {"name": info["name"], "kind": "categorical", "labels": [str(x) for x in counts.index], "values": [int(x) for x in counts.values]}
            )

    profile = {
        "rows": int(rows),
        "columns_count": int(cols),
        "numeric_columns": len(numeric_cols),
        "categorical_columns": len(categorical_cols),
        "datetime_columns": len(datetime_cols),
        "missing_cells": missing_cells,
        "missing_pct": round(missing_cells / total_cells * 100, 2),
        "duplicate_rows": duplicate_rows,
        "duplicate_pct": round(duplicate_rows / max(1, rows) * 100, 2),
        "memory_kb": round(float(df.memory_usage(deep=True).sum()) / 1024, 1),
        "columns": columns,
        "correlation": correlation,
        "distributions": distributions[:8],
        "preview": records_from_df(df, preview_limit),
    }
    score, grade, suggestions = dataset_quality(profile)
    profile["quality"] = {"score": score, "grade": grade, "suggestions": suggestions}
    return profile


def clean_dataframe(df: pd.DataFrame, settings: dict, target_column: str | None = None) -> tuple[pd.DataFrame, dict]:
    original = df.copy()
    clean = df.copy()
    log: list[str] = []
    duplicates_removed = 0
    if settings.get("drop_duplicates", True):
        before = len(clean)
        clean = clean.drop_duplicates()
        duplicates_removed = before - len(clean)
        if duplicates_removed:
            log.append(f"Removed {duplicates_removed:,} duplicate rows.")

    target = target_column if target_column in clean.columns else None
    if settings.get("drop_missing_target", False) and target:
        before = len(clean)
        clean = clean.dropna(subset=[target])
        removed = before - len(clean)
        if removed:
            log.append(f"Removed {removed:,} rows with a missing target value.")

    columns_dropped: list[str] = []
    if settings.get("drop_high_missing", True):
        threshold = float(settings.get("high_missing_threshold", 0.6))
        for col in list(clean.columns):
            if col == target:
                continue
            if clean[col].isna().mean() >= threshold:
                columns_dropped.append(str(col))
        if columns_dropped:
            clean = clean.drop(columns=columns_dropped)
            log.append("Dropped columns with high missing values: " + ", ".join(columns_dropped) + ".")

    missing_cells_before = int(clean.isna().sum().sum())
    strategy_mode = settings.get("missing_strategy", "auto")
    imputed: dict[str, dict] = {}
    if strategy_mode == "drop_rows":
        before = len(clean)
        clean = clean.dropna()
        removed = before - len(clean)
        if removed:
            log.append(f"Removed {removed:,} rows that contained missing values.")
    elif len(clean) > 0 and missing_cells_before > 0:
        for col in list(clean.columns):
            missing = int(clean[col].isna().sum())
            if missing == 0:
                continue
            series = clean[col]
            if pd.api.types.is_numeric_dtype(series) and not pd.api.types.is_bool_dtype(series):
                value = series.median()
                if pd.isna(value):
                    value = 0.0
                clean[col] = series.fillna(value)
                imputed[col] = {"strategy": "median", "value": _safe_float(value) or 0.0, "count": missing}
            else:
                modes = series.dropna().astype(str).mode()
                value = modes.iloc[0] if len(modes) else "Unknown"
                clean[col] = series.astype("object").where(series.notna(), value)
                imputed[col] = {"strategy": "mode", "value": value, "count": missing}
        if imputed:
            log.append(f"Filled missing values in {len(imputed)} columns with the median or most frequent value.")

    if len(clean) == 0:
        raise DataError("Cleaning removed every row. Change the cleaning options and try again.")

    clean = clean.reset_index(drop=True)
    summary = {
        "rows_before": int(len(original)),
        "rows_after": int(len(clean)),
        "columns_before": int(original.shape[1]),
        "columns_after": int(clean.shape[1]),
        "duplicates_removed": int(duplicates_removed),
        "missing_cells_before": int(original.isna().sum().sum()),
        "missing_cells_after": int(clean.isna().sum().sum()),
        "columns_dropped": columns_dropped,
        "imputed_columns": imputed,
        "actions": log,
        "settings": settings,
    }
    return clean, summary
