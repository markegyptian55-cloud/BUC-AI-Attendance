"""Authentication, user directory, and system health endpoints."""

from collections import defaultdict, deque
import logging
import threading
import time
from typing import Deque, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import text
from sqlalchemy.orm import Session

try:
    from ..auth import (
        create_access_token,
        dummy_verify_password,
        get_current_user,
        require_role,
        verify_password,
    )
    from ..config import settings
    from ..db import get_db
    from ..models import User
    from ..schemas import HealthCheck, Token, UserLogin, UserOut
    from ..services.matcher import vector_cache
except (ImportError, ValueError):
    try:
        from backend.app.auth import (
            create_access_token,
            dummy_verify_password,
            get_current_user,
            require_role,
            verify_password,
        )
        from backend.app.config import settings
        from backend.app.db import get_db
        from backend.app.models import User
        from backend.app.schemas import HealthCheck, Token, UserLogin, UserOut
        from backend.app.services.matcher import vector_cache
    except ModuleNotFoundError:
        from app.auth import (
            create_access_token,
            dummy_verify_password,
            get_current_user,
            require_role,
            verify_password,
        )
        from app.config import settings
        from app.db import get_db
        from app.models import User
        from app.schemas import HealthCheck, Token, UserLogin, UserOut
        from app.services.matcher import vector_cache


_logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api", tags=["auth"])

_MAX_PASSWORD_LEN = 256
_rate_lock = threading.Lock()
_failed_attempts: Dict[str, Deque[float]] = defaultdict(deque)
_ip_attempts: Dict[str, Deque[float]] = defaultdict(deque)


def reset_login_rate_limiter() -> None:
    """Clear in-memory login attempt tracking (for isolated test suites)."""
    with _rate_lock:
        _failed_attempts.clear()
        _ip_attempts.clear()


def _prune_store(store: Dict[str, Deque[float]], active_key: str, now: float, window: int) -> None:
    keys = [active_key] if len(store) <= 256 else list(store.keys())
    for key in keys:
        bucket = store.get(key)
        if bucket is None:
            continue
        while bucket and now - bucket[0] > window:
            bucket.popleft()
        if not bucket:
            store.pop(key, None)


def _rate_account_key(client_ip: str, username: str) -> str:
    return f"{client_ip}\0{username.strip().lower()}"


def _enforce_login_rate_limit(client_ip: str, account_key: str) -> None:
    max_attempts = settings.LOGIN_RATE_LIMIT_MAX_ATTEMPTS
    window = settings.LOGIN_RATE_LIMIT_WINDOW_SEC
    if max_attempts <= 0 or window <= 0:
        return
    ip_cap = max(max_attempts * 2, max_attempts)
    now = time.monotonic()
    with _rate_lock:
        _prune_store(_failed_attempts, account_key, now, window)
        _prune_store(_ip_attempts, client_ip, now, window)

        acct_bucket = _failed_attempts[account_key]
        if len(acct_bucket) >= max_attempts:
            retry_after = max(1, int(window - (now - acct_bucket[0])))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many login attempts. Please wait before trying again.",
                headers={"Retry-After": str(retry_after)},
            )

        ip_bucket = _ip_attempts[client_ip]
        if len(ip_bucket) >= ip_cap:
            retry_after = max(1, int(window - (now - ip_bucket[0])))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many login attempts. Please wait before trying again.",
                headers={"Retry-After": str(retry_after)},
            )
        ip_bucket.append(now)


def _record_login_failure(account_key: str) -> None:
    if settings.LOGIN_RATE_LIMIT_MAX_ATTEMPTS <= 0 or settings.LOGIN_RATE_LIMIT_WINDOW_SEC <= 0:
        return
    with _rate_lock:
        _failed_attempts[account_key].append(time.monotonic())


def _clear_login_failures(account_key: str) -> None:
    with _rate_lock:
        _failed_attempts.pop(account_key, None)


def _authenticate(username: str, password: str, request: Request, db: Session) -> Token:
    client_ip = request.client.host if request.client else "unknown"
    account_key = _rate_account_key(client_ip, username)
    _enforce_login_rate_limit(client_ip, account_key)

    if len(password) > _MAX_PASSWORD_LEN:
        _record_login_failure(account_key)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect username or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user = db.query(User).filter(User.username == username).first()
    if user is None:
        dummy_verify_password(password)
        valid = False
    else:
        valid = verify_password(password, user.hashed_password)

    if not valid:
        _record_login_failure(account_key)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect username or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    _clear_login_failures(account_key)
    access_token = create_access_token(data={"sub": user.username, "role": user.role})
    return Token(access_token=access_token, token_type="bearer")


@router.post("/auth/login", response_model=Token)
def login(
    request: Request,
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db),
) -> Token:
    """Authenticate using OAuth2 form fields and return a bearer token."""
    return _authenticate(form_data.username.strip(), form_data.password, request, db)


@router.post("/auth/login-json", response_model=Token)
def login_json(
    request: Request,
    credentials: UserLogin,
    db: Session = Depends(get_db),
) -> Token:
    """Authenticate using JSON credentials and return a bearer token."""
    return _authenticate(credentials.username, credentials.password, request, db)


@router.get("/auth/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)) -> UserOut:
    """Return the profile for the authenticated user."""
    return UserOut.model_validate(current_user)


@router.get("/users", response_model=List[UserOut])
def list_users(
    role: Optional[Literal["admin", "lecturer"]] = Query(None),
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_role("admin")),
) -> List[UserOut]:
    """List registered staff accounts (optionally filtered by role) for admin assignment."""
    query = db.query(User)
    if role is not None:
        query = query.filter(User.role == role)
    users = query.order_by(User.id.asc()).all()
    return [UserOut.model_validate(u) for u in users]


@router.get("/health", response_model=HealthCheck)
def health_check(request: Request, db: Session = Depends(get_db)) -> HealthCheck:
    """Report database connectivity, model availability, and cached vector count."""
    try:
        db.execute(text("SELECT 1"))
        db_status = "ok"
    except Exception:
        _logger.exception("Health check DB ping failed")
        db_status = "error"

    face_engine = getattr(request.app.state, "face_engine", None)
    model_loaded = face_engine is not None
    cached_vectors_count = vector_cache.count()

    return HealthCheck(
        status="healthy" if (db_status == "ok" and model_loaded) else "degraded",
        model_loaded=model_loaded,
        cached_vectors_count=cached_vectors_count,
        database=db_status,
    )
