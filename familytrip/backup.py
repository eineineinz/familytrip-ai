"""Safe SQLite online backup, 7-copy retention, daily first-request trigger, and restore."""

from __future__ import annotations

import logging
from pathlib import Path
import sqlite3

from sqlalchemy import Engine

from familytrip.text_utils import now_vn, now_vn_iso, today_vn_str

logger = logging.getLogger(__name__)

DAILY_BACKUP_META_KEY = "last_daily_backup_date"
BACKUP_FILE_PREFIX = "familytrip-backup-"
DEFAULT_KEEP_COPIES = 7
REQUIRED_TABLES = {"users", "places", "trips", "trip_items"}


class BackupError(RuntimeError):
    """Raised when creating or restoring a SQLite backup fails."""


def list_backup_files(backup_dir: Path) -> list[Path]:
    """Return existing backup .db files sorted newest-first."""
    if not backup_dir.exists():
        return []
    files = [
        p
        for p in backup_dir.iterdir()
        if p.is_file() and p.name.startswith(BACKUP_FILE_PREFIX) and p.suffix == ".db"
    ]
    files.sort(key=lambda p: (p.stat().st_mtime_ns, p.name), reverse=True)
    return files


def prune_old_backups(
    backup_dir: Path,
    keep_copies: int = DEFAULT_KEEP_COPIES,
    *,
    protect_path: Path | None = None,
) -> list[Path]:
    """Keep only the newest `keep_copies` backup files in `backup_dir`, never deleting `protect_path`."""
    if keep_copies < 1:
        raise ValueError("keep_copies must be at least 1.")
    files = list_backup_files(backup_dir)
    protected = protect_path.resolve() if protect_path is not None else None
    if protected is not None:
        ordered = [p for p in files if p.resolve() == protected] + [
            p for p in files if p.resolve() != protected
        ]
    else:
        ordered = files

    removed: list[Path] = []
    for old_file in ordered[keep_copies:]:
        try:
            old_file.unlink(missing_ok=True)
            removed.append(old_file)
        except OSError as exc:
            logger.warning("Could not remove old backup %s: %s", old_file, exc)
    return removed


def create_sqlite_backup(
    source_db_path: Path,
    backup_dir: Path,
    *,
    tag: str | None = None,
    keep_copies: int = DEFAULT_KEEP_COPIES,
) -> Path:
    """Create a consistent snapshot of `source_db_path` using the SQLite backup API."""
    src_resolved = Path(source_db_path).resolve()
    if not src_resolved.exists():
        raise BackupError(f"Tệp cơ sở dữ liệu nguồn chưa tồn tại: {src_resolved}")

    dst_dir = Path(backup_dir).resolve()
    dst_dir.mkdir(parents=True, exist_ok=True)

    timestamp = tag or f"{now_vn().strftime('%Y%m%d-%H%M%S-%f')}-manual"
    final_path = dst_dir / f"{BACKUP_FILE_PREFIX}{timestamp}.db"
    temp_path = dst_dir / f".{BACKUP_FILE_PREFIX}{timestamp}.tmp"

    src_conn = sqlite3.connect(str(src_resolved), timeout=10.0)
    dst_conn = sqlite3.connect(str(temp_path), timeout=10.0)
    try:
        src_conn.backup(dst_conn)
        check_row = dst_conn.execute("PRAGMA quick_check;").fetchone()
        if not check_row or str(check_row[0]).lower() != "ok":
            raise BackupError(f"Kiểm tra toàn vẹn bản sao lưu thất bại: {check_row}")
    except Exception as exc:
        dst_conn.close()
        src_conn.close()
        temp_path.unlink(missing_ok=True)
        if isinstance(exc, BackupError):
            raise
        raise BackupError(f"Không thể tạo bản sao lưu SQLite: {exc}") from exc
    else:
        dst_conn.close()
        src_conn.close()

    temp_path.replace(final_path)
    prune_old_backups(dst_dir, keep_copies=keep_copies, protect_path=final_path)
    logger.info("Created SQLite backup snapshot at %s", final_path.name)
    return final_path


def maybe_run_daily_backup(
    engine: Engine,
    source_db_path: Path,
    backup_dir: Path,
    *,
    today_str: str | None = None,
    keep_copies: int = DEFAULT_KEEP_COPIES,
) -> Path | None:
    """Create one automatic backup on the first request of each Vietnam calendar day."""
    current_day = today_str or today_vn_str()

    raw_conn = engine.raw_connection()
    should_backup = False
    try:
        driver_conn: sqlite3.Connection = raw_conn.driver_connection  # type: ignore[assignment]
        cursor = driver_conn.cursor()
        try:
            cursor.execute("BEGIN IMMEDIATE;")
            row = cursor.execute(
                "SELECT value FROM app_meta WHERE key = ?;",
                (DAILY_BACKUP_META_KEY,),
            ).fetchone()
            if row is None or row[0] != current_day:
                cursor.execute(
                    """
                    INSERT INTO app_meta (key, value, updated_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(key) DO UPDATE SET
                        value = excluded.value,
                        updated_at = excluded.updated_at;
                    """,
                    (DAILY_BACKUP_META_KEY, current_day, now_vn_iso()),
                )
                driver_conn.commit()
                should_backup = True
            else:
                driver_conn.rollback()
        except Exception:
            driver_conn.rollback()
            raise
        finally:
            cursor.close()
    finally:
        raw_conn.close()

    if not should_backup:
        return None

    compact_day = current_day.replace("-", "")
    tag = f"{compact_day}-{now_vn().strftime('%H%M%S-%f')}-daily"
    return create_sqlite_backup(
        source_db_path=source_db_path,
        backup_dir=backup_dir,
        tag=tag,
        keep_copies=keep_copies,
    )


def validate_backup_file(backup_path: Path) -> None:
    """Verify that a backup file is a healthy FamilyTrip AI SQLite database."""
    resolved = Path(backup_path).resolve()
    if not resolved.exists() or not resolved.is_file():
        raise BackupError(f"Không tìm thấy tệp sao lưu: {resolved}")

    header = resolved.read_bytes()[:16]
    if header != b"SQLite format 3\x00":
        raise BackupError("Tệp sao lưu không phải định dạng cơ sở dữ liệu SQLite hợp lệ.")

    conn = sqlite3.connect(f"file:{resolved.as_posix()}?mode=ro", uri=True, timeout=10.0)
    try:
        integrity = conn.execute("PRAGMA integrity_check;").fetchone()
        if not integrity or str(integrity[0]).lower() != "ok":
            raise BackupError(f"Tệp sao lưu bị lỗi toàn vẹn dữ liệu: {integrity}")
        tables = {
            str(row[0])
            for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table';").fetchall()
        }
        missing = REQUIRED_TABLES - tables
        if missing:
            raise BackupError(f"Tệp sao lưu thiếu các bảng bắt buộc: {sorted(missing)}")
    finally:
        conn.close()


def restore_sqlite_backup(backup_path: Path, target_db_path: Path) -> None:
    """Safely restore `backup_path` into `target_db_path` using the SQLite backup API."""
    validate_backup_file(backup_path)
    src_resolved = Path(backup_path).resolve()
    dst_resolved = Path(target_db_path).resolve()
    dst_resolved.parent.mkdir(parents=True, exist_ok=True)

    src_conn = sqlite3.connect(f"file:{src_resolved.as_posix()}?mode=ro", uri=True, timeout=10.0)
    dst_conn = sqlite3.connect(str(dst_resolved), timeout=10.0)
    try:
        src_conn.backup(dst_conn)
        dst_conn.commit()
    finally:
        dst_conn.close()
        src_conn.close()
    logger.info("Restored SQLite database from backup %s into %s", src_resolved.name, dst_resolved)
