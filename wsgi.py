"""WSGI entry point for FamilyTrip AI (local development and PythonAnywhere)."""

from __future__ import annotations

from familytrip import create_app

app = create_app()
application = app


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=False)
