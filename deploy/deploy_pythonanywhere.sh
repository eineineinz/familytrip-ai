#!/usr/bin/env bash
# Idempotent deployment & update script for FamilyTrip AI on PythonAnywhere Free Tier.
# Usage inside PythonAnywhere Bash console:
#   bash ~/familytrip-ai/deploy/deploy_pythonanywhere.sh

set -euo pipefail

PA_USER="${USER:-einz}"
PA_HOME="/home/${PA_USER}"
PROJECT_DIR="${PA_HOME}/familytrip-ai"
DATA_DIR="${PA_HOME}/familytrip-data"
BACKUP_DIR="${PA_HOME}/familytrip-backups"
ENV_FILE="${PA_HOME}/.familytrip.env"
if [ -f "/var/www/${PA_USER}_eu_pythonanywhere_com_wsgi.py" ]; then
    WSGI_TARGET="/var/www/${PA_USER}_eu_pythonanywhere_com_wsgi.py"
else
    WSGI_TARGET="/var/www/${PA_USER}_pythonanywhere_com_wsgi.py"
fi

echo "==> [1/5] Preparing private data, backup directories, and ~/.familytrip.env..."
mkdir -p "${DATA_DIR}" "${BACKUP_DIR}"
chmod 700 "${DATA_DIR}" "${BACKUP_DIR}"

touch "${ENV_FILE}"
chmod 600 "${ENV_FILE}"

ensure_env_key() {
    local key="$1"
    local default_val="$2"
    if ! grep -qE "^${key}=" "${ENV_FILE}"; then
        echo "${key}=${default_val}" >> "${ENV_FILE}"
    fi
}

GEN_SECRET="$("${PROJECT_DIR}/.venv/bin/python" -c 'import secrets; print(secrets.token_hex(32))' 2>/dev/null || python3 -c 'import secrets; print(secrets.token_hex(32))')"

ensure_env_key "APP_ENV" "production"
ensure_env_key "FLASK_SECRET_KEY" "${GEN_SECRET}"
ensure_env_key "DB_PATH" "${DATA_DIR}/travel.db"
ensure_env_key "BACKUP_DIR" "${BACKUP_DIR}"
ensure_env_key "SQLITE_JOURNAL_MODE" "DELETE"
ensure_env_key "GEMINI_MODEL" "gemini-3.5-flash-lite"
ensure_env_key "GEMINI_THINKING_LEVEL" "low"

# Force SQLITE_JOURNAL_MODE=DELETE on PythonAnywhere network filesystem (WAL is unsafe on NFS)
sed -i 's/^SQLITE_JOURNAL_MODE=.*/SQLITE_JOURNAL_MODE=DELETE/' "${ENV_FILE}"
sed -i 's/^APP_ENV=.*/APP_ENV=production/' "${ENV_FILE}"

echo "==> [2/5] Setting up Python virtual environment and installing requirements..."
if [ ! -d "${PROJECT_DIR}/.venv" ]; then
    python3.12 -m venv "${PROJECT_DIR}/.venv"
fi
"${PROJECT_DIR}/.venv/bin/python" -m pip install --quiet --upgrade pip
"${PROJECT_DIR}/.venv/bin/python" -m pip install --quiet -r "${PROJECT_DIR}/requirements.txt"

echo "==> [3/5] Running forward-only SQLite migrations and verifying PRAGMAs..."
PYTHONPATH="${PROJECT_DIR}" "${PROJECT_DIR}/.venv/bin/python" -c "
from familytrip import create_app
from familytrip.db import inspect_pragmas
app = create_app()
p = inspect_pragmas(app.extensions['db_engine'])
print('DB_OK:', p)
assert p['journal_mode'].lower() == 'delete', f'Expected journal_mode=delete on PythonAnywhere, got {p}'
assert int(p['foreign_keys']) == 1
assert int(p['user_version']) >= 2
"

echo "==> [4/5] Installing production WSGI file to ${WSGI_TARGET}..."
if [ -w "$(dirname "${WSGI_TARGET}")" ] || [ -w "${WSGI_TARGET}" ]; then
    cp "${PROJECT_DIR}/deploy/pythonanywhere_wsgi.py" "${WSGI_TARGET}"
    touch "${WSGI_TARGET}"
    echo "Updated and touched ${WSGI_TARGET}"
else
    echo "NOTE: Copy ${PROJECT_DIR}/deploy/pythonanywhere_wsgi.py into ${WSGI_TARGET} via the PythonAnywhere Web tab."
fi

echo "==> [5/5] Done! Remember on the PythonAnywhere Web tab:"
echo "    1. Virtualenv: ${PROJECT_DIR}/.venv"
echo "    2. Static files: URL '/static/' -> Directory '${PROJECT_DIR}/familytrip/static'"
echo "    3. Enable 'Force HTTPS' and click the green 'Reload' button."
