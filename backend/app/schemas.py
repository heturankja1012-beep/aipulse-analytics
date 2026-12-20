import re
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$")


class RegisterRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    email: str = Field(max_length=255)
    password: str = Field(min_length=8, max_length=128)

    @field_validator("email")
    @classmethod
    def valid_email(cls, value: str) -> str:
        value = value.strip().lower()
        if not EMAIL_RE.match(value):
            raise ValueError("Enter a valid email address.")
        return value

    @field_validator("full_name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        value = " ".join(value.split())
        if len(value) < 2:
            raise ValueError("Enter your full name.")
        return value


class LoginRequest(BaseModel):
    email: str = Field(max_length=255)
    password: str = Field(max_length=128)


class ProfileUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    current_password: str | None = None
    new_password: str | None = Field(default=None, min_length=8, max_length=128)


class ManualDatasetRequest(BaseModel):
    name: str = Field(min_length=2, max_length=140)
    description: str = Field(default="", max_length=1000)
    columns: list[str] = Field(min_length=1, max_length=100)
    rows: list[dict[str, Any]] = Field(min_length=1)


class CleanDatasetRequest(BaseModel):
    drop_duplicates: bool = True
    drop_missing_target: bool = False
    missing_strategy: Literal["auto", "drop_rows", "median_mode"] = "auto"
    drop_high_missing: bool = True
    high_missing_threshold: float = Field(default=0.6, ge=0.2, le=0.95)


class TrainRequest(BaseModel):
    dataset_id: str
    name: str | None = Field(default=None, max_length=160)
    target_column: str
    feature_columns: list[str] | None = None
    task_type: Literal["auto", "regression", "classification"] = "auto"
    model_mode: Literal["auto", "manual"] = "auto"
    selected_models: list[str] | None = None
    tune: bool = True
    time_column: str | None = None


class DriftRequest(BaseModel):
    dataset_id: str


class SinglePredictionRequest(BaseModel):
    model_id: str
    inputs: dict[str, Any]


class ActualRequest(BaseModel):
    actual: Any


class ApiKeyRequest(BaseModel):
    name: str = Field(min_length=2, max_length=80)


class AdminUserUpdate(BaseModel):
    role: Literal["user", "admin"] | None = None
    is_active: bool | None = None


class V1PredictRequest(BaseModel):
    model_id: str
    inputs: dict[str, Any]
