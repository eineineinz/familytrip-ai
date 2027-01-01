"""Example PythonAnywhere WSGI configuration for Phase 0 risk spike.

Copy the contents below into /var/www/<username>_pythonanywhere_com_wsgi.py
after replacing <username> with your actual PythonAnywhere username.
Keep .familytrip.env outside the public project directory!
"""

import sys
from pathlib import Path
from dotenv import load_dotenv

# Replace <username> with your PythonAnywhere account username
PA_HOME = Path("/home/<username>")
PROJECT_DIR = PA_HOME / "familytrip-ai"
ENV_FILE = PA_HOME / ".familytrip.env"

if str(PROJECT_DIR) not in sys.path:
    sys.path.insert(0, str(PROJECT_DIR))

load_dotenv(ENV_FILE)

from spike.app import app as application  # noqa: E402, F401
