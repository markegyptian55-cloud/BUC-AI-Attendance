"""Application settings loaded from environment and repository .env files."""

import logging
import secrets
from functools import lru_cache
from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_logger = logging.getLogger(__name__)
_PROJECT_ROOT = Path(__file__).resolve().parents[2]
_INSECURE_SECRETS = {
    "",
    "secret",
    "changeme",
    "change-this-in-production-to-a-secure-random-64-char-string",
}


class Settings(BaseSettings):
    APP_ENV: str = "development"
    SECRET_KEY: str = ""
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 480
    DATABASE_URL: str = "sqlite:///../data/attendance.db"
    API_URL: str = "http://127.0.0.1:8000"
    CORS_ORIGINS: str = "http://localhost:8501,http://127.0.0.1:8501"
    MATCH_THRESHOLD: float = 0.60
    SIDE_MATCH_THRESHOLD: float = 0.55
    DET_SIZE: int = 320
    MAX_UPLOAD_MB: int = 5
    MAX_IMAGE_PIXELS: int = 20_000_000
    LOGIN_RATE_LIMIT_MAX_ATTEMPTS: int = 30
    LOGIN_RATE_LIMIT_WINDOW_SEC: int = 60

    model_config = SettingsConfigDict(
        env_file=[".env", "../.env", str(_PROJECT_ROOT / ".env")],
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    @field_validator("SECRET_KEY", mode="after")
    @classmethod
    def _ensure_safe_secret_key(cls, value: str, info) -> str:
        app_env = str(info.data.get("APP_ENV", "development")).strip().lower()
        cleaned = value.strip()
        if cleaned in _INSECURE_SECRETS or len(cleaned) < 32:
            if app_env == "production":
                raise ValueError(
                    "SECRET_KEY must be configured with at least 32 random characters in production."
                )
            _logger.warning(
                "SECRET_KEY missing or insecure; using an ephemeral cryptographic runtime secret."
            )
            return secrets.token_urlsafe(48)
        return cleaned

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
