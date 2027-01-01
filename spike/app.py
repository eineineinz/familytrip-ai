"""Minimal Phase 0 Flask WSGI application verifying PythonAnywhere + Gemini + Tavily."""

from __future__ import annotations

from datetime import datetime
import os
import sqlite3
import sys
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request
from pydantic import ValidationError

from spike.providers import (
    DEFAULT_GEMINI_MODEL,
    ProviderCallError,
    ProviderConfigError,
    QuotaExhaustedError,
    has_configured_gemini_key,
    has_configured_tavily_key,
    resolve_gemini_model,
    run_phase0_spike,
)

load_dotenv()

VN_TZ = ZoneInfo("Asia/Ho_Chi_Minh")


def _is_same_origin() -> bool:
    """Verify that every write request carries an Origin header matching this server."""
    origin = request.headers.get("Origin")
    if not origin:
        return False
    parsed_origin = urlparse(origin)
    return parsed_origin.scheme in ("http", "https") and parsed_origin.netloc == request.host


def _has_proxy_env() -> bool:
    return any(
        bool(os.getenv(var))
        for var in ("HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy")
    )


def create_spike_app() -> Flask:
    """Create and configure the minimal Phase 0 Flask WSGI application."""
    app = Flask(__name__, template_folder="templates")
    app.config["JSON_AS_ASCII"] = False

    @app.before_request
    def check_origin_on_writes():
        if request.method in ("POST", "PUT", "PATCH", "DELETE"):
            if not _is_same_origin():
                return (
                    jsonify({"error": "Yêu cầu bị từ chối do nguồn gốc (Origin) không hợp lệ."}),
                    403,
                )
        return None

    @app.get("/")
    def index():
        try:
            configured_model = resolve_gemini_model()
            model_error = None
        except ProviderConfigError as exc:
            configured_model = DEFAULT_GEMINI_MODEL
            model_error = str(exc)

        gemini_ready = has_configured_gemini_key()
        tavily_ready = has_configured_tavily_key()
        now_vn = datetime.now(VN_TZ).strftime("%Y-%m-%d %H:%M:%S %Z")

        return render_template(
            "index.html",
            python_version=sys.version.split()[0],
            sqlite_version=sqlite3.sqlite_version,
            now_vn=now_vn,
            gemini_model=configured_model,
            model_error=model_error,
            gemini_key_configured=gemini_ready,
            tavily_key_configured=tavily_ready,
            ready_to_run=bool(gemini_ready and tavily_ready and not model_error),
            proxy_configured=_has_proxy_env(),
        )

    @app.get("/api/spike/health")
    def health():
        return jsonify(
            {
                "status": "ok",
                "python_version": sys.version.split()[0],
                "sqlite_version": sqlite3.sqlite_version,
                "timezone": "Asia/Ho_Chi_Minh",
                "server_time": datetime.now(VN_TZ).isoformat(),
                "gemini_model": os.getenv("GEMINI_MODEL") or DEFAULT_GEMINI_MODEL,
                "gemini_key_configured": has_configured_gemini_key(),
                "tavily_key_configured": has_configured_tavily_key(),
                "proxy_configured": _has_proxy_env(),
            }
        )

    @app.post("/api/spike/run")
    def spike_run():
        try:
            result = run_phase0_spike()
            return jsonify(result), 200
        except QuotaExhaustedError as exc:
            return jsonify({"error": str(exc)}), 429
        except ProviderConfigError as exc:
            return jsonify({"error": str(exc)}), 400
        except ValidationError:
            return jsonify({"error": "Dữ liệu JSON từ Gemini không khớp lược đồ kiểm tra."}), 502
        except ProviderCallError as exc:
            return jsonify({"error": str(exc)}), 502

    return app


app = create_spike_app()


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=False)
