"""Administrator endpoints: family account management and safe SQLite backup download."""

from __future__ import annotations

import io
from typing import Literal

from flask import Blueprint, current_app, jsonify, request, send_file
from pydantic import BaseModel, ConfigDict, ValidationError
from sqlalchemy import Engine
from sqlalchemy.exc import IntegrityError
from sqlmodel import func, select

from familytrip.auth import admin_required, clear_login_attempts, load_authenticated_user, serialize_user
from familytrip.backup import BackupError, create_sqlite_backup
from familytrip.config import AppSettings
from familytrip.db import get_session
from familytrip.models import User
from familytrip.security import PasswordPolicyError, hash_password
from familytrip.seed_admin import normalize_username
from familytrip.text_utils import now_vn, now_vn_iso

admin_bp = Blueprint("admin", __name__, url_prefix="/api/admin")


class AdminCreateUserInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: str
    display_name: str | None = None
    password: str
    role: Literal["admin", "member"] = "member"


class AdminUpdateUserInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    display_name: str | None = None
    role: Literal["admin", "member"] | None = None
    is_active: bool | None = None
    password: str | None = None


def _get_engine() -> Engine:
    return current_app.extensions["db_engine"]


def _get_settings() -> AppSettings:
    return current_app.extensions["settings"]


def _count_active_admins(db_session) -> int:
    return int(
        db_session.exec(
            select(func.count())
            .select_from(User)
            .where(User.role == "admin", User.is_active == True)  # noqa: E712
        ).one()
    )


@admin_bp.get("/users")
@admin_required
def list_users():
    with get_session(_get_engine()) as db:
        users = db.exec(select(User).order_by(User.id)).all()
    return jsonify({"users": [serialize_user(u) for u in users]}), 200


@admin_bp.post("/users")
@admin_required
def create_user():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "Dữ liệu tạo tài khoản không hợp lệ."}), 400
    try:
        parsed = AdminCreateUserInput.model_validate(body)
    except ValidationError:
        return jsonify({"error": "Thông tin tài khoản không hợp lệ hoặc thiếu trường bắt buộc."}), 400

    try:
        norm_user = normalize_username(parsed.username)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    clean_display = (parsed.display_name or "").strip() or norm_user
    if len(clean_display) > 120:
        return jsonify({"error": "Tên hiển thị không được vượt quá 120 ký tự."}), 400

    try:
        pw_hash = hash_password(parsed.password)
    except PasswordPolicyError as exc:
        return jsonify({"error": str(exc)}), 400

    new_user = User(
        username=norm_user,
        display_name=clean_display,
        password_hash=pw_hash,
        role=parsed.role,
        is_active=True,
        created_at=now_vn_iso(),
    )

    with get_session(_get_engine()) as db:
        existing = db.exec(select(User).where(User.username == norm_user)).first()
        if existing is not None:
            return jsonify({"error": f"Tên đăng nhập '{norm_user}' đã tồn tại."}), 409
        db.add(new_user)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            return jsonify({"error": f"Tên đăng nhập '{norm_user}' đã tồn tại."}), 409
        db.refresh(new_user)

    return jsonify({"user": serialize_user(new_user)}), 201


@admin_bp.patch("/users/<int:user_id>")
@admin_required
def update_user(user_id: int):
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "Dữ liệu cập nhật tài khoản không hợp lệ."}), 400
    try:
        parsed = AdminUpdateUserInput.model_validate(body)
    except ValidationError:
        return jsonify({"error": "Trường cập nhật tài khoản không hợp lệ."}), 400

    acting_admin = load_authenticated_user()
    assert acting_admin is not None

    engine = _get_engine()
    password_was_reset = False
    target_username = ""

    with get_session(engine) as db:
        target = db.get(User, user_id)
        if target is None:
            return jsonify({"error": "Không tìm thấy tài khoản."}), 404

        if target.id == acting_admin.id:
            if parsed.is_active is False:
                return jsonify({"error": "Bạn không thể tự khóa tài khoản của chính mình."}), 400
            if parsed.role is not None and parsed.role != "admin":
                return jsonify({"error": "Bạn không thể tự hạ quyền quản trị của chính mình."}), 400

        removing_admin_privilege = (
            target.role == "admin"
            and target.is_active
            and (parsed.role == "member" or parsed.is_active is False)
        )
        if removing_admin_privilege and _count_active_admins(db) <= 1:
            return jsonify({"error": "Hệ thống phải luôn còn ít nhất 1 quản trị viên đang hoạt động."}), 400

        if parsed.display_name is not None:
            clean_display = parsed.display_name.strip()
            if not clean_display or len(clean_display) > 120:
                return jsonify({"error": "Tên hiển thị phải từ 1 đến 120 ký tự."}), 400
            target.display_name = clean_display

        if parsed.role is not None:
            target.role = parsed.role

        if parsed.is_active is not None:
            target.is_active = parsed.is_active

        if parsed.password is not None:
            try:
                target.password_hash = hash_password(parsed.password)
            except PasswordPolicyError as exc:
                return jsonify({"error": str(exc)}), 400
            password_was_reset = True
            target_username = target.username

        db.add(target)
        db.commit()
        db.refresh(target)
        serialized = serialize_user(target)

    if password_was_reset and target_username:
        clear_login_attempts(engine, target_username)

    return jsonify({"user": serialized}), 200


@admin_bp.delete("/users/<int:user_id>")
@admin_required
def delete_user(user_id: int):
    acting_admin = load_authenticated_user()
    assert acting_admin is not None

    if user_id == acting_admin.id:
        return jsonify({"error": "Bạn không thể tự xóa tài khoản của chính mình."}), 400

    engine = _get_engine()
    with get_session(engine) as db:
        target = db.get(User, user_id)
        if target is None:
            return jsonify({"error": "Không tìm thấy tài khoản."}), 404
        if target.role == "admin" and target.is_active and _count_active_admins(db) <= 1:
            return jsonify({"error": "Không thể xóa quản trị viên đang hoạt động cuối cùng."}), 400

        username = target.username
        db.delete(target)
        db.commit()

    clear_login_attempts(engine, username)
    return jsonify({"ok": True}), 200


@admin_bp.get("/backup")
@admin_required
def download_backup():
    """Create a fresh snapshot via the SQLite backup API and send it (never send the live DB file)."""
    settings = _get_settings()
    try:
        snapshot_path = create_sqlite_backup(
            source_db_path=settings.db_path,
            backup_dir=settings.backup_dir,
            keep_copies=7,
        )
        snapshot_bytes = snapshot_path.read_bytes()
    except BackupError as exc:
        return jsonify({"error": str(exc)}), 500

    download_name = f"familytrip-backup-{now_vn().strftime('%Y-%m-%d-%H%M%S')}.db"
    return send_file(
        io.BytesIO(snapshot_bytes),
        mimetype="application/vnd.sqlite3",
        as_attachment=True,
        download_name=download_name,
    )
