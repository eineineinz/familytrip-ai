"""Centralized application settings loaded from environment variables."""

from __future__ import annotations

from dataclasses import dataclass
import os
from pathlib import Path
import secrets

from dotenv import load_dotenv

ALLOWED_JOURNAL_MODES = {"WAL", "DELETE"}
DEFAULT_GEMINI_MODEL = "gemini-3.8-flash"


def load_runtime_dotenv() -> None:
    """Load environment variables from FAMILYTRIP_ENV_FILE, project .env, or ~/.familytrip.env."""
    explicit = os.getenv("FAMILYTRIP_ENV_FILE", "").strip()
    if explicit:
        exp_path = Path(explicit).expanduser()
        if exp_path.is_file():
            load_dotenv(exp_path, override=False)

    local_env = Path(__file__).resolve().parents[1] / ".env"
    if local_env.is_file():
        load_dotenv(local_env, override=False)

    home_env = Path.home() / ".familytrip.env"
    if home_env.is_file():
        load_dotenv(home_env, override=False)


@dataclass(frozen=True)
class AppSettings:
    """Immutable runtime configuration for FamilyTrip AI."""

    app_env: str
    secret_key: str
    db_path: Path
    sqlite_journal_mode: str
    backup_dir: Path
    gemini_model: str
    gemini_thinking_level: str

    @property
    def is_production(self) -> bool:
        return self.app_env.lower() == "production"


def load_settings(overrides: dict[str, object] | None = None) -> AppSettings:
    """Load and validate application settings from environment variables and optional overrides."""
    ovr = overrides or {}

    app_env = str(ovr.get("APP_ENV") or os.getenv("APP_ENV") or "development").strip()
    raw_secret = str(ovr.get("FLASK_SECRET_KEY") or os.getenv("FLASK_SECRET_KEY") or "").strip()
    if not raw_secret or raw_secret.startswith("replace-"):
        if app_env.lower() == "production":
            raise RuntimeError("FLASK_SECRET_KEY must be set to a strong secret in production.")
        raw_secret = secrets.token_hex(32)

    raw_db_path = str(ovr.get("DB_PATH") or os.getenv("DB_PATH") or "./data/travel.db").strip()
    db_path = Path(raw_db_path).resolve()

    raw_journal = str(
        ovr.get("SQLITE_JOURNAL_MODE") or os.getenv("SQLITE_JOURNAL_MODE") or "WAL"
    ).strip().upper()
    if raw_journal not in ALLOWED_JOURNAL_MODES:
        raise ValueError(
            f"Invalid SQLITE_JOURNAL_MODE='{raw_journal}'. Must be one of {sorted(ALLOWED_JOURNAL_MODES)}."
        )

    raw_backup_dir = str(ovr.get("BACKUP_DIR") or os.getenv("BACKUP_DIR") or "./backups").strip()
    backup_dir = Path(raw_backup_dir).resolve()

    gemini_model = str(
        ovr.get("GEMINI_MODEL") or os.getenv("GEMINI_MODEL") or DEFAULT_GEMINI_MODEL
    ).strip() or DEFAULT_GEMINI_MODEL

    gemini_thinking_level = str(
        ovr.get("GEMINI_THINKING_LEVEL") or os.getenv("GEMINI_THINKING_LEVEL") or "low"
    ).strip().lower()

    return AppSettings(
        app_env=app_env,
        secret_key=raw_secret,
        db_path=db_path,
        sqlite_journal_mode=raw_journal,
        backup_dir=backup_dir,
        gemini_model=gemini_model,
        gemini_thinking_level=gemini_thinking_level,
    )
