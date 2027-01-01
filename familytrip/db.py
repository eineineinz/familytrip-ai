"""SQLite engine factory and per-connection PRAGMA enforcement."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from sqlalchemy import Engine, event, text
from sqlmodel import Session, create_engine

from familytrip.config import ALLOWED_JOURNAL_MODES


def build_engine(db_path: Path | str, journal_mode: str = "WAL") -> Engine:
    """Create a SQLite engine that enforces journal_mode, foreign_keys, and busy_timeout on every connect."""
    resolved_mode = journal_mode.strip().upper()
    if resolved_mode not in ALLOWED_JOURNAL_MODES:
        raise ValueError(
            f"Invalid SQLITE_JOURNAL_MODE='{journal_mode}'. Expected one of {sorted(ALLOWED_JOURNAL_MODES)}."
        )

    resolved_path = Path(db_path).resolve()
    resolved_path.parent.mkdir(parents=True, exist_ok=True)

    engine = create_engine(
        f"sqlite:///{resolved_path.as_posix()}",
        connect_args={"check_same_thread": False, "timeout": 5.0},
    )

    @event.listens_for(engine, "connect")
    def _configure_sqlite_connection(dbapi_connection: Any, _connection_record: Any) -> None:
        cursor = dbapi_connection.cursor()
        try:
            cursor.execute(f"PRAGMA journal_mode={resolved_mode};")
            cursor.execute("PRAGMA foreign_keys=ON;")
            cursor.execute("PRAGMA busy_timeout=5000;")
        finally:
            cursor.close()

    return engine


def get_session(engine: Engine) -> Session:
    """Open a new SQLModel session bound to the given engine."""
    return Session(engine, expire_on_commit=False)


def inspect_pragmas(engine: Engine) -> dict[str, Any]:
    """Query active SQLite PRAGMA settings on a fresh connection."""
    with engine.connect() as conn:
        journal_mode = str(conn.execute(text("PRAGMA journal_mode;")).scalar_one()).upper()
        foreign_keys = int(conn.execute(text("PRAGMA foreign_keys;")).scalar_one())
        busy_timeout = int(conn.execute(text("PRAGMA busy_timeout;")).scalar_one())
        user_version = int(conn.execute(text("PRAGMA user_version;")).scalar_one())
    return {
        "journal_mode": journal_mode,
        "foreign_keys": foreign_keys,
        "busy_timeout": busy_timeout,
        "user_version": user_version,
    }
