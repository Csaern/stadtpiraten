"""GET /api/health: ohne Anmeldung, für das Update-Skript auf dem Pi."""
import re
from pathlib import Path

from fastapi.testclient import TestClient

from app import db as database
from app import main


def test_health_nennt_version_und_datenbankstand_ohne_anmeldung():
    answer = TestClient(main.app).get("/api/health")

    shown = re.search(r"VERSION = '([^']+)'", Path("static/js/app.js").read_text(encoding="utf-8")).group(1)
    assert answer.status_code == 200
    assert answer.json() == {"status": "ok", "version": shown,
                             "database": {"ok": True, "schema_version": database.migration_files()[-1][0]}}


def test_health_meldet_503_wenn_die_datenbank_nicht_antwortet():
    database.DB_PATH.write_bytes(b"das ist keine Datenbank")

    answer = TestClient(main.app).get("/api/health")

    assert answer.status_code == 503
    assert answer.json()["database"] == {"ok": False}
    assert answer.json()["version"]
