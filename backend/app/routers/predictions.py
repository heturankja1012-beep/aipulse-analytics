import json
from datetime import datetime, time, timedelta
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from sqlalchemy.orm import Session

from ..config import MAX_BATCH_ROWS, MAX_UPLOAD_MB
from ..database import get_db
from ..deps import get_current_user, log_activity
from ..models import Prediction, TrainedModel, TrainingRun, User
from ..schemas import ActualRequest, SinglePredictionRequest
from ..serializers import dumps, loads, prediction_summary
from ..services.data_service import DataError, read_bytes
from ..services.prediction_service import (
    PredictionError,
    apply_actuals,
    load_bundle,
    predict_batch,
    predict_single,
)

router = APIRouter(prefix="/api/predictions", tags=["Predictions"])

EXPLANATION_METHOD = "Local feature perturbation (model-agnostic, LIME-style)"


def get_owned_prediction(prediction_id: str, user: User, db: Session) -> Prediction:
    pred = db.query(Prediction).filter(Prediction.id == prediction_id, Prediction.user_id == user.id).first()
    if not pred:
        raise HTTPException(status_code=404, detail="Prediction not found.")
    return pred


def _owned_model(model_id: str, user: User, db: Session) -> TrainedModel:
    model = (
        db.query(TrainedModel)
        .join(TrainingRun, TrainedModel.training_id == TrainingRun.id)
        .filter(TrainedModel.id == model_id, TrainingRun.user_id == user.id)
        .first()
    )
    if not model:
        raise HTTPException(status_code=404, detail="Trained model not found. Train a model first or choose another model.")
    return model


def _feature_info(bundle: dict) -> list[dict]:
    items = []
    for m in bundle.get("feature_meta", []):
        item = {"name": m["name"], "kind": m["kind"], "typical": m["fill"]}
        if m["kind"] == "numeric":
            item.update({"min": m.get("min"), "max": m.get("max"), "mean": m.get("mean")})
        else:
            item["categories"] = m.get("categories") or []
        items.append(item)
    return items


@router.get("/available-models")
def available_models(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    models = (
        db.query(TrainedModel)
        .join(TrainingRun, TrainedModel.training_id == TrainingRun.id)
        .filter(TrainingRun.user_id == user.id)
        .order_by(TrainingRun.created_at.desc(), TrainedModel.is_best.desc())
        .all()
    )
    items = []
    for m in models:
        run = m.training
        try:
            bundle = load_bundle(m)
            features = _feature_info(bundle)
            load_error = None
        except PredictionError as exc:
            features = []
            load_error = str(exc)
        items.append(
            {
                "id": m.id,
                "name": m.name,
                "algorithm": m.algorithm,
                "is_best": m.is_best,
                "training_id": run.id,
                "training_name": run.name,
                "dataset_id": run.dataset_id,
                "task_type": run.task_type,
                "target_column": run.target_column,
                "primary_metric": run.primary_metric,
                "features": features,
                "metrics": loads(m.metrics_json),
                "cv": loads(m.cv_json),
                "created_at": m.created_at.isoformat(timespec="seconds") + "Z" if m.created_at else None,
                "load_error": load_error,
            }
        )
    return {"items": items}


@router.post("/single", status_code=201)
def create_single_prediction(payload: SinglePredictionRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    model = _owned_model(payload.model_id, user, db)
    run = model.training
    try:
        bundle = load_bundle(model)
        output = predict_single(bundle, payload.inputs)
    except PredictionError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Prediction failed: {exc}") from exc

    pred = Prediction(
        user_id=user.id,
        model_id=model.id,
        training_id=run.id,
        dataset_id=run.dataset_id,
        mode="single",
        inputs_json=dumps(payload.inputs),
        prediction_json=dumps(output["prediction"]),
        explanations_json=dumps(output["explanations"]),
        summary_json=dumps({"warnings": output["warnings"]}),
    )
    db.add(pred)
    db.flush()
    log_activity(db, user.id, "Prediction generated", f"{model.name} · single prediction for {run.target_column}")
    db.commit()
    db.refresh(pred)
    response = prediction_summary(pred)
    response["explanation_method"] = EXPLANATION_METHOD
    return response


@router.post("/batch", status_code=201)
async def create_batch_prediction(
    file: UploadFile = File(...),
    model_id: str = Form(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    model = _owned_model(model_id, user, db)
    run = model.training
    original = (file.filename or "batch").replace("\\", "/").rsplit("/", 1)[-1][:255]
    ext = original.rsplit(".", 1)[-1].lower() if "." in original else ""
    if ext not in ("csv", "xlsx", "json"):
        raise HTTPException(status_code=400, detail="Unsupported file type. Upload a CSV, XLSX or JSON file for batch predictions.")
    limit = MAX_UPLOAD_MB * 1024 * 1024
    content = await file.read(limit + 1)
    if len(content) > limit:
        raise HTTPException(status_code=413, detail=f"The file is too large. The limit is {MAX_UPLOAD_MB} MB.")
    try:
        df = read_bytes(content, ext)
        if len(df) > MAX_BATCH_ROWS:
            raise DataError(f"The file has {len(df):,} rows. Batch prediction is limited to {MAX_BATCH_ROWS:,} rows per file.")
        bundle = load_bundle(model)
        actual_column = None
        if run.target_column in df.columns:
            actual_column = run.target_column
        elif "actual" in df.columns:
            actual_column = "actual"
        output = predict_batch(bundle, df, actual_column=actual_column)
    except (DataError, PredictionError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Batch prediction failed: {exc}") from exc

    summary = dict(output["summary"])
    summary["warnings"] = output["warnings"]
    summary["file_name"] = original
    pred = Prediction(
        user_id=user.id,
        model_id=model.id,
        training_id=run.id,
        dataset_id=run.dataset_id,
        mode="batch",
        inputs_json=dumps(output["inputs_rows"]),
        prediction_json=dumps(output["rows"]),
        actual_json=dumps(output["actuals"]) if output["actuals"] is not None else None,
        explanations_json=dumps([]),
        summary_json=dumps(summary),
    )
    db.add(pred)
    db.flush()
    log_activity(db, user.id, "Batch prediction generated", f"{model.name} · {summary['count']} rows from {original}")
    db.commit()
    db.refresh(pred)
    return prediction_summary(pred)


@router.get("")
def list_predictions(
    q: str | None = Query(default=None, max_length=120),
    mode: str | None = Query(default=None),
    task_type: str | None = Query(default=None),
    model_id: str | None = Query(default=None),
    training_id: str | None = Query(default=None),
    date_from: str | None = Query(default=None),
    date_to: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=10, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = db.query(Prediction).filter(Prediction.user_id == user.id)
    if mode in ("single", "batch"):
        query = query.filter(Prediction.mode == mode)
    if model_id:
        query = query.filter(Prediction.model_id == model_id)
    if training_id:
        query = query.filter(Prediction.training_id == training_id)
    if task_type in ("regression", "classification"):
        query = query.join(TrainingRun, Prediction.training_id == TrainingRun.id).filter(TrainingRun.task_type == task_type)
    if date_from:
        try:
            start = datetime.combine(datetime.strptime(date_from[:10], "%Y-%m-%d").date(), time.min)
            query = query.filter(Prediction.created_at >= start)
        except ValueError:
            raise HTTPException(status_code=400, detail="date_from must use YYYY-MM-DD.") from None
    if date_to:
        try:
            end = datetime.combine(datetime.strptime(date_to[:10], "%Y-%m-%d").date() + timedelta(days=1), time.min)
            query = query.filter(Prediction.created_at < end)
        except ValueError:
            raise HTTPException(status_code=400, detail="date_to must use YYYY-MM-DD.") from None

    records = query.order_by(Prediction.created_at.desc()).all()
    summaries = [prediction_summary(p) for p in records]
    if q and q.strip():
        needle = q.strip().lower()
        filtered = []
        for item in summaries:
            blob = json.dumps(
                {
                    "inputs": item.get("inputs"),
                    "prediction": item.get("prediction"),
                    "model": item.get("model_name"),
                    "training": item.get("training_name"),
                    "summary": item.get("summary"),
                    "id": item.get("id"),
                },
                default=str,
            ).lower()
            if needle in blob:
                filtered.append(item)
        summaries = filtered
    total = len(summaries)
    start_idx = (page - 1) * limit
    items = summaries[start_idx : start_idx + limit]
    return {"items": items, "total": total, "page": page, "limit": limit, "pages": max(1, (total + limit - 1) // limit)}


@router.get("/{prediction_id}")
def get_prediction(prediction_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    pred = get_owned_prediction(prediction_id, user, db)
    data = prediction_summary(pred)
    data["explanation_method"] = EXPLANATION_METHOD if pred.mode == "single" else None
    return data


@router.delete("/{prediction_id}")
def delete_prediction(prediction_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    pred = get_owned_prediction(prediction_id, user, db)
    label = f"{pred.mode} prediction using {pred.model.name if pred.model else 'model'}"
    db.delete(pred)
    log_activity(db, user.id, "Prediction deleted", label)
    db.commit()
    return {"message": "Prediction deleted."}


@router.post("/{prediction_id}/actual")
def add_actual_values(prediction_id: str, payload: ActualRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    pred = get_owned_prediction(prediction_id, user, db)
    if not pred.model:
        raise HTTPException(status_code=400, detail="The trained model for this prediction is no longer available.")
    try:
        bundle = load_bundle(pred.model)
        current = loads(pred.prediction_json)
        updated_prediction, stored_actual, comparison = apply_actuals(bundle, pred.mode, current, payload.actual)
    except PredictionError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    summary = loads(pred.summary_json)
    summary["actual_comparison"] = comparison
    pred.prediction_json = dumps(updated_prediction)
    pred.actual_json = dumps(stored_actual)
    pred.summary_json = dumps(summary)
    log_activity(db, user.id, "Actual values added", f"Compared actual values for {pred.mode} prediction")
    db.commit()
    db.refresh(pred)
    data = prediction_summary(pred)
    data["explanation_method"] = EXPLANATION_METHOD if pred.mode == "single" else None
    return data
