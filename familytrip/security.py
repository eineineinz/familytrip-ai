"""Password policy and bcrypt hashing helpers (no passlib)."""

from __future__ import annotations

import bcrypt

MIN_PASSWORD_CHARS = 8
MAX_PASSWORD_UTF8_BYTES = 72


class PasswordPolicyError(ValueError):
    """Raised when a password violates character length or UTF-8 byte bounds."""


def validate_password_policy(password: str) -> bytes:
    """Validate password >= 8 characters and <= 72 UTF-8 bytes, returning UTF-8 bytes."""
    if not isinstance(password, str) or len(password) < MIN_PASSWORD_CHARS:
        raise PasswordPolicyError(f"Mật khẩu phải có ít nhất {MIN_PASSWORD_CHARS} ký tự.")
    encoded = password.encode("utf-8")
    if len(encoded) > MAX_PASSWORD_UTF8_BYTES:
        raise PasswordPolicyError(f"Mật khẩu không được vượt quá {MAX_PASSWORD_UTF8_BYTES} byte (UTF-8).")
    return encoded


def hash_password(password: str) -> str:
    """Hash a plain-text password using bcrypt after validating password policy."""
    pw_bytes = validate_password_policy(password)
    hashed = bcrypt.hashpw(pw_bytes, bcrypt.gensalt())
    return hashed.decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    """Verify a plain-text password against a bcrypt hash without raising on oversized inputs."""
    if not isinstance(password, str) or not password or not password_hash:
        return False
    pw_bytes = password.encode("utf-8")
    if len(pw_bytes) > MAX_PASSWORD_UTF8_BYTES:
        return False
    try:
        return bcrypt.checkpw(pw_bytes, password_hash.encode("utf-8"))
    except ValueError:
        return False
