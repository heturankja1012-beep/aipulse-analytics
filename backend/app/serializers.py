import json
from typing import Any

from .models import Activity, ApiKey, Dataset, Prediction, Report, TrainingRun, TrainedModel, User, iso


def dumps(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, allow_nan=False)


def loads(value: str | None, default: Any = None) -> Any:
    if not value:
        return {} if default is None else default
    try:
        return json.loads(value)
    except (ValueError, TypeError):
        return {} if default is None else default


def user_dict(user: User) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "full_name": user.full_name,
        "role": user.role,
        "is_active": user.is_active,
        "created_at": iso(user.created_at),
    }


def dataset_dict(ds: Dataset, profile: dict | None = None, detail: bool = False) -> dict:
    data = {
        "id": ds.id,
        "name": ds.name,
        "description": ds.description or "",
        "original_filename": ds.original_filename,
        "file_type": ds.file_type,
        "row_count": ds.row_count,
        "column_count": ds.column_count,
        "quality_score": round(ds.quality_score or 0, 1),
        "is_cleaned": bool(ds.processed_path),
        "created_at": iso(ds.created_at),
        "updated_at": iso(ds.updated_at),
    }
    if profile is not None:
        basic = {k: v for k, v in profile.items() if k != "preview"}
        data["profile"] = basic
        data["preview"] = profile.get("preview", [])
        data["cleaning"] = loads(ds.cleaning_json)
    if detail:
        data["cleaning"] = loads(ds.cleaning_json)
    return data


def model_dict(m: TrainedModel) -> dict:
    return {
        "id": m.id,
        "training_id": m.training_id,
        "algorithm": m.algorithm,
        "name": m.name,
        "is_best": m.is_best,
        "metrics": loads(m.metrics_json),
        "train_metrics": loads(m.train_metrics_json),
        "cv": loads(m.cv_json),
        "params": loads(m.params_json),
        "created_at": iso(m.created_at),
    }


def training_summary(t: TrainingRun) -> dict:
    dataset = t.dataset
    return {
        "id": t.id,
        "name": t.name,
        "dataset_id": t.dataset_id,
        "dataset_name": dataset.name if dataset else None,
        "target_column": t.target_column,
        "feature_columns": loads(t.feature_columns_json, []),
        "time_column": t.time_column,
        "task_type": t.task_type,
        "model_mode": t.model_mode,
        "tune": t.tune,
        "status": t.status,
        "primary_metric": t.primary_metric,
        "best_model_name": t.best_model_name,
        "best_model_id": t.best_model_id,
        "metrics_summary": loads(t.metrics_summary_json),
        "model_count": len(t.models) if t.models is not None else 0,
        "created_at": iso(t.created_at),
        "completed_at": iso(t.completed_at),
    }


def training_dict(t: TrainingRun) -> dict:
    data = training_summary(t)
    dataset = t.dataset
    data.update(
        {
            "preprocessing": loads(t.preprocessing_json),
            "charts": loads(t.charts_json),
            "feature_importance": loads(t.feature_importance_json, []),
            "explanation": t.explanation or "",
            "limitations": loads(t.limitations_json, []),
            "recommendations": loads(t.recommendations_json, []),
            "models": [model_dict(m) for m in sorted(t.models, key=lambda m: (not m.is_best, m.created_at))],
            "dataset": {
                "id": dataset.id,
                "name": dataset.name,
                "row_count": dataset.row_count,
                "column_count": dataset.column_count,
                "quality_score": round(dataset.quality_score or 0, 1),
                "description": dataset.description or "",
            }
            if dataset
            else None,
        }
    )
    return data


def prediction_summary(p: Prediction) -> dict:
    pred = loads(p.prediction_json)
    summary = loads(p.summary_json)
    inputs = loads(p.inputs_json)
    result = {
        "id": p.id,
        "mode": p.mode,
        "model_id": p.model_id,
        "training_id": p.training_id,
        "dataset_id": p.dataset_id,
        "model_name": p.model.name if p.model else None,
        "training_name": p.training.name if p.training else None,
        "task_type": p.training.task_type if p.training else None,
        "target_column": p.training.target_column if p.training else None,
        "inputs": inputs,
        "prediction": pred,
        "summary": summary,
        "has_actual": bool(p.actual_json),
        "created_at": iso(p.created_at),
    }
    if p.mode == "single":
        result["explanations"] = loads(p.explanations_json, [])
    if p.actual_json:
        result["actual"] = loads(p.actual_json)
    return result


def report_dict(r: Report) -> dict:
    return {
        "id": r.id,
        "training_id": r.training_id,
        "prediction_id": r.prediction_id,
        "kind": r.kind,
        "format": r.format,
        "filename": r.filename,
        "size_bytes": r.size_bytes,
        "created_at": iso(r.created_at),
        "download_url": f"/api/reports/{r.id}/download",
    }


def activity_dict(a: Activity, include_user: bool = False) -> dict:
    data = {"id": a.id, "action": a.action, "detail": a.detail, "created_at": iso(a.created_at)}
    if include_user and a.owner:
        data["user_name"] = a.owner.full_name
        data["user_email"] = a.owner.email
    return data


def api_key_dict(k: ApiKey) -> dict:
    return {
        "id": k.id,
        "name": k.name,
        "prefix": k.prefix,
        "last_used_at": iso(k.last_used_at),
        "created_at": iso(k.created_at),
    }
