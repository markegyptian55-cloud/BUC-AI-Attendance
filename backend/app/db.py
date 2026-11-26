"""SQLite engine and session configuration."""

from pathlib import Path

from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, sessionmaker

try:
    from .config import settings
except (ImportError, ValueError):
    try:
        from backend.app.config import settings
    except ModuleNotFoundError:
        from app.config import settings


def _resolve_database_url(url: str) -> str:
    """Resolve relative SQLite paths cleanly while keeping subdirectories and URIs intact."""
    prefix = "sqlite:///"
    if not url.startswith(prefix):
        return url

    raw_path = url[len(prefix):]
    if raw_path == ":memory:" or raw_path.startswith("file:"):
        return url

    database_path = Path(raw_path)
    if database_path.is_absolute():
        database_path.parent.mkdir(parents=True, exist_ok=True)
        return url

    backend_dir = Path(__file__).resolve().parents[1]
    project_root = backend_dir.parent
    anchor = backend_dir if database_path.parts and database_path.parts[0] == ".." else project_root
    resolved_path = (anchor / database_path).resolve()
    resolved_path.parent.mkdir(parents=True, exist_ok=True)
    return f"sqlite:///{resolved_path.as_posix()}"


_resolved_url = _resolve_database_url(settings.DATABASE_URL)
engine = create_engine(
    _resolved_url,
    connect_args={"check_same_thread": False, "timeout": 30},
    pool_pre_ping=True,
)


@event.listens_for(engine, "connect")
def _configure_sqlite_connection(dbapi_connection, _connection_record) -> None:
    """Apply SQLite concurrency and integrity settings to each connection."""
    cursor = dbapi_connection.cursor()
    try:
        cursor.execute("PRAGMA busy_timeout=30000")
        cursor.execute("PRAGMA foreign_keys=ON")
        current_mode = cursor.execute("PRAGMA journal_mode").fetchone()
        if current_mode and str(current_mode[0]).lower() not in ("wal", "memory"):
            cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA synchronous=NORMAL")
    finally:
        cursor.close()


class Base(DeclarativeBase):
    pass


SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def get_db():
    """Yield a database session and always close it after the request."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
