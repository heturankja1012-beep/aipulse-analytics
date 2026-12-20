from datetime import datetime

from fastapi import Depends, Header, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from .database import get_db
from .models import Activity, ApiKey, User, utcnow
from .security import decode_access_token, hash_api_key

bearer = HTTPBearer(auto_error=False)


def _user_from_token(token: str | None, db: Session) -> User | None:
    if not token:
        return None
    user_id = decode_access_token(token)
    if not user_id:
        return None
    return db.get(User, user_id)


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
) -> User:
    token = credentials.credentials if credentials else None
    user = _user_from_token(token, db)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired login session.")
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This account is disabled.")
    return user


def get_user_from_bearer_or_api_key(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
    x_api_key: str | None = Header(default=None, alias="X-API-Key"),
    db: Session = Depends(get_db),
) -> User:
    if x_api_key:
        key = db.query(ApiKey).filter(ApiKey.key_hash == hash_api_key(x_api_key)).first()
        if key:
            user = db.get(User, key.user_id)
            if user and user.is_active:
                key.last_used_at = utcnow()
                db.commit()
                return user
        raise HTTPException(status_code=401, detail="Invalid API key.")
    user = _user_from_token(credentials.credentials if credentials else None, db)
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="Invalid credentials.")
    return user


def require_admin(user: User = Depends(get_current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(status_code=403, detail="Administrator access is required.")
    return user


def log_activity(db: Session, user_id: str, action: str, detail: str = "") -> None:
    db.add(Activity(user_id=user_id, action=action, detail=detail[:300]))
