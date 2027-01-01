"""Authentication, session management, self-registration, and password changes."""

from __future__ import annotations

from functools import wraps
import hashlib
from typing import Any, Callable

from flask import Blueprint, current_app, g, jsonify, request, session
from pydantic import BaseModel, ConfigDict, ValidationError
from sqlalchemy import Engine
from sqlalchemy.exc import IntegrityError
from sqlmodel import func, select

from familytrip.db import get_session
from familytrip.models import User
from familytrip.security import PasswordPolicyError, hash_password, verify_password
from familytrip.seed_admin import normalize_username
from familytrip.text_utils import now_vn_iso

auth_bp = Blueprint("auth", __name__, url_prefix="/api/auth")


class LoginInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: str
    password: str


class RegisterInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: str
    password: str


class ChangePasswordInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    current_password: str
    new_password: str


def _password_fingerprint(password_hash: str) -> str:
    """Short non-reversible fingerprint to invalidate cookies after password change/reset."""
    return hashlib.sha256(password_hash.encode("utf-8")).hexdigest()[:16]


def serialize_user(user: User) -> dict[str, Any]:
    """Serialize a User record without ever exposing password_hash."""
    return {
        "id": user.id,
        "username": user.username,
        "display_name": user.display_name,
        "role": user.role,
        "is_active": user.is_active,
        "created_at": user.created_at,
    }


def _get_engine() -> Engine:
    return current_app.extensions["db_engine"]


def load_authenticated_user() -> User | None:
    """Load and validate the user referenced by the current session cookie."""
    if hasattr(g, "_current_user_loaded"):
        return g._current_user

    g._current_user_loaded = True
    g._current_user = None

    user_id = session.get("user_id")
    pw_fp = session.get("pw_fp")
    if not isinstance(user_id, int) or not isinstance(pw_fp, str):
        return None

    with get_session(_get_engine()) as db:
        user = db.get(User, user_id)
        if user is None or not user.is_active:
            session.clear()
            return None
        if _password_fingerprint(user.password_hash) != pw_fp:
            session.clear()
            return None
        g._current_user = user
        return user


def login_required(view_fn: Callable[..., Any]) -> Callable[..., Any]:
    """Decorator requiring an active authenticated user session."""

    @wraps(view_fn)
    def _wrapped(*args: Any, **kwargs: Any) -> Any:
        user = load_authenticated_user()
        if user is None:
            return jsonify({"error": "Vui lòng đăng nhập để tiếp tục."}), 401
        return view_fn(*args, **kwargs)

    return _wrapped


def admin_required(view_fn: Callable[..., Any]) -> Callable[..., Any]:
    """Decorator requiring an active authenticated administrator session."""

    @wraps(view_fn)
    def _wrapped(*args: Any, **kwargs: Any) -> Any:
        user = load_authenticated_user()
        if user is None:
            return jsonify({"error": "Vui lòng đăng nhập để tiếp tục."}), 401
        if user.role != "admin":
            return jsonify({"error": "Chỉ quản trị viên mới có quyền thực hiện thao tác này."}), 403
        return view_fn(*args, **kwargs)

    return _wrapped


@auth_bp.post("/login")
def login():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "Dữ liệu đăng nhập không hợp lệ."}), 400
    try:
        parsed = LoginInput.model_validate(body)
    except ValidationError:
        return jsonify({"error": "Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu."}), 400

    norm_username = parsed.username.strip().lower()
    if not norm_username or not parsed.password:
        return jsonify({"error": "Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu."}), 400
    if len(norm_username) > 64:
        return jsonify({"error": "Tên đăng nhập không hợp lệ."}), 400

    engine = _get_engine()
    with get_session(engine) as db:
        user = db.exec(select(User).where(User.username == norm_username)).first()

    if user is None or not user.is_active or not verify_password(parsed.password, user.password_hash):
        return jsonify({"error": "Tên đăng nhập hoặc mật khẩu không đúng."}), 401

    session.clear()
    session.permanent = True
    session["user_id"] = user.id
    session["pw_fp"] = _password_fingerprint(user.password_hash)

    return jsonify({"user": serialize_user(user)}), 200


@auth_bp.post("/register")
def register():
    """Self-register a new account using only username and password, then sign in immediately."""
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "Dữ liệu đăng ký không hợp lệ."}), 400
    try:
        parsed = RegisterInput.model_validate(body)
    except ValidationError:
        return jsonify({"error": "Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu."}), 400

    try:
        norm_username = normalize_username(parsed.username)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    try:
        pw_hash = hash_password(parsed.password)
    except PasswordPolicyError as exc:
        return jsonify({"error": str(exc)}), 400

    engine = _get_engine()
    with get_session(engine) as db:
        existing = db.exec(select(User).where(User.username == norm_username)).first()
        if existing is not None:
            return (
                jsonify(
                    {
                        "error": f"Tên đăng nhập '{norm_username}' đã tồn tại. Vui lòng chọn tên khác hoặc đăng nhập."
                    }
                ),
                409,
            )

        active_admins = int(
            db.exec(
                select(func.count())
                .select_from(User)
                .where(User.role == "admin", User.is_active == True)  # noqa: E712
            ).one()
        )
        assigned_role = "admin" if active_admins == 0 else "member"

        new_user = User(
            username=norm_username,
            display_name=norm_username,
            password_hash=pw_hash,
            role=assigned_role,
            is_active=True,
            created_at=now_vn_iso(),
        )
        db.add(new_user)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            return (
                jsonify(
                    {
                        "error": f"Tên đăng nhập '{norm_username}' đã tồn tại. Vui lòng chọn tên khác hoặc đăng nhập."
                    }
                ),
                409,
            )
        db.refresh(new_user)
        serialized = serialize_user(new_user)
        new_user_id = new_user.id

    session.clear()
    session.permanent = True
    session["user_id"] = new_user_id
    session["pw_fp"] = _password_fingerprint(pw_hash)

    return jsonify({"user": serialized}), 201


@auth_bp.post("/logout")
def logout():
    session.clear()
    return jsonify({"ok": True}), 200


@auth_bp.get("/me")
def me():
    user = load_authenticated_user()
    if user is None:
        return jsonify({"authenticated": False, "error": "Chưa đăng nhập."}), 401
    return jsonify({"authenticated": True, "user": serialize_user(user)}), 200


@auth_bp.post("/change-password")
@login_required
def change_password():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "Dữ liệu đổi mật khẩu không hợp lệ."}), 400
    try:
        parsed = ChangePasswordInput.model_validate(body)
    except ValidationError:
        return jsonify({"error": "Vui lòng nhập mật khẩu hiện tại và mật khẩu mới."}), 400

    current_user = load_authenticated_user()
    assert current_user is not None

    if not verify_password(parsed.current_password, current_user.password_hash):
        return jsonify({"error": "Mật khẩu hiện tại không đúng."}), 400

    try:
        new_hash = hash_password(parsed.new_password)
    except PasswordPolicyError as exc:
        return jsonify({"error": str(exc)}), 400

    engine = _get_engine()
    with get_session(engine) as db:
        db_user = db.get(User, current_user.id)
        if db_user is None or not db_user.is_active:
            session.clear()
            return jsonify({"error": "Tài khoản không còn hoạt động."}), 401
        db_user.password_hash = new_hash
        db.add(db_user)
        db.commit()

    # Keep current device signed in while invalidating any other devices
    session.permanent = True
    session["pw_fp"] = _password_fingerprint(new_hash)
    return jsonify({"ok": True, "message": "Đã đổi mật khẩu thành công."}), 200
