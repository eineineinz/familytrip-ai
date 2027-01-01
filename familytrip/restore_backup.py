"""CLI utility to safely restore FamilyTrip AI database from a SQLite backup file."""

from __future__ import annotations

import argparse
from pathlib import Path
import sys

from familytrip.backup import BackupError, create_sqlite_backup, restore_sqlite_backup
from familytrip.config import load_runtime_dotenv, load_settings


def main(argv: list[str] | None = None) -> int:
    """Restore target DB_PATH from a verified SQLite backup file."""
    load_runtime_dotenv()
    parser = argparse.ArgumentParser(description="Restore FamilyTrip AI SQLite database from a backup file.")
    parser.add_argument("backup_file", help="Path to the .db backup file to restore from.")
    args = parser.parse_args(argv)

    settings = load_settings()
    backup_path = Path(args.backup_file).resolve()

    try:
        # Safety net: if live DB exists, take one pre-restore snapshot first
        if settings.db_path.exists():
            create_sqlite_backup(
                source_db_path=settings.db_path,
                backup_dir=settings.backup_dir,
                tag="pre-restore",
                keep_copies=7,
            )
        restore_sqlite_backup(backup_path=backup_path, target_db_path=settings.db_path)
    except BackupError as exc:
        print(f"LỖI KHÔI PHỤC: {exc}", file=sys.stderr)
        return 1

    print(f"Đã khôi phục thành công cơ sở dữ liệu từ {backup_path} về {settings.db_path}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
