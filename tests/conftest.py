"""Gemeinsame Vorbereitung für alle Tests.

Die App liest ihr Datenverzeichnis beim Import aus LAGER_DATA. Deshalb wird die Variable hier gesetzt,
bevor irgendetwas aus `app` importiert wird: Die Tests arbeiten in einem eigenen Ordner und fassen
`data/lager.db` nie an. Vor jedem Test wird die Datenbank gelöscht und mit den Beispieldaten neu angelegt.
"""
import os
import tempfile

os.environ["LAGER_DATA"] = tempfile.mkdtemp(prefix="lager-test-")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import db as database  # noqa: E402
from app import main  # noqa: E402
from app.seed import seed_if_empty  # noqa: E402


@pytest.fixture(autouse=True)
def fresh_database():
    """Jeder Test beginnt mit den Beispieldaten aus app/seed.py."""
    if database.DB_PATH.exists():
        database.DB_PATH.unlink()
    database.init_db()
    seed_if_empty()
    main.replayed.clear()
    yield


def login(username):
    """Angemeldeter Client; in den Beispieldaten ist das Passwort gleich dem Benutzernamen."""
    client = TestClient(main.app)
    answer = client.post("/api/login", json={"username": username, "password": username})
    assert answer.status_code == 200, answer.text
    return client


@pytest.fixture
def admin():
    return login("admin")


@pytest.fixture
def anna():
    return login("anna")


@pytest.fixture
def ben():
    return login("ben")


class Lager:
    """Kurze Wege zu den Daten, damit die Tests lesbar bleiben."""

    def __init__(self, client):
        self.client = client

    @property
    def state(self):
        return self.client.get("/api/state").json()

    def item(self, name):
        return next(item for item in self.state["items"] if item["name"] == name)

    def user(self, username):
        return next(user for user in self.state["users"] if user["username"] == username)

    def held(self, name, username):
        """Menge, die eine Person von einem Artikel hat (0, wenn nichts)."""
        item_id, user_id = self.item(name)["id"], self.user(username)["id"]
        return sum(entry["quantity"] for entry in self.state["holdings"]
                   if entry["item_id"] == item_id and entry["user_id"] == user_id)

    def available(self, name):
        item = self.item(name)
        if item["kind"] == "consumable":
            return item["quantity"]
        return item["quantity"] - sum(entry["quantity"] for entry in self.state["holdings"] if entry["item_id"] == item["id"])


@pytest.fixture
def lager(admin):
    """Blick auf alle Daten mit den Rechten der Administration."""
    return Lager(admin)
