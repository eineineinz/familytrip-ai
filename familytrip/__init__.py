"""FamilyTrip AI Flask WSGI application factory."""

from __future__ import annotations

from datetime import timedelta
import logging
import sqlite3
import sys
from typing import Any
from urllib.parse import urlparse

from flask import Flask, jsonify, render_template, request
from sqlmodel import func, select

from familytrip.admin import admin_bp
from familytrip.auth import auth_bp
from familytrip.backup import maybe_run_daily_backup
from familytrip.config import AppSettings, load_runtime_dotenv, load_settings
from familytrip.db import build_engine, get_session, inspect_pragmas
from familytrip.migrations import apply_migrations
from familytrip.models import Place, Trip, User
from familytrip.places import places_bp
from familytrip.provinces import get_provinces
from familytrip.text_utils import VN_TZ, now_vn_iso
from familytrip.trips import trips_bp

logger = logging.getLogger(__name__)


def _is_same_origin() -> bool:
    """Verify Origin header matches request host on every state-changing HTTP method."""
    origin = request.headers.get("Origin")
    if not origin:
        return False
    parsed = urlparse(origin)
    return parsed.scheme in ("http", "https") and parsed.netloc == request.host


def create_app(test_overrides: dict[str, Any] | None = None) -> Flask:
    """Create and initialize the FamilyTrip AI Flask application."""
    load_runtime_dotenv()
    settings: AppSettings = load_settings(test_overrides)

    app = Flask(__name__, template_folder="templates", static_folder="static")
    app.config["JSON_AS_ASCII"] = False
    app.config["SECRET_KEY"] = settings.secret_key
    app.config["SESSION_COOKIE_NAME"] = "familytrip_session"
    app.config["SESSION_COOKIE_HTTPONLY"] = True
    app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
    app.config["SESSION_COOKIE_SECURE"] = settings.is_production
    app.config["PERMANENT_SESSION_LIFETIME"] = timedelta(days=30)
    if not settings.is_production:
        app.config["SEND_FILE_MAX_AGE_DEFAULT"] = 0

    engine = build_engine(settings.db_path, settings.sqlite_journal_mode)
    schema_version = apply_migrations(engine)

    app.extensions["settings"] = settings
    app.extensions["db_engine"] = engine
    app.extensions["schema_version"] = schema_version

    app.register_blueprint(auth_bp)
    app.register_blueprint(admin_bp)
    app.register_blueprint(places_bp)
    app.register_blueprint(trips_bp)

    @app.before_request
    def enforce_origin_and_daily_backup():
        if request.method in ("POST", "PUT", "PATCH", "DELETE"):
            if not _is_same_origin():
                return (
                    jsonify({"error": "Yêu cầu bị từ chối do nguồn gốc (Origin) không hợp lệ."}),
                    403,
                )

        clock_fn = app.extensions.get("clock")
        today_str = clock_fn().astimezone(VN_TZ).strftime("%Y-%m-%d") if callable(clock_fn) else None
        try:
            maybe_run_daily_backup(
                engine=engine,
                source_db_path=settings.db_path,
                backup_dir=settings.backup_dir,
                today_str=today_str,
                keep_copies=7,
            )
        except Exception as exc:
            logger.warning("Automatic daily backup skipped due to error: %s", exc)

        return None

    @app.get("/api/health")
    def api_health():
        pragmas = inspect_pragmas(engine)
        with get_session(engine) as session:
            users_count = int(session.exec(select(func.count()).select_from(User)).one())
            places_count = int(session.exec(select(func.count()).select_from(Place)).one())
            trips_count = int(session.exec(select(func.count()).select_from(Trip)).one())

        return jsonify(
            {
                "status": "ok",
                "python_version": sys.version.split()[0],
                "sqlite_version": sqlite3.sqlite_version,
                "timezone": "Asia/Ho_Chi_Minh",
                "server_time": now_vn_iso(),
                "journal_mode": pragmas["journal_mode"],
                "foreign_keys": pragmas["foreign_keys"],
                "busy_timeout": pragmas["busy_timeout"],
                "schema_version": pragmas["user_version"],
                "provinces_count": len(get_provinces()),
                "counts": {
                    "users": users_count,
                    "places": places_count,
                    "trips": trips_count,
                },
            }
        )

    @app.get("/")
    def home():
        return render_template("app.html")

    return app
