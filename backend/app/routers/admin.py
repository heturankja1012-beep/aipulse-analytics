from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import log_activity, require_admin
from ..models import Activity, ApiKey, Dataset, Prediction, Report, TrainedModel, TrainingRun, User
from ..schemas import AdminUserUpdate
from ..serializers import activity_dict, user_dict

router = APIRouter(prefix="/api/admin", tags=["Administration"])


@router.get("/stats")
def admin_stats(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    users = db.query(User).all()
    predictions = db.query(Prediction).all()
    trainings = db.query(TrainingRun).all()
    datasets_count = db.query(Dataset).count()
    reports_count = db.query(Report).count()
    models_count = db.query(TrainedModel).count()

    today = datetime.now(timezone.utc).date()
    start = today - timedelta(days=13)
    counts: dict[str, int] = {(start + timedelta(days=i)).isoformat(): 0 for i in range(14)}
    for pred in predictions:
        if pred.created_at and pred.created_at.date() >= start:
            key = pred.created_at.date().isoformat()
            if key in counts:
                counts[key] += 1

    top_actions = (
        db.query(Activity.action, func.count(Activity.id)).group_by(Activity.action).order_by(func.count(Activity.id).desc()).limit(8).all()
    )
    activities = db.query(Activity).order_by(Activity.created_at.desc()).limit(12).all()
    task_split = {
        "regression": sum(1 for t in trainings if t.task_type == "regression"),
        "classification": sum(1 for t in trainings if t.task_type == "classification"),
    }
    return {
        "stats": {
            "total_users": len(users),
            "active_users": sum(1 for u in users if u.is_active),
            "admin_users": sum(1 for u in users if u.role == "admin"),
            "total_datasets": datasets_count,
            "total_trainings": len(trainings),
            "total_models": models_count,
            "total_predictions": len(predictions),
            "single_predictions": sum(1 for p in predictions if p.mode == "single"),
            "batch_predictions": sum(1 for p in predictions if p.mode == "batch"),
            "total_reports": reports_count,
        },
        "prediction_trend": [{"date": k, "count": v} for k, v in counts.items()],
        "task_split": task_split,
        "top_actions": [{"action": action, "count": count} for action, count in top_actions],
        "recent_activities": [activity_dict(a, include_user=True) for a in activities],
    }


@router.get("/users")
def admin_users(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    users = db.query(User).order_by(User.created_at.desc()).all()
    items = []
    for u in users:
        data = user_dict(u)
        data.update(
            {
                "datasets": db.query(Dataset).filter(Dataset.user_id == u.id).count(),
                "trainings": db.query(TrainingRun).filter(TrainingRun.user_id == u.id).count(),
                "predictions": db.query(Prediction).filter(Prediction.user_id == u.id).count(),
                "reports": db.query(Report).filter(Report.user_id == u.id).count(),
                "api_keys": db.query(ApiKey).filter(ApiKey.user_id == u.id).count(),
            }
        )
        items.append(data)
    return {"items": items}


@router.patch("/users/{user_id}")
def admin_update_user(user_id: str, payload: AdminUserUpdate, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    target = db.get(User, user_id)
    if not target:
        raise HTTPException(status_code=404, detail="User not found.")
    if target.id == admin.id:
        if payload.is_active is False:
            raise HTTPException(status_code=400, detail="You cannot disable your own account.")
        if payload.role and payload.role != "admin":
            raise HTTPException(status_code=400, detail="You cannot remove your own administrator role.")
    changes = []
    if payload.role is not None and payload.role != target.role:
        target.role = payload.role
        changes.append(f"role → {payload.role}")
    if payload.is_active is not None and payload.is_active != target.is_active:
        target.is_active = payload.is_active
        changes.append("activated" if payload.is_active else "disabled")
    if changes:
        log_activity(db, admin.id, "Admin: user updated", f"{target.email}: {', '.join(changes)}")
        db.commit()
        db.refresh(target)
    return user_dict(target)


@router.delete("/users/{user_id}")
def admin_delete_user(user_id: str, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    target = db.get(User, user_id)
    if not target:
        raise HTTPException(status_code=404, detail="User not found.")
    if target.id == admin.id:
        raise HTTPException(status_code=400, detail="You cannot delete your own account.")
    email = target.email
    # Remove owned records in dependency order and delete stored files.
    for pred in db.query(Prediction).filter(Prediction.user_id == target.id).all():
        db.delete(pred)
    db.flush()
    for report in db.query(Report).filter(Report.user_id == target.id).all():
        try:
            Path(report.path).unlink(missing_ok=True)
        except OSError:
            pass
        db.delete(report)
    for run in db.query(TrainingRun).filter(TrainingRun.user_id == target.id).all():
        for model in list(run.models):
            try:
                Path(model.artifact_path).unlink(missing_ok=True)
            except OSError:
                pass
        db.delete(run)
    db.flush()
    for ds in db.query(Dataset).filter(Dataset.user_id == target.id).all():
        for path in (ds.raw_path, ds.processed_path):
            if path:
                try:
                    Path(path).unlink(missing_ok=True)
                except OSError:
                    pass
        db.delete(ds)
    for key in db.query(ApiKey).filter(ApiKey.user_id == target.id).all():
        db.delete(key)
    for activity in db.query(Activity).filter(Activity.user_id == target.id).all():
        db.delete(activity)
    db.flush()
    db.delete(target)
    log_activity(db, admin.id, "Admin: user deleted", email)
    db.commit()
    return {"message": "User and related records deleted."}


@router.get("/activities")
def admin_activities(
    q: str | None = Query(default=None, max_length=120),
    limit: int = Query(default=100, ge=1, le=500),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    activities = db.query(Activity).order_by(Activity.created_at.desc()).limit(1000).all()
    items = [activity_dict(a, include_user=True) for a in activities]
    if q and q.strip():
        needle = q.strip().lower()
        items = [i for i in items if needle in (str(i.get("action", "")) + " " + str(i.get("detail", "")) + " " + str(i.get("user_email", ""))).lower()]
    return {"items": items[:limit], "total": len(items)}
