import os
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from ..config import MAX_UPLOAD_MB, UPLOAD_DIR
from ..database import get_db
from ..deps import get_current_user, log_activity
from ..models import Dataset, TrainingRun, User, uid
from ..schemas import CleanDatasetRequest, ManualDatasetRequest
from ..serializers import dataset_dict, dumps, loads
from ..services.data_service import (
    ALLOWED_EXTENSIONS,
    DataError,
    clean_dataframe,
    manual_dataframe,
    profile_dataframe,
    read_bytes,
    read_file,
    save_csv,
)

router = APIRouter(prefix="/api/datasets", tags=["Datasets"])


def get_owned_dataset(dataset_id: str, user: User, db: Session) -> Dataset:
    dataset = db.query(Dataset).filter(Dataset.id == dataset_id, Dataset.user_id == user.id).first()
    if not dataset:
        raise HTTPException(status_code=404, detail="Dataset not found.")
    return dataset


def dataset_dataframe(dataset: Dataset):
    """Return the cleaned CSV when available, otherwise the raw upload."""
    if dataset.processed_path and Path(dataset.processed_path).exists():
        return read_file(dataset.processed_path, "csv")
    return read_file(dataset.raw_path, dataset.file_type)


def _user_dir(user_id: str) -> Path:
    folder = UPLOAD_DIR / user_id
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def _safe_original_name(filename: str | None) -> str:
    return os.path.basename((filename or "dataset").replace("\\", "/"))[:255]


@router.post("/upload", status_code=201)
async def upload_dataset(
    file: UploadFile = File(...),
    name: str = Form(default=""),
    description: str = Form(default=""),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    original = _safe_original_name(file.filename)
    ext = original.rsplit(".", 1)[-1].lower() if "." in original else ""
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=400, detail="Unsupported file type. Upload a CSV, XLSX or JSON file.")
    limit = MAX_UPLOAD_MB * 1024 * 1024
    content = await file.read(limit + 1)
    if len(content) > limit:
        raise HTTPException(status_code=413, detail=f"The file is too large. The limit is {MAX_UPLOAD_MB} MB.")
    if not content:
        raise HTTPException(status_code=400, detail="The uploaded file is empty.")
    try:
        df = read_bytes(content, ext)
        profile = profile_dataframe(df)
    except DataError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    dataset_id = uid()
    folder = _user_dir(user.id)
    raw_path = folder / f"{dataset_id}.{ext}"
    raw_path.write_bytes(content)
    display_name = (name or Path(original).stem or "Dataset").strip()[:140]
    dataset = Dataset(
        id=dataset_id,
        user_id=user.id,
        name=display_name,
        description=(description or "").strip()[:1000],
        original_filename=original,
        file_type=ext,
        raw_path=str(raw_path),
        row_count=int(df.shape[0]),
        column_count=int(df.shape[1]),
        quality_score=float(profile["quality"]["score"]),
        profile_json=dumps(profile),
        cleaning_json=dumps({}),
    )
    db.add(dataset)
    log_activity(db, user.id, "Dataset uploaded", f"{display_name} · {df.shape[0]:,} rows × {df.shape[1]} columns")
    db.commit()
    db.refresh(dataset)
    return dataset_dict(dataset, profile, detail=True)


@router.post("/manual", status_code=201)
def create_manual_dataset(payload: ManualDatasetRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    try:
        df = manual_dataframe(payload.columns, payload.rows)
        if len(df) > 50000:
            raise DataError("Manual entry is limited to 50,000 rows. Upload a file instead.")
        if len(df.columns) < 2:
            raise DataError("Add at least two columns: one feature and one target.")
        profile = profile_dataframe(df)
    except DataError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    dataset_id = uid()
    folder = _user_dir(user.id)
    raw_path = folder / f"{dataset_id}.csv"
    save_csv(df, str(raw_path))
    dataset = Dataset(
        id=dataset_id,
        user_id=user.id,
        name=payload.name.strip()[:140],
        description=payload.description.strip()[:1000],
        original_filename="manual_entry.csv",
        file_type="csv",
        raw_path=str(raw_path),
        row_count=int(df.shape[0]),
        column_count=int(df.shape[1]),
        quality_score=float(profile["quality"]["score"]),
        profile_json=dumps(profile),
        cleaning_json=dumps({}),
    )
    db.add(dataset)
    log_activity(db, user.id, "Manual dataset created", f"{dataset.name} · {df.shape[0]} rows × {df.shape[1]} columns")
    db.commit()
    db.refresh(dataset)
    return dataset_dict(dataset, profile, detail=True)


@router.get("")
def list_datasets(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    items = db.query(Dataset).filter(Dataset.user_id == user.id).order_by(Dataset.created_at.desc()).all()
    result = []
    for ds in items:
        profile = loads(ds.profile_json)
        data = dataset_dict(ds, None)
        data["numeric_columns"] = profile.get("numeric_columns", 0)
        data["categorical_columns"] = profile.get("categorical_columns", 0)
        data["missing_pct"] = profile.get("missing_pct", 0)
        data["duplicate_rows"] = profile.get("duplicate_rows", 0)
        data["quality_grade"] = (profile.get("quality") or {}).get("grade", "—")
        result.append(data)
    return {"items": result}


@router.get("/{dataset_id}")
def get_dataset(dataset_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    ds = get_owned_dataset(dataset_id, user, db)
    profile = loads(ds.profile_json)
    return dataset_dict(ds, profile, detail=True)


@router.post("/{dataset_id}/clean")
def clean_dataset(dataset_id: str, payload: CleanDatasetRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    ds = get_owned_dataset(dataset_id, user, db)
    try:
        raw = read_file(ds.raw_path, ds.file_type)
        cleaned, summary = clean_dataframe(raw, payload.model_dump())
        if cleaned.shape[1] < 2:
            raise DataError("Cleaning left fewer than two columns. Keep more columns and try again.")
        profile = profile_dataframe(cleaned)
    except (DataError, FileNotFoundError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    processed_path = _user_dir(user.id) / f"{dataset_id}_clean.csv"
    save_csv(cleaned, str(processed_path))
    summary["target_column"] = None
    ds.processed_path = str(processed_path)
    ds.row_count = int(cleaned.shape[0])
    ds.column_count = int(cleaned.shape[1])
    ds.quality_score = float(profile["quality"]["score"])
    ds.profile_json = dumps(profile)
    ds.cleaning_json = dumps(summary)
    log_activity(db, user.id, "Dataset cleaned", f"{ds.name} · {summary['rows_before']:,} → {summary['rows_after']:,} rows · quality {profile['quality']['score']}")
    db.commit()
    db.refresh(ds)
    return dataset_dict(ds, profile, detail=True)


@router.post("/{dataset_id}/reset-cleaning")
def reset_cleaning(dataset_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    ds = get_owned_dataset(dataset_id, user, db)
    try:
        raw = read_file(ds.raw_path, ds.file_type)
        profile = profile_dataframe(raw)
    except (DataError, FileNotFoundError) as exc:
        raise HTTPException(status_code=400, detail=f"The original file cannot be read: {exc}") from exc
    if ds.processed_path:
        try:
            Path(ds.processed_path).unlink(missing_ok=True)
        except OSError:
            pass
    ds.processed_path = None
    ds.row_count = int(raw.shape[0])
    ds.column_count = int(raw.shape[1])
    ds.quality_score = float(profile["quality"]["score"])
    ds.profile_json = dumps(profile)
    ds.cleaning_json = dumps({})
    log_activity(db, user.id, "Dataset cleaning reset", ds.name)
    db.commit()
    db.refresh(ds)
    return dataset_dict(ds, profile, detail=True)


@router.get("/{dataset_id}/download")
def download_dataset(dataset_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    ds = get_owned_dataset(dataset_id, user, db)
    is_clean = bool(ds.processed_path and Path(ds.processed_path).exists())
    path = ds.processed_path if is_clean else ds.raw_path
    if not path or not Path(path).exists():
        raise HTTPException(status_code=404, detail="The dataset file is not available.")
    filename = f"{Path(ds.name).stem[:60]}_{'cleaned' if is_clean else 'original'}.{'csv' if is_clean else ds.file_type}"
    return FileResponse(path, filename=filename)


@router.delete("/{dataset_id}")
def delete_dataset(dataset_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    ds = get_owned_dataset(dataset_id, user, db)
    runs = db.query(TrainingRun).filter(TrainingRun.dataset_id == ds.id).count()
    if runs:
        raise HTTPException(status_code=409, detail="This dataset is used by a training run. Delete the training run first.")
    for path in (ds.raw_path, ds.processed_path):
        if path:
            try:
                Path(path).unlink(missing_ok=True)
            except OSError:
                pass
    name = ds.name
    db.delete(ds)
    log_activity(db, user.id, "Dataset deleted", name)
    db.commit()
    return {"message": "Dataset deleted."}
