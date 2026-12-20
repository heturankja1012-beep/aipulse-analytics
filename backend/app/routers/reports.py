from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from ..config import REPORT_DIR
from ..database import get_db
from ..deps import get_current_user, log_activity
from ..models import Prediction, Report, TrainingRun, User
from ..serializers import loads, prediction_summary, report_dict, training_dict
from ..services.reports import (
    generate_prediction_excel,
    generate_prediction_pdf,
    generate_training_excel,
    generate_training_pdf,
)

router = APIRouter(prefix="/api/reports", tags=["Reports"])


def _report_dir(user_id: str) -> Path:
    folder = REPORT_DIR / user_id
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def _owned_training(training_id: str, user: User, db: Session) -> TrainingRun:
    run = db.query(TrainingRun).filter(TrainingRun.id == training_id, TrainingRun.user_id == user.id).first()
    if not run:
        raise HTTPException(status_code=404, detail="Training run not found.")
    return run


def _owned_prediction(prediction_id: str, user: User, db: Session) -> Prediction:
    pred = db.query(Prediction).filter(Prediction.id == prediction_id, Prediction.user_id == user.id).first()
    if not pred:
        raise HTTPException(status_code=404, detail="Prediction not found.")
    return pred


def _save_report(db: Session, user: User, kind: str, fmt: str, filename: str, path: str, training_id: str | None = None, prediction_id: str | None = None) -> Report:
    report = Report(
        user_id=user.id,
        training_id=training_id,
        prediction_id=prediction_id,
        kind=kind,
        format=fmt,
        filename=filename,
        path=str(path),
        size_bytes=Path(path).stat().st_size if Path(path).exists() else 0,
    )
    db.add(report)
    return report


@router.post("/training/{training_id}", status_code=201)
def create_training_report(
    training_id: str,
    format: Literal["pdf", "excel"] = Query(default="pdf"),
    prediction_id: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    run = _owned_training(training_id, user, db)
    if prediction_id:
        pred = _owned_prediction(prediction_id, user, db)
        if pred.training_id != run.id:
            raise HTTPException(status_code=400, detail="That prediction belongs to a different training run.")
        linked = [pred]
    else:
        linked = (
            db.query(Prediction)
            .filter(Prediction.training_id == run.id, Prediction.user_id == user.id)
            .order_by(Prediction.created_at.desc())
            .limit(10)
            .all()
        )
    training = training_dict(run)
    profile = loads(run.dataset.profile_json) if run.dataset else None
    prediction_list = [prediction_summary(p) for p in linked]
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    ext = "pdf" if format == "pdf" else "xlsx"
    filename = f"training_report_{run.id[:8]}_{stamp}.{ext}"
    path = _report_dir(user.id) / filename
    try:
        if format == "pdf":
            generate_training_pdf(training, profile, prediction_list, str(path), user.full_name)
        else:
            generate_training_excel(training, profile, prediction_list, str(path), user.full_name)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Could not generate the report: {exc}") from exc
    report = _save_report(db, user, "training", format, filename, str(path), training_id=run.id, prediction_id=prediction_id)
    log_activity(db, user.id, "Report generated", f"{format.upper()} training report for {run.name}")
    db.commit()
    db.refresh(report)
    return report_dict(report)


@router.post("/prediction/{prediction_id}", status_code=201)
def create_prediction_report(
    prediction_id: str,
    format: Literal["pdf", "excel"] = Query(default="pdf"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    pred = _owned_prediction(prediction_id, user, db)
    training = training_dict(pred.training) if pred.training else None
    data = prediction_summary(pred)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    ext = "pdf" if format == "pdf" else "xlsx"
    filename = f"prediction_report_{pred.id[:8]}_{stamp}.{ext}"
    path = _report_dir(user.id) / filename
    try:
        if format == "pdf":
            generate_prediction_pdf(training, data, str(path), user.full_name)
        else:
            generate_prediction_excel(training, data, str(path), user.full_name)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Could not generate the report: {exc}") from exc
    report = _save_report(db, user, "prediction", format, filename, str(path), training_id=pred.training_id, prediction_id=pred.id)
    log_activity(db, user.id, "Report generated", f"{format.upper()} prediction report for {pred.mode} prediction")
    db.commit()
    db.refresh(report)
    return report_dict(report)


@router.get("")
def list_reports(
    kind: str | None = Query(default=None),
    format: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = db.query(Report).filter(Report.user_id == user.id)
    if kind in ("training", "prediction"):
        query = query.filter(Report.kind == kind)
    if format in ("pdf", "excel"):
        query = query.filter(Report.format == format)
    reports = query.order_by(Report.created_at.desc()).all()
    return {"items": [report_dict(r) for r in reports]}


def _owned_report(report_id: str, user: User, db: Session) -> Report:
    report = db.query(Report).filter(Report.id == report_id, Report.user_id == user.id).first()
    if not report:
        raise HTTPException(status_code=404, detail="Report not found.")
    return report


@router.get("/{report_id}/download")
def download_report(report_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    report = _owned_report(report_id, user, db)
    path = Path(report.path)
    if not path.exists():
        raise HTTPException(status_code=404, detail="The report file is missing. Generate it again.")
    media = "application/pdf" if report.format == "pdf" else "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    return FileResponse(str(path), filename=report.filename, media_type=media)


@router.delete("/{report_id}")
def delete_report(report_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    report = _owned_report(report_id, user, db)
    try:
        Path(report.path).unlink(missing_ok=True)
    except OSError:
        pass
    filename = report.filename
    db.delete(report)
    log_activity(db, user.id, "Report deleted", filename)
    db.commit()
    return {"message": "Report deleted."}
