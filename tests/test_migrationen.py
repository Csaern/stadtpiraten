"""Nummerierte Migrationen in app/migrations und die Tabelle schema_version."""
import sqlite3

import pytest

from app import db as database


def version():
    conn = database.connect()
    try:
        return conn.execute("SELECT version FROM schema_version").fetchone()[0]
    finally:
        conn.close()


def newest():
    return database.migration_files()[-1][0]


def test_neue_datenbank_steht_auf_der_letzten_migration():
    assert version() == newest()
    # Ein zweiter Start führt nichts noch einmal aus
    database.init_db()
    assert version() == newest()


def test_neue_migration_laeuft_beim_naechsten_start_genau_einmal(tmp_path, monkeypatch):
    for _, path in database.migration_files():
        (tmp_path / path.name).write_text(path.read_text(encoding="utf-8"), encoding="utf-8")
    (tmp_path / f"{newest() + 1:03d}_notiz.sql").write_text(
        "CREATE TABLE notizen (text TEXT NOT NULL);\nINSERT INTO notizen VALUES ('einmal');", encoding="utf-8")
    monkeypatch.setattr(database, "MIGRATIONS_DIR", tmp_path)

    database.init_db()
    database.init_db()

    conn = database.connect()
    assert [row[0] for row in conn.execute("SELECT text FROM notizen")] == ["einmal"]
    conn.close()
    assert version() == newest()


def test_gescheiterte_migration_hinterlaesst_nichts(tmp_path, monkeypatch):
    before = newest()
    for _, path in database.migration_files():
        (tmp_path / path.name).write_text(path.read_text(encoding="utf-8"), encoding="utf-8")
    (tmp_path / f"{before + 1:03d}_kaputt.sql").write_text(
        "CREATE TABLE halb (x);\nINSERT INTO gibt_es_nicht VALUES (1);", encoding="utf-8")
    monkeypatch.setattr(database, "MIGRATIONS_DIR", tmp_path)

    with pytest.raises(sqlite3.Error):
        database.init_db()

    assert version() == before
    conn = database.connect()
    assert conn.execute("SELECT 1 FROM sqlite_master WHERE name = 'halb'").fetchone() is None
    conn.close()


def test_datenbank_mit_passwoertern_behaelt_personen_und_entnommenes():
    """Stand vor der Umstellung auf Microsoft: Tabelle users mit Benutzername und Passwort, keine schema_version."""
    database.DB_PATH.unlink()
    conn = database.connect()
    conn.executescript(database.migration_files()[0][1].read_text(encoding="utf-8"))
    conn.execute("INSERT INTO users (id, name, username, password_hash, role) VALUES (7, 'Carla', 'carla', 'x', 'admin')")
    conn.execute("INSERT INTO rooms (id, name, width, depth) VALUES (1, 'Lager', 5, 4)")
    conn.execute("INSERT INTO items (id, name, kind, quantity, room_id) VALUES (3, 'Leiter', 'normal', 2, 1)")
    conn.execute("INSERT INTO holdings VALUES (3, 7, 2)")
    conn.execute("INSERT INTO sessions (token, user_id) VALUES ('alt', 7)")
    conn.commit()
    conn.close()

    database.init_db()

    conn = database.connect()
    carla = dict(conn.execute("SELECT * FROM users WHERE id = 7").fetchone())
    assert carla == {"id": 7, "oid": None, "name": "Carla", "email": "", "role": "user"}
    assert conn.execute("SELECT quantity FROM holdings WHERE item_id = 3 AND user_id = 7").fetchone()[0] == 2
    # Aus der alten Rolle „admin“ wurde das Team Administration, alte Sitzungen gelten nicht mehr
    assert conn.execute("SELECT t.name FROM teams t JOIN team_members m ON m.team_id = t.id WHERE m.user_id = 7").fetchone()[0] == "Administration"
    assert conn.execute("SELECT COUNT(*) FROM sessions").fetchone()[0] == 0
    # Verweise auf users greifen weiter: Mit der Person verschwindet, was an ihr hängt
    conn.execute("DELETE FROM users WHERE id = 7")
    assert conn.execute("SELECT COUNT(*) FROM holdings").fetchone()[0] == 0
    conn.close()
