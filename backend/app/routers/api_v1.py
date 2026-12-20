"""Public REST API v1 for external application integration.

Authenticate with `Authorization: Bearer <login token>` or `X-API-Key: aip_...`.
"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_user_from_bearer_or_api_key, log_activity
from ..models import Prediction, TrainedModel, TrainingRun, User
from ..schemas import V1PredictRequest
from ..serializers import dumps, loads
from ..services.prediction_service import PredictionError, load_bundle, predict_single

router = APIRouter(prefix="/api/v1", tags=["REST API v1"])


def _model_for_user(model_id: str, user: User, db: Session) -> TrainedModel:
    model = (
        db.query(TrainedModel)
        .join(TrainingRun, TrainedModel.training_id == TrainingRun.id)
        .filter(TrainedModel.id == model_id, TrainingRun.user_id == user.id)
        .first()
    )
    if not model:
        raise HTTPException(status_code=404, detail="Model not found for this account.")
    return model


@router.get("/models")
def list_models(user: User = Depends(get_user_from_bearer_or_api_key), db: Session = Depends(get_db)):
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
        items.append(
            {
                "id": m.id,
                "name": m.name,
                "algorithm": m.algorithm,
                "is_best": m.is_best,
                "training_id": run.id,
                "training_name": run.name,
                "task_type": run.task_type,
                "target_column": run.target_column,
                "metrics": loads(m.metrics_json),
            }
        )
    return {"items": items}


@router.get("/models/{model_id}")
def get_model(model_id: str, user: User = Depends(get_user_from_bearer_or_api_key), db: Session = Depends(get_db)):
    model = _model_for_user(model_id, user, db)
    run = model.training
    try:
        bundle = load_bundle(model)
        features = []
        for m in bundle.get("feature_meta", []):
            item = {"name": m["name"], "kind": m["kind"], "typical_value": m["fill"]}
            if m["kind"] == "numeric":
                item.update({"min": m.get("min"), "max": m.get("max")})
            else:
                item["categories"] = m.get("categories", [])
            features.append(item)
        load_error = None
    except PredictionError as exc:
        features = []
        load_error = str(exc)
    return {
        "id": model.id,
        "name": model.name,
        "algorithm": model.algorithm,
        "training_id": run.id,
        "training_name": run.name,
        "task_type": run.task_type,
        "target_column": run.target_column,
        "features": features,
        "metrics": loads(model.metrics_json),
        "train_metrics": loads(model.train_metrics_json),
        "cv": loads(model.cv_json),
        "params": loads(model.params_json),
        "load_error": load_error,
    }


@router.post("/predict", status_code=201)
def api_predict(payload: V1PredictRequest, user: User = Depends(get_user_from_bearer_or_api_key), db: Session = Depends(get_db)):
    """Generate one prediction, save it in history, and return it with local explanations.

    Example body: {"model_id": "...", "inputs": {"area": 1500, "bedrooms": 3, "location": "urban"}}
    """
    model = _model_for_user(payload.model_id, user, db)
    run = model.training
    try:
        bundle = load_bundle(model)
        output = predict_single(bundle, payload.inputs)
    except PredictionError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    pred = Prediction(
        user_id=user.id,
        model_id=model.id,
        training_id=run.id,
        dataset_id=run.dataset_id,
        mode="single",
        inputs_json=dumps(payload.inputs),
        prediction_json=dumps(output["prediction"]),
        explanations_json=dumps(output["explanations"]),
        summary_json=dumps({"warnings": output["warnings"], "source": "REST API v1"}),
    )
    db.add(pred)
    db.flush()
    log_activity(db, user.id, "API prediction", f"{model.name} · REST API v1")
    db.commit()
    return {
        "prediction_id": pred.id,
        "model": {"id": model.id, "name": model.name, "training_id": run.id},
        "task_type": output["prediction"].get("task_type"),
        "target": run.target_column,
        "prediction": output["prediction"],
        "explanations": output["explanations"],
        "warnings": output["warnings"],
        "explanation_method": "Local feature perturbation (model-agnostic, LIME-style)",
    }
