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
from app.auth import COOKIE, create_session  # noqa: E402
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


def login(name):
    """Angemeldeter Client für eine Beispielperson. Die Anmeldung läuft sonst über Microsoft
    (test_anmeldung.py); hier wird die Sitzung direkt angelegt."""
    conn = database.connect()
    user = conn.execute("SELECT id FROM users WHERE name = ?", (name,)).fetchone()
    token = create_session(conn, user["id"])
    conn.commit()
    conn.close()
    client = TestClient(main.app)
    client.cookies.set(COOKIE, token)
    return client


@pytest.fixture
def admin():
    return login("Administrator")


@pytest.fixture
def anna():
    return login("Anna")


@pytest.fixture
def ben():
    return login("Ben")


class Lager:
    """Kurze Wege zu den Daten, damit die Tests lesbar bleiben."""

    def __init__(self, client):
        self.client = client

    @property
    def state(self):
        return self.client.get("/api/state").json()

    def item(self, name):
        return next(item for item in self.state["items"] if item["name"] == name)

    def user(self, name):
        """Beispielperson nach Namensanfang: "admin" ist „Administrator“, "anna" ist „Anna“."""
        return next(user for user in self.state["users"] if user["name"].lower().startswith(name))

    def held(self, name, person):
        """Menge, die eine Person von einem Artikel hat (0, wenn nichts)."""
        item_id, user_id = self.item(name)["id"], self.user(person)["id"]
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
