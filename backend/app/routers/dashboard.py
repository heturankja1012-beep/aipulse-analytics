from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user
from ..models import Activity, Dataset, Prediction, Report, TrainingRun, User
from ..serializers import activity_dict, loads, prediction_summary, training_summary

router = APIRouter(prefix="/api", tags=["Dashboard"])


@router.get("/dashboard")
def dashboard(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    datasets_count = db.query(Dataset).filter(Dataset.user_id == user.id).count()
    runs = db.query(TrainingRun).filter(TrainingRun.user_id == user.id).order_by(TrainingRun.created_at.desc()).all()
    predictions = db.query(Prediction).filter(Prediction.user_id == user.id).order_by(Prediction.created_at.desc()).all()
    reports_count = db.query(Report).filter(Report.user_id == user.id).count()

    performance = []
    best_accuracy = None
    best_r2 = None
    for run in runs[:12]:
        summary = loads(run.metrics_summary_json)
        metrics = summary.get("best_metrics") or {}
        if run.task_type == "classification":
            value = metrics.get("accuracy")
            if value is not None and (best_accuracy is None or value > best_accuracy["value"]):
                best_accuracy = {"value": value, "training_id": run.id, "model": run.best_model_name, "training_name": run.name}
        else:
            value = metrics.get("r2")
            if value is not None and (best_r2 is None or value > best_r2["value"]):
                best_r2 = {"value": value, "training_id": run.id, "model": run.best_model_name, "training_name": run.name}
        performance.append(
            {
                "training_id": run.id,
                "training_name": run.name,
                "dataset_name": run.dataset.name if run.dataset else None,
                "model_name": run.best_model_name,
                "task_type": run.task_type,
                "metric": run.primary_metric,
                "score": summary.get("best_test_score"),
                "cv_mean": summary.get("best_cv_mean"),
                "created_at": training_summary(run)["created_at"],
            }
        )

    today = datetime.now(timezone.utc).date()
    start = today - timedelta(days=13)
    counts: dict[str, int] = {(start + timedelta(days=i)).isoformat(): 0 for i in range(14)}
    for pred in predictions:
        if pred.created_at and pred.created_at.date() >= start:
            key = pred.created_at.date().isoformat()
            if key in counts:
                counts[key] += 1
    trend = [{"date": key, "count": value} for key, value in counts.items()]

    activities = (
        db.query(Activity).filter(Activity.user_id == user.id).order_by(Activity.created_at.desc()).limit(8).all()
    )
    task_split = {"regression": sum(1 for r in runs if r.task_type == "regression"), "classification": sum(1 for r in runs if r.task_type == "classification")}
    models_count = sum(len(r.models) for r in runs)

    return {
        "stats": {
            "total_predictions": len(predictions),
            "batch_predictions": sum(1 for p in predictions if p.mode == "batch"),
            "single_predictions": sum(1 for p in predictions if p.mode == "single"),
            "total_datasets": datasets_count,
            "total_trainings": len(runs),
            "total_models": models_count,
            "total_reports": reports_count,
            "best_accuracy": best_accuracy,
            "best_r2": best_r2,
        },
        "best_accuracy": best_accuracy,
        "best_r2": best_r2,
        "recent_predictions": [prediction_summary(p) for p in predictions[:5]],
        "recent_activities": [activity_dict(a) for a in activities],
        "model_performance": performance,
        "prediction_trend": trend,
        "task_split": task_split,
    }
