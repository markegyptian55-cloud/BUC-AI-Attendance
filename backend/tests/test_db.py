"""Tests for SQLite path resolution, WAL pragmas, foreign key cascades, and concurrent writes."""

import concurrent.futures
import shutil
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import sessionmaker

try:
    from backend.app.db import Base, _configure_sqlite_connection, _resolve_database_url
    from backend.app.models import FaceEmbedding, Student
except ModuleNotFoundError:
    from app.db import Base, _configure_sqlite_connection, _resolve_database_url
    from app.models import FaceEmbedding, Student


def test_resolve_database_url_preserves_relative_subdirectories():
    project_root = Path(__file__).resolve().parents[2]
    resolved_default = _resolve_database_url("sqlite:///../data/attendance.db")
    assert resolved_default == f"sqlite:///{(project_root / 'data' / 'attendance.db').resolve().as_posix()}"

    custom_dir = project_root / "custom_dir"
    preexisting = custom_dir.exists()
    try:
        resolved_custom = _resolve_database_url("sqlite:///./custom_dir/nested/test.db")
        assert resolved_custom == f"sqlite:///{(custom_dir / 'nested' / 'test.db').resolve().as_posix()}"
    finally:
        if not preexisting and custom_dir.exists():
            shutil.rmtree(custom_dir, ignore_errors=True)

    assert _resolve_database_url("sqlite:///:memory:") == "sqlite:///:memory:"
    assert _resolve_database_url("sqlite:///file::memory:?cache=shared") == "sqlite:///file::memory:?cache=shared"


def test_file_backed_sqlite_wal_fk_and_concurrent_writes(tmp_path):
    db_file = tmp_path / "wal_test.db"
    eng = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False, "timeout": 30},
        pool_pre_ping=True,
    )
    event.listen(eng, "connect", _configure_sqlite_connection)
    Base.metadata.create_all(eng)
    LocalSession = sessionmaker(bind=eng, autoflush=False)

    with LocalSession() as db:
        mode = db.execute(text("PRAGMA journal_mode")).scalar()
        fk = db.execute(text("PRAGMA foreign_keys")).scalar()
        assert str(mode).lower() == "wal"
        assert fk == 1

    def insert_student(idx: int) -> None:
        with LocalSession() as db:
            s = Student(
                student_code=f"WAL_{idx}",
                full_name=f"Student {idx}",
                level="1",
                group_name="A",
                consent_at=datetime.now(timezone.utc),
            )
            db.add(s)
            db.flush()
            db.add(FaceEmbedding(student_id=s.id, vector=b"\x00" * 2048, angle="front"))
            db.commit()

    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(insert_student, range(16)))

    with LocalSession() as db:
        assert db.query(Student).count() == 16
        assert db.query(FaceEmbedding).count() == 16
        # Verify FK cascade delete works cleanly under configured PRAGMA foreign_keys=ON.
        first = db.query(Student).first()
        db.delete(first)
        db.commit()
        assert db.query(FaceEmbedding).count() == 15

    eng.dispose()
