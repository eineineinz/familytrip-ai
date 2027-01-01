"""Production WSGI configuration for FamilyTrip AI on PythonAnywhere Free Tier.

Copy or install this file to:
    /var/www/<username>_pythonanywhere_com_wsgi.py

Secrets are loaded from ~/.familytrip.env (outside the project directory).
"""

from pathlib import Path
import sys

from dotenv import load_dotenv

PA_HOME = Path.home()
PROJECT_DIR = PA_HOME / "familytrip-ai"
ENV_FILE = PA_HOME / ".familytrip.env"

if str(PROJECT_DIR) not in sys.path:
    sys.path.insert(0, str(PROJECT_DIR))

if ENV_FILE.is_file():
    load_dotenv(ENV_FILE, override=True)

from wsgi import application  # noqa: E402, F401
