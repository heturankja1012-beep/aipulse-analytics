from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..config import MODEL_DIR
from ..database import get_db
from ..deps import get_current_user, log_activity
from ..models import Dataset, Prediction, TrainedModel, TrainingRun, User, uid, utcnow
from ..schemas import DriftRequest, TrainRequest
from ..serializers import dumps, loads, training_dict, training_summary
from ..services.data_service import DataError
from ..services.ml_engine import TrainingError, train_models
from ..services.prediction_service import PredictionError, compute_drift, load_bundle
from .datasets import dataset_dataframe, get_owned_dataset

router = APIRouter(prefix="/api/trainings", tags=["Model Training"])


def get_owned_training(training_id: str, user: User, db: Session) -> TrainingRun:
    run = db.query(TrainingRun).filter(TrainingRun.id == training_id, TrainingRun.user_id == user.id).first()
    if not run:
        raise HTTPException(status_code=404, detail="Training run not found.")
    return run


@router.post("", status_code=201)
def train(payload: TrainRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    dataset = get_owned_dataset(payload.dataset_id, user, db)
    try:
        df = dataset_dataframe(dataset)
    except (DataError, FileNotFoundError) as exc:
        raise HTTPException(status_code=400, detail=f"Could not load the dataset: {exc}") from exc
    if payload.target_column not in df.columns:
        raise HTTPException(status_code=400, detail=f"Target column '{payload.target_column}' is not in the dataset.")

    run_id = uid()
    model_dir = MODEL_DIR / user.id
    config = {
        "target_column": payload.target_column,
        "feature_columns": payload.feature_columns or [],
        "task_type": payload.task_type,
        "model_mode": payload.model_mode,
        "selected_models": payload.selected_models or [],
        "tune": payload.tune,
        "time_column": payload.time_column or None,
        "name": payload.name,
    }
    try:
        result = train_models(df, config, run_id, model_dir)
    except (TrainingError, DataError) as exc:
        _cleanup_artifacts(run_id, model_dir)
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # pragma: no cover - defensive
        _cleanup_artifacts(run_id, model_dir)
        raise HTTPException(status_code=500, detail=f"Training failed unexpectedly: {exc}") from exc

    task = result["task_type"]
    name = (payload.name or "").strip() or f"{dataset.name} · predict {payload.target_column}"
    run = TrainingRun(
        id=run_id,
        user_id=user.id,
        dataset_id=dataset.id,
        name=name[:160],
        target_column=payload.target_column,
        feature_columns_json=dumps([m for m in result["preprocessing"]["features_numeric"] + result["preprocessing"]["features_categorical"]]),
        time_column=payload.time_column or None,
        task_type=task,
        model_mode=payload.model_mode,
        tune=payload.tune,
        status="completed",
        primary_metric=result["primary_metric"],
        best_model_name=result["best_model_name"],
        metrics_summary_json=dumps(result["metrics_summary"]),
        preprocessing_json=dumps(result["preprocessing"]),
        charts_json=dumps(result["charts"]),
        feature_importance_json=dumps(result["feature_importance"]),
        explanation=result["explanation"],
        limitations_json=dumps(result["limitations"]),
        recommendations_json=dumps(result["recommendations"]),
        completed_at=utcnow(),
    )
    db.add(run)
    db.flush()
    best_db = None
    for item in result["models"]:
        model = TrainedModel(
            training_id=run.id,
            algorithm=item["algorithm"],
            name=item["name"],
            is_best=bool(item["is_best"]),
            artifact_path=item["artifact_path"],
            metrics_json=dumps(item["metrics"]),
            train_metrics_json=dumps(item["train_metrics"]),
            cv_json=dumps(item["cv"]),
            params_json=dumps(item["params"]),
        )
        db.add(model)
        if item["is_best"]:
            best_db = model
    db.flush()
    if best_db:
        run.best_model_id = best_db.id
    summary = result["metrics_summary"]
    log_activity(
        db,
        user.id,
        "Model trained",
        f"{run.name} · {result['best_model_name']} · {summary['best_test_score']} test {result['primary_metric']}",
    )
    db.commit()
    db.refresh(run)
    return training_dict(run)


def _cleanup_artifacts(run_id: str, model_dir: Path) -> None:
    try:
        for path in model_dir.glob(f"{run_id}_*.joblib"):
            path.unlink(missing_ok=True)
    except OSError:
        pass


@router.get("")
def list_trainings(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    runs = db.query(TrainingRun).filter(TrainingRun.user_id == user.id).order_by(TrainingRun.created_at.desc()).all()
    return {"items": [training_summary(r) for r in runs]}


@router.get("/{training_id}")
def get_training(training_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    run = get_owned_training(training_id, user, db)
    return training_dict(run)


@router.post("/{training_id}/drift")
def drift_check(training_id: str, payload: DriftRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    run = get_owned_training(training_id, user, db)
    dataset = get_owned_dataset(payload.dataset_id, user, db)
    model = next((m for m in run.models if m.is_best), None)
    if not model:
        raise HTTPException(status_code=400, detail="This training run has no saved model.")
    try:
        bundle = load_bundle(model)
        new_df = dataset_dataframe(dataset)
        report = compute_drift(bundle, new_df)
    except (PredictionError, DataError, FileNotFoundError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    log_activity(db, user.id, "Drift check", f"{run.name} vs {dataset.name}: {report['status']}")
    db.commit()
    return {"training_id": run.id, "training_name": run.name, "model_id": model.id, "model_name": model.name, "dataset_id": dataset.id, "dataset_name": dataset.name, **report}


@router.delete("/{training_id}")
def delete_training(training_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    run = get_owned_training(training_id, user, db)
    name = run.name
    # Remove predictions and their saved model files first to keep foreign keys consistent.
    for prediction in db.query(Prediction).filter(Prediction.training_id == run.id).all():
        db.delete(prediction)
    db.flush()
    for model in list(run.models):
        try:
            Path(model.artifact_path).unlink(missing_ok=True)
        except OSError:
            pass
    db.delete(run)
    log_activity(db, user.id, "Training run deleted", name)
    db.commit()
    return {"message": "Training run deleted."}
