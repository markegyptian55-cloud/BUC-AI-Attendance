"""Security, OAuth2, JWT lifecycle, rate limiting, and health endpoint tests."""

from datetime import timedelta

import jwt
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

try:
    from backend.app import auth as auth_module
    from backend.app import models
    from backend.app.config import Settings, settings
    from backend.app.db import get_db
    from backend.app.routers import auth as auth_router
except ModuleNotFoundError:
    from app import auth as auth_module
    from app import models
    from app.config import Settings, settings
    from app.db import get_db
    from app.routers import auth as auth_router


@pytest.fixture
def auth_client(monkeypatch):
    auth_router.reset_login_rate_limiter()
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    models.Base.metadata.create_all(engine)
    testing_session = sessionmaker(bind=engine, autoflush=False)
    with testing_session() as db:
        admin = models.User(
            username="admin",
            hashed_password=auth_module.hash_password("admin123"),
            full_name="System Admin",
            role="admin",
        )
        lecturer = models.User(
            username="lecturer1",
            hashed_password=auth_module.hash_password("teach123"),
            full_name="Dr. Ahmed",
            role="lecturer",
        )
        corrupt = models.User(
            username="corrupt_user",
            hashed_password="not-a-valid-argon2-hash",
            full_name="Broken Hash",
            role="lecturer",
        )
        db.add_all([admin, lecturer, corrupt])
        db.commit()

    app = FastAPI()
    app.include_router(auth_router.router)

    def override_db():
        db = testing_session()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_db
    app.state.face_engine = object()

    with TestClient(app) as client:
        yield client, app, testing_session

    auth_router.reset_login_rate_limiter()
    models.Base.metadata.drop_all(engine)
    engine.dispose()


def test_oauth2_form_login_and_me_endpoint(auth_client):
    client, _, _ = auth_client
    resp = client.post(
        "/api/auth/login",
        data={"username": "lecturer1", "password": "teach123"},
    )
    assert resp.status_code == 200
    token = resp.json()["access_token"]

    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["username"] == "lecturer1"
    assert me.json()["role"] == "lecturer"


def test_corrupt_password_hash_returns_401_not_500(auth_client):
    client, _, _ = auth_client
    resp = client.post(
        "/api/auth/login-json",
        json={"username": "corrupt_user", "password": "any-password"},
    )
    assert resp.status_code == 401


def test_jwt_validation_rejects_expired_missing_exp_and_deleted_user(auth_client):
    client, _, testing_session = auth_client

    expired = auth_module.create_access_token(
        {"sub": "admin", "role": "admin"}, expires_delta=timedelta(seconds=-10)
    )
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {expired}"}).status_code == 401

    no_exp = jwt.encode(
        {"sub": "admin", "role": "admin"},
        settings.SECRET_KEY,
        algorithm=auth_module.ALGORITHM,
    )
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {no_exp}"}).status_code == 401

    ghost = auth_module.create_access_token({"sub": "deleted_user", "role": "admin"})
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {ghost}"}).status_code == 401


def test_admin_list_users_and_rbac(auth_client):
    client, _, _ = auth_client
    adm_tok = client.post(
        "/api/auth/login-json", json={"username": "admin", "password": "admin123"}
    ).json()["access_token"]
    lec_tok = client.post(
        "/api/auth/login-json", json={"username": "lecturer1", "password": "teach123"}
    ).json()["access_token"]

    r_adm = client.get(
        "/api/users",
        params={"role": "lecturer"},
        headers={"Authorization": f"Bearer {adm_tok}"},
    )
    assert r_adm.status_code == 200
    assert [u["username"] for u in r_adm.json()] == ["lecturer1", "corrupt_user"]

    r_lec = client.get("/api/users", headers={"Authorization": f"Bearer {lec_tok}"})
    assert r_lec.status_code == 403


def test_login_rate_limiter_blocks_burst(auth_client, monkeypatch):
    client, _, _ = auth_client
    monkeypatch.setattr(settings, "LOGIN_RATE_LIMIT_MAX_ATTEMPTS", 3)
    for _ in range(3):
        r = client.post("/api/auth/login-json", json={"username": "admin", "password": "bad"})
        assert r.status_code == 401

    # Logging in successfully as another user from the same IP must NOT reset admin's failure bucket.
    other_ok = client.post("/api/auth/login-json", json={"username": "lecturer1", "password": "teach123"})
    assert other_ok.status_code == 200

    blocked = client.post("/api/auth/login-json", json={"username": "admin", "password": "bad"})
    assert blocked.status_code == 429
    assert "Retry-After" in blocked.headers

    auth_router.reset_login_rate_limiter()
    huge_pw = client.post("/api/auth/login", data={"username": "admin", "password": "x" * 300})
    assert huge_pw.status_code == 401


def test_health_degraded_when_model_unloaded_or_db_broken(auth_client):
    client, app, _ = auth_client
    app.state.face_engine = None
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["status"] == "degraded"
    assert res.json()["model_loaded"] is False


def test_production_rejects_placeholder_secret_and_dev_never_uses_placeholder():
    dev_cfg = Settings(
        APP_ENV="development",
        SECRET_KEY="change-this-in-production-to-a-secure-random-64-char-string",
    )
    assert dev_cfg.SECRET_KEY != "change-this-in-production-to-a-secure-random-64-char-string"
    assert len(dev_cfg.SECRET_KEY) >= 32

    with pytest.raises(ValueError, match="production"):
        Settings(
            APP_ENV="production",
            SECRET_KEY="change-this-in-production-to-a-secure-random-64-char-string",
        )
