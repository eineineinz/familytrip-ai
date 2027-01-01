"""Forward-only, non-destructive SQLite schema migrations via PRAGMA user_version."""

from __future__ import annotations

import logging
import sqlite3
from typing import Callable, Sequence

from sqlalchemy import Engine, text

logger = logging.getLogger(__name__)

MigrationStep = tuple[int, str, Callable[[sqlite3.Cursor], None]]


def _migration_001_initial_schema(cursor: sqlite3.Cursor) -> None:
    """Create initial FamilyTrip AI schema (v1). Never drops existing tables or data."""
    cursor.executescript(
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username VARCHAR(64) NOT NULL UNIQUE,
            display_name VARCHAR(120) NOT NULL,
            password_hash VARCHAR(255) NOT NULL,
            role VARCHAR(16) NOT NULL DEFAULT 'member',
            is_active BOOLEAN NOT NULL DEFAULT 1,
            created_at VARCHAR(40) NOT NULL,
            CONSTRAINT ck_users_role CHECK (role IN ('admin', 'member'))
        );
        CREATE INDEX IF NOT EXISTS ix_users_username ON users (username);

        CREATE TABLE IF NOT EXISTS places (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name VARCHAR(200) NOT NULL,
            normalized_name VARCHAR(200) NOT NULL,
            province VARCHAR(80) NOT NULL,
            area VARCHAR(120),
            address TEXT,
            category VARCHAR(24) NOT NULL DEFAULT 'tham_quan',
            notes TEXT,
            cost_per_person INTEGER,
            opening_hours VARCHAR(200),
            duration_minutes INTEGER,
            kid_friendly BOOLEAN,
            elderly_friendly BOOLEAN,
            vegetarian_options VARCHAR(16) NOT NULL DEFAULT 'unknown',
            reference_url TEXT,
            source VARCHAR(24) NOT NULL DEFAULT 'family',
            status VARCHAR(24) NOT NULL DEFAULT 'verified',
            source_url TEXT,
            last_checked_at VARCHAR(40),
            created_at VARCHAR(40) NOT NULL,
            updated_at VARCHAR(40) NOT NULL,
            CONSTRAINT uq_places_normalized_name_province UNIQUE (normalized_name, province),
            CONSTRAINT ck_places_category CHECK (category IN ('an_uong', 'tham_quan', 'luu_tru', 'khac')),
            CONSTRAINT ck_places_vegetarian CHECK (vegetarian_options IN ('yes', 'no', 'unknown')),
            CONSTRAINT ck_places_source CHECK (source IN ('family', 'web_search')),
            CONSTRAINT ck_places_status CHECK (status IN ('verified', 'unverified', 'hidden')),
            CONSTRAINT ck_places_cost_nonneg CHECK (cost_per_person IS NULL OR cost_per_person >= 0),
            CONSTRAINT ck_places_duration_pos CHECK (duration_minutes IS NULL OR duration_minutes > 0)
        );
        CREATE INDEX IF NOT EXISTS ix_places_normalized_name ON places (normalized_name);
        CREATE INDEX IF NOT EXISTS ix_places_province ON places (province);
        CREATE INDEX IF NOT EXISTS ix_places_area ON places (area);

        CREATE TABLE IF NOT EXISTS trips (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title VARCHAR(200) NOT NULL,
            province VARCHAR(80) NOT NULL,
            area VARCHAR(120),
            start_date VARCHAR(16) NOT NULL,
            days INTEGER NOT NULL,
            arrival_time VARCHAR(10) NOT NULL DEFAULT '09:00',
            departure_time VARCHAR(10) NOT NULL DEFAULT '17:00',
            departure_from VARCHAR(120),
            transport VARCHAR(40),
            adults INTEGER NOT NULL DEFAULT 2,
            children INTEGER NOT NULL DEFAULT 0,
            elderly INTEGER NOT NULL DEFAULT 0,
            budget_total INTEGER,
            pace VARCHAR(24) NOT NULL DEFAULT 'moderate',
            lodging TEXT,
            preferences_json TEXT NOT NULL DEFAULT '{}',
            status VARCHAR(24) NOT NULL DEFAULT 'generating',
            stage VARCHAR(24),
            working_json TEXT,
            error_message TEXT,
            created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
            created_at VARCHAR(40) NOT NULL,
            updated_at VARCHAR(40) NOT NULL,
            CONSTRAINT ck_trips_days_range CHECK (days >= 1 AND days <= 10),
            CONSTRAINT ck_trips_adults_min CHECK (adults >= 1),
            CONSTRAINT ck_trips_children_nonneg CHECK (children >= 0),
            CONSTRAINT ck_trips_elderly_nonneg CHECK (elderly >= 0),
            CONSTRAINT ck_trips_budget_nonneg CHECK (budget_total IS NULL OR budget_total >= 0),
            CONSTRAINT ck_trips_pace CHECK (pace IN ('relaxed', 'moderate', 'full')),
            CONSTRAINT ck_trips_status CHECK (status IN ('generating', 'ready', 'failed')),
            CONSTRAINT ck_trips_stage CHECK (stage IS NULL OR stage IN ('search', 'draft', 'review'))
        );
        CREATE INDEX IF NOT EXISTS ix_trips_province ON trips (province);
        CREATE INDEX IF NOT EXISTS ix_trips_created_by ON trips (created_by);

        CREATE TABLE IF NOT EXISTS trip_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
            day_number INTEGER NOT NULL,
            start_time VARCHAR(10) NOT NULL,
            end_time VARCHAR(10) NOT NULL,
            place_id INTEGER REFERENCES places(id) ON DELETE SET NULL,
            place_name VARCHAR(200) NOT NULL,
            address TEXT,
            category VARCHAR(24) NOT NULL DEFAULT 'tham_quan',
            cost_total INTEGER,
            notes TEXT,
            travel_note TEXT,
            source VARCHAR(24) NOT NULL DEFAULT 'manual',
            sort_order INTEGER NOT NULL DEFAULT 0,
            version INTEGER NOT NULL DEFAULT 1,
            updated_at VARCHAR(40) NOT NULL,
            CONSTRAINT ck_trip_items_day_min CHECK (day_number >= 1),
            CONSTRAINT ck_trip_items_category CHECK (category IN ('an_uong', 'tham_quan', 'luu_tru', 'khac')),
            CONSTRAINT ck_trip_items_cost_nonneg CHECK (cost_total IS NULL OR cost_total >= 0),
            CONSTRAINT ck_trip_items_source CHECK (source IN ('family', 'web_search', 'manual')),
            CONSTRAINT ck_trip_items_version_min CHECK (version >= 1)
        );
        CREATE INDEX IF NOT EXISTS ix_trip_items_trip_id ON trip_items (trip_id);

        CREATE TABLE IF NOT EXISTS login_attempts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            normalized_username VARCHAR(64) NOT NULL,
            attempted_at VARCHAR(40) NOT NULL
        );
        CREATE INDEX IF NOT EXISTS ix_login_attempts_normalized_username ON login_attempts (normalized_username);
        CREATE INDEX IF NOT EXISTS ix_login_attempts_attempted_at ON login_attempts (attempted_at);

        CREATE TABLE IF NOT EXISTS app_meta (
            key VARCHAR(64) PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at VARCHAR(40) NOT NULL
        );
        """
    )


def _migration_002_trip_sections_and_checklist(cursor: sqlite3.Cursor) -> None:
    """Add item_section ('timeline'|'food_list'|'backup') and is_checked checkbox to trip_items."""
    existing_cols = {
        str(row[1]) for row in cursor.execute("PRAGMA table_info(trip_items);").fetchall()
    }
    if "item_section" not in existing_cols:
        cursor.execute(
            "ALTER TABLE trip_items ADD COLUMN item_section VARCHAR(24) NOT NULL DEFAULT 'timeline';"
        )
    if "is_checked" not in existing_cols:
        cursor.execute(
            "ALTER TABLE trip_items ADD COLUMN is_checked BOOLEAN NOT NULL DEFAULT 0;"
        )
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS ix_trip_items_section ON trip_items (trip_id, item_section);"
    )


MIGRATIONS: tuple[MigrationStep, ...] = (
    (1, "Initial FamilyTrip AI schema", _migration_001_initial_schema),
    (2, "Add item_section and is_checked to trip_items", _migration_002_trip_sections_and_checklist),
)

LATEST_SCHEMA_VERSION = MIGRATIONS[-1][0]


def get_user_version(engine: Engine) -> int:
    """Return current SQLite PRAGMA user_version."""
    with engine.connect() as conn:
        return int(conn.execute(text("PRAGMA user_version;")).scalar_one())


def apply_migrations(
    engine: Engine,
    steps: Sequence[MigrationStep] = MIGRATIONS,
) -> int:
    """Apply all pending migrations strictly above PRAGMA user_version without deleting data."""
    raw_conn = engine.raw_connection()
    try:
        driver_conn: sqlite3.Connection = raw_conn.driver_connection  # type: ignore[assignment]
        cursor = driver_conn.cursor()
        try:
            current_version = int(cursor.execute("PRAGMA user_version;").fetchone()[0])
            for target_version, description, step_fn in sorted(steps, key=lambda item: item[0]):
                if target_version <= current_version:
                    continue
                logger.info("Applying DB migration v%d: %s", target_version, description)
                # Note: cursor.executescript commits any open implicit transaction first,
                # so each step runs and immediately updates PRAGMA user_version atomically.
                step_fn(cursor)
                cursor.execute(f"PRAGMA user_version = {int(target_version)};")
                driver_conn.commit()
                current_version = target_version
            return current_version
        except Exception:
            driver_conn.rollback()
            raise
        finally:
            cursor.close()
    finally:
        raw_conn.close()
