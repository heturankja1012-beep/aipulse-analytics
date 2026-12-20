from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user, log_activity
from ..models import ApiKey, User
from ..schemas import ApiKeyRequest, LoginRequest, ProfileUpdate, RegisterRequest
from ..security import (
    create_access_token,
    generate_api_key,
    hash_password,
    validate_password,
    verify_password,
)
from ..serializers import api_key_dict, user_dict

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


def _auth_response(user: User) -> dict:
    return {"access_token": create_access_token(user.id), "token_type": "bearer", "user": user_dict(user)}


@router.post("/register", status_code=201)
def register(payload: RegisterRequest, db: Session = Depends(get_db)):
    email = payload.email.lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=409, detail="An account with this email already exists.")
    problem = validate_password(payload.password)
    if problem:
        raise HTTPException(status_code=400, detail=problem)
    user = User(
        email=email,
        full_name=payload.full_name,
        hashed_password=hash_password(payload.password),
        role="user",
    )
    db.add(user)
    db.flush()
    log_activity(db, user.id, "Account created", "Welcome to AIPulse Analytics")
    db.commit()
    db.refresh(user)
    return _auth_response(user)


@router.post("/login")
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == payload.email.strip().lower()).first()
    if not user or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(status_code=401, detail="Incorrect email or password.")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="This account is disabled. Contact an administrator.")
    log_activity(db, user.id, "Signed in", "Email and password login")
    db.commit()
    return _auth_response(user)


@router.get("/me")
def me(user: User = Depends(get_current_user)):
    return user_dict(user)


@router.put("/me")
def update_me(payload: ProfileUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if payload.full_name is not None:
        name = " ".join(payload.full_name.split())
        if len(name) < 2:
            raise HTTPException(status_code=400, detail="Enter your full name.")
        user.full_name = name
    if payload.new_password:
        if not payload.current_password or not verify_password(payload.current_password, user.hashed_password):
            raise HTTPException(status_code=400, detail="Your current password is incorrect.")
        problem = validate_password(payload.new_password)
        if problem:
            raise HTTPException(status_code=400, detail=problem)
        user.hashed_password = hash_password(payload.new_password)
        log_activity(db, user.id, "Password changed", "Password updated from profile")
    else:
        log_activity(db, user.id, "Profile updated", "Profile details changed")
    db.commit()
    db.refresh(user)
    return user_dict(user)


@router.get("/api-keys")
def list_api_keys(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    keys = db.query(ApiKey).filter(ApiKey.user_id == user.id).order_by(ApiKey.created_at.desc()).all()
    return {"items": [api_key_dict(k) for k in keys]}


@router.post("/api-keys", status_code=201)
def create_api_key(payload: ApiKeyRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    existing = db.query(ApiKey).filter(ApiKey.user_id == user.id).count()
    if existing >= 10:
        raise HTTPException(status_code=400, detail="You can have up to 10 active API keys. Delete an old key first.")
    plain, prefix, key_hash = generate_api_key()
    key = ApiKey(user_id=user.id, name=payload.name.strip(), prefix=prefix, key_hash=key_hash)
    db.add(key)
    log_activity(db, user.id, "API key created", payload.name.strip())
    db.commit()
    db.refresh(key)
    return {"key": plain, **api_key_dict(key)}


@router.delete("/api-keys/{key_id}")
def delete_api_key(key_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    key = db.query(ApiKey).filter(ApiKey.id == key_id, ApiKey.user_id == user.id).first()
    if not key:
        raise HTTPException(status_code=404, detail="API key not found.")
    db.delete(key)
    log_activity(db, user.id, "API key revoked", key.name)
    db.commit()
    return {"message": "API key revoked."}
