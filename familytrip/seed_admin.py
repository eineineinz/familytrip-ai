"""Idempotent CLI and helper to seed the initial administrator account."""

from __future__ import annotations

import argparse
import getpass
import os
import re
import sys

from sqlalchemy import Engine, delete, update
from sqlmodel import select

from familytrip.config import load_runtime_dotenv, load_settings
from familytrip.db import build_engine, get_session
from familytrip.migrations import apply_migrations
from familytrip.models import Trip, User
from familytrip.security import PasswordPolicyError, hash_password
from familytrip.text_utils import now_vn_iso

USERNAME_PATTERN = re.compile(r"^[a-z0-9_.-]{3,32}$")


def normalize_username(raw_username: str) -> str:
    """Normalize and validate an account username."""
    cleaned = (raw_username or "").strip().lower()
    if not USERNAME_PATTERN.match(cleaned):
        raise ValueError(
            "Tên đăng nhập phải từ 3-32 ký tự, chỉ gồm chữ thường a-z, số 0-9 và dấu '_', '.', '-'."
        )
    return cleaned


def ensure_admin_user(
    engine: Engine,
    *,
    username: str,
    display_name: str,
    password: str,
    reset_password: bool = False,
) -> tuple[User, bool]:
    """Create the initial admin account if absent; never deletes existing data.

    Returns (user, created_new).
    """
    norm_user = normalize_username(username)
    clean_display = (display_name or "").strip() or "Quản trị viên"
    if not password or password.startswith("replace-with-"):
        raise PasswordPolicyError(
            "ADMIN_INITIAL_PASSWORD đang trống hoặc vẫn là giá trị mẫu. Vui lòng đặt mật khẩu thật (>= 8 ký tự)."
        )

    pw_hash = hash_password(password)

    with get_session(engine) as session:
        existing = session.exec(select(User).where(User.username == norm_user)).first()
        if existing is not None:
            changed = False
            if existing.role != "admin":
                existing.role = "admin"
                changed = True
            if not existing.is_active:
                existing.is_active = True
                changed = True
            if reset_password:
                existing.password_hash = pw_hash
                existing.display_name = clean_display
                changed = True
            if changed:
                session.add(existing)
                session.commit()
                session.refresh(existing)
            return existing, False

        admin = User(
            username=norm_user,
            display_name=clean_display,
            password_hash=pw_hash,
            role="admin",
            is_active=True,
            created_at=now_vn_iso(),
        )
        session.add(admin)
        session.commit()
        session.refresh(admin)
        return admin, True


def prune_other_users(engine: Engine, *, keep_user_id: int) -> int:
    """Delete all user accounts except keep_user_id while preserving trips and places."""
    with get_session(engine) as session:
        other_ids = [
            uid
            for uid in session.exec(select(User.id).where(User.id != keep_user_id)).all()
            if uid is not None
        ]
        if not other_ids:
            return 0
        session.exec(update(Trip).where(Trip.created_by.in_(other_ids)).values(created_by=None))
        session.exec(delete(User).where(User.id.in_(other_ids)))
        session.commit()
        return len(other_ids)


def main(argv: list[str] | None = None) -> int:
    """CLI entry point: python -m familytrip.seed_admin."""
    load_runtime_dotenv()
    parser = argparse.ArgumentParser(description="Seed or reset the FamilyTrip AI admin account.")
    parser.add_argument("--username", default=os.getenv("ADMIN_USERNAME", "admin"))
    parser.add_argument("--display-name", default=os.getenv("ADMIN_DISPLAY_NAME", "admin"))
    parser.add_argument("--password", default=None, help="Optional password (prefer ADMIN_INITIAL_PASSWORD in .env).")
    parser.add_argument("--reset-password", action="store_true", help="Reset password if admin already exists.")
    parser.add_argument(
        "--prune-others",
        action="store_true",
        help="Delete all other user accounts while keeping trips and places intact.",
    )
    args = parser.parse_args(argv)

    settings = load_settings()
    engine = build_engine(settings.db_path, settings.sqlite_journal_mode)
    apply_migrations(engine)

    password = args.password or os.getenv("ADMIN_INITIAL_PASSWORD") or ""
    if (not password or password.startswith("replace-with-")) and sys.stdin.isatty():
        password = getpass.getpass("Nhập mật khẩu cho tài khoản quản trị (>= 8 ký tự): ")

    pruned_count = 0
    try:
        user, created = ensure_admin_user(
            engine,
            username=args.username,
            display_name=args.display_name,
            password=password,
            reset_password=args.reset_password,
        )
        if args.prune_others and user.id is not None:
            pruned_count = prune_other_users(engine, keep_user_id=user.id)
    except (ValueError, PasswordPolicyError) as exc:
        print(f"LỖI: {exc}", file=sys.stderr)
        return 1
    finally:
        engine.dispose()

    if created:
        print(f"Đã tạo tài khoản quản trị '{user.username}' (id={user.id}) tại {settings.db_path}.")
    elif args.reset_password:
        print(f"Đã đặt lại mật khẩu cho tài khoản quản trị '{user.username}' (id={user.id}).")
    else:
        print(f"Tài khoản quản trị '{user.username}' (id={user.id}) đã tồn tại - giữ nguyên dữ liệu.")
    if args.prune_others:
        print(f"Đã xóa {pruned_count} tài khoản khác (giữ nguyên toàn bộ chuyến đi và kho địa điểm).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
