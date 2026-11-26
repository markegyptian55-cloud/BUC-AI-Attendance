"""Tests for backend/scripts/create_user.py CLI user provisioning."""

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

try:
    from backend.app.auth import verify_password
    from backend.app.models import Base, User
    from backend.scripts import create_user as seeder
except ModuleNotFoundError:
    from app.auth import verify_password
    from app.models import Base, User
    from scripts import create_user as seeder


def test_seed_defaults_and_idempotency(tmp_path, monkeypatch):
    eng = create_engine(f"sqlite:///{(tmp_path / 'seed.db').as_posix()}")
    Base.metadata.create_all(eng)
    TestSession = sessionmaker(bind=eng)
    monkeypatch.setattr(seeder, "engine", eng)
    monkeypatch.setattr(seeder, "SessionLocal", TestSession)

    assert seeder.main(["--seed-defaults"]) == 0
    assert seeder.main(["--seed-defaults"]) == 0  # idempotent second run

    with TestSession() as db:
        users = db.query(User).order_by(User.username.asc()).all()
        assert [u.username for u in users] == ["admin", "lecturer1"]
        assert verify_password("admin123", users[0].hashed_password)
        assert verify_password("teach123", users[1].hashed_password)

    assert seeder.main([
        "--username", "dr_mona",
        "--password", "secret99",
        "--full-name", "Dr. Mona",
        "--role", "lecturer",
    ]) == 0
    with TestSession() as db:
        mona = db.query(User).filter_by(username="dr_mona").one()
        assert mona.role == "lecturer"
        assert verify_password("secret99", mona.hashed_password)

    eng.dispose()
