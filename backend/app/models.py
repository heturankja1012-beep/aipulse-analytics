import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import relationship

from .database import Base


def uid() -> str:
    return uuid.uuid4().hex


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def iso(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    return dt.isoformat(timespec="seconds") + "Z"


class User(Base):
    __tablename__ = "users"
    id = Column(String(32), primary_key=True, default=uid)
    email = Column(String(255), unique=True, index=True, nullable=False)
    full_name = Column(String(120), nullable=False)
    hashed_password = Column(String(255), nullable=False)
    role = Column(String(20), default="user", nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=utcnow, nullable=False)

    datasets = relationship("Dataset", back_populates="owner", cascade="all, delete-orphan")
    trainings = relationship("TrainingRun", back_populates="owner", cascade="all, delete-orphan")
    predictions = relationship("Prediction", back_populates="owner", cascade="all, delete-orphan")
    reports = relationship("Report", back_populates="owner", cascade="all, delete-orphan")
    api_keys = relationship("ApiKey", back_populates="owner", cascade="all, delete-orphan")
    activities = relationship("Activity", back_populates="owner", cascade="all, delete-orphan")


class ApiKey(Base):
    __tablename__ = "api_keys"
    id = Column(String(32), primary_key=True, default=uid)
    user_id = Column(String(32), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(80), nullable=False)
    prefix = Column(String(20), nullable=False)
    key_hash = Column(String(64), unique=True, nullable=False)
    last_used_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=utcnow, nullable=False)
    owner = relationship("User", back_populates="api_keys")


class Dataset(Base):
    __tablename__ = "datasets"
    id = Column(String(32), primary_key=True, default=uid)
    user_id = Column(String(32), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(140), nullable=False)
    description = Column(Text, default="")
    original_filename = Column(String(255), nullable=False)
    file_type = Column(String(10), nullable=False)
    raw_path = Column(String(500), nullable=False)
    processed_path = Column(String(500), nullable=True)
    row_count = Column(Integer, default=0)
    column_count = Column(Integer, default=0)
    quality_score = Column(Float, default=0)
    profile_json = Column(Text, default="{}")
    cleaning_json = Column(Text, default="{}")
    created_at = Column(DateTime, default=utcnow, nullable=False)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)

    owner = relationship("User", back_populates="datasets")
    trainings = relationship("TrainingRun", back_populates="dataset")


class TrainingRun(Base):
    __tablename__ = "training_runs"
    id = Column(String(32), primary_key=True, default=uid)
    user_id = Column(String(32), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    dataset_id = Column(String(32), ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(160), nullable=False)
    target_column = Column(String(160), nullable=False)
    feature_columns_json = Column(Text, default="[]")
    time_column = Column(String(160), nullable=True)
    task_type = Column(String(20), nullable=False)
    model_mode = Column(String(20), default="auto")
    tune = Column(Boolean, default=True)
    status = Column(String(20), default="completed")
    primary_metric = Column(String(30), default="accuracy")
    best_model_name = Column(String(100), nullable=True)
    best_model_id = Column(String(32), nullable=True)
    metrics_summary_json = Column(Text, default="{}")
    preprocessing_json = Column(Text, default="{}")
    charts_json = Column(Text, default="{}")
    feature_importance_json = Column(Text, default="[]")
    explanation = Column(Text, default="")
    limitations_json = Column(Text, default="[]")
    recommendations_json = Column(Text, default="[]")
    created_at = Column(DateTime, default=utcnow, nullable=False)
    completed_at = Column(DateTime, nullable=True)

    owner = relationship("User", back_populates="trainings")
    dataset = relationship("Dataset", back_populates="trainings")
    models = relationship("TrainedModel", back_populates="training", cascade="all, delete-orphan")
    predictions = relationship("Prediction", back_populates="training")


class TrainedModel(Base):
    __tablename__ = "trained_models"
    id = Column(String(32), primary_key=True, default=uid)
    training_id = Column(String(32), ForeignKey("training_runs.id", ondelete="CASCADE"), nullable=False, index=True)
    algorithm = Column(String(60), nullable=False)
    name = Column(String(100), nullable=False)
    is_best = Column(Boolean, default=False)
    artifact_path = Column(String(500), nullable=False)
    metrics_json = Column(Text, default="{}")
    train_metrics_json = Column(Text, default="{}")
    cv_json = Column(Text, default="{}")
    params_json = Column(Text, default="{}")
    created_at = Column(DateTime, default=utcnow, nullable=False)

    training = relationship("TrainingRun", back_populates="models")
    predictions = relationship("Prediction", back_populates="model")


class Prediction(Base):
    __tablename__ = "predictions"
    id = Column(String(32), primary_key=True, default=uid)
    user_id = Column(String(32), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    model_id = Column(String(32), ForeignKey("trained_models.id", ondelete="CASCADE"), nullable=False, index=True)
    training_id = Column(String(32), ForeignKey("training_runs.id", ondelete="CASCADE"), nullable=False, index=True)
    dataset_id = Column(String(32), ForeignKey("datasets.id", ondelete="SET NULL"), nullable=True)
    mode = Column(String(20), default="single")
    inputs_json = Column(Text, default="{}")
    prediction_json = Column(Text, default="{}")
    actual_json = Column(Text, nullable=True)
    explanations_json = Column(Text, default="[]")
    summary_json = Column(Text, default="{}")
    created_at = Column(DateTime, default=utcnow, nullable=False, index=True)

    owner = relationship("User", back_populates="predictions")
    model = relationship("TrainedModel", back_populates="predictions")
    training = relationship("TrainingRun", back_populates="predictions")


class Report(Base):
    __tablename__ = "reports"
    id = Column(String(32), primary_key=True, default=uid)
    user_id = Column(String(32), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    training_id = Column(String(32), nullable=True)
    prediction_id = Column(String(32), nullable=True)
    kind = Column(String(30), default="training")
    format = Column(String(10), nullable=False)
    filename = Column(String(255), nullable=False)
    path = Column(String(500), nullable=False)
    size_bytes = Column(Integer, default=0)
    created_at = Column(DateTime, default=utcnow, nullable=False)

    owner = relationship("User", back_populates="reports")


class Activity(Base):
    __tablename__ = "activities"
    id = Column(String(32), primary_key=True, default=uid)
    user_id = Column(String(32), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    action = Column(String(80), nullable=False)
    detail = Column(String(300), default="")
    created_at = Column(DateTime, default=utcnow, nullable=False, index=True)

    owner = relationship("User", back_populates="activities")
