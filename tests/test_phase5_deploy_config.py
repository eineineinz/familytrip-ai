"""Phase 5 deployment readiness tests: production config, DELETE journal mode, secure cookies, LF shell script, and secret hygiene."""

from __future__ import annotations

from pathlib import Path
import pytest

from familytrip import create_app

PROJECT_ROOT = Path(__file__).resolve().parents[1]


def test_production_mode_requires_secret_enforces_secure_cookie_and_delete_journal(tmp_path: Path):
    """Verify production settings enforce strong FLASK_SECRET_KEY, Secure cookies, and DELETE journal mode."""
    db_file = tmp_path / "prod.db"
    backup_dir = tmp_path / "prod_backups"

    with pytest.raises(RuntimeError):
        create_app(
            {
                "APP_ENV": "production",
                "FLASK_SECRET_KEY": "replace-with-a-random-32-byte-hex-secret",
                "DB_PATH": str(db_file),
                "BACKUP_DIR": str(backup_dir),
                "SQLITE_JOURNAL_MODE": "DELETE",
            }
        )

    app = create_app(
        {
            "APP_ENV": "production",
            "FLASK_SECRET_KEY": "a" * 64,
            "DB_PATH": str(db_file),
            "BACKUP_DIR": str(backup_dir),
            "SQLITE_JOURNAL_MODE": "DELETE",
        }
    )
    try:
        assert app.config["SESSION_COOKIE_SECURE"] is True
        assert app.config["SESSION_COOKIE_HTTPONLY"] is True
        assert app.config["SESSION_COOKIE_SAMESITE"] == "Lax"

        client = app.test_client()
        health = client.get("/api/health")
        assert health.status_code == 200
        data = health.get_json()
        assert data["journal_mode"].lower() == "delete"
        assert data["foreign_keys"] == 1
        assert data["schema_version"] >= 2
    finally:
        app.extensions["db_engine"].dispose()


def test_deployment_artifacts_lf_line_endings_and_vietnamese_readme():
    """Verify WSGI entrypoints, LF Unix shell script, .gitignore hygiene, and Vietnamese README sections."""
    wsgi_root = PROJECT_ROOT / "wsgi.py"
    pa_wsgi = PROJECT_ROOT / "deploy" / "pythonanywhere_wsgi.py"
    pa_sh = PROJECT_ROOT / "deploy" / "deploy_pythonanywhere.sh"
    readme = PROJECT_ROOT / "README.md"
    gitignore = PROJECT_ROOT / ".gitignore"

    assert wsgi_root.is_file()
    assert pa_wsgi.is_file()
    assert pa_sh.is_file()
    assert readme.is_file()
    assert gitignore.is_file()

    # Ensure shell script has pure LF (\n) without CRLF (\r\n) so Linux bash never fails
    sh_bytes = pa_sh.read_bytes()
    assert b"\r\n" not in sh_bytes, "deploy_pythonanywhere.sh must use LF line endings for Linux"
    assert b"SQLITE_JOURNAL_MODE=DELETE" in sh_bytes

    gi_text = gitignore.read_text(encoding="utf-8")
    for pattern in (".env", "*.db", "/data/", "/backups/", ".venv/", ".tools/"):
        assert pattern in gi_text

    provinces_json = PROJECT_ROOT / "familytrip" / "data" / "provinces_vn.json"
    assert provinces_json.is_file()

    readme_text = readme.read_text(encoding="utf-8")
    for section_keyword in (
        "Triển khai",
        "Cập nhật",
        "Khôi phục",
        "GEMINI_MODEL",
        "SQLITE_JOURNAL_MODE=DELETE",
        "/static/",
        "HTTPS",
    ):
        assert section_keyword in readme_text
