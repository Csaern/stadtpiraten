"""SQLite-Datenbank: Schema und Verbindung.

Alle Daten (Datenbank und Fotos) liegen im Datenverzeichnis. Es ist über die
Umgebungsvariable LAGER_DATA einstellbar, damit es später auf dem Pi außerhalb
des Codes liegen kann.
"""
import os
import sqlite3
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("LAGER_DATA", BASE_DIR / "data"))
UPLOAD_DIR = DATA_DIR / "uploads"
DB_PATH = DATA_DIR / "lager.db"

# Verwaltungsbereiche, die ein Team freigeben kann (entsprechen den Reitern der Verwaltung)
AREAS = ("meldungen", "entnommen", "artikel", "lager", "nutzer")

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  name          TEXT NOT NULL,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('user', 'admin'))
);
-- Teams bündeln Rechte: Verwaltungsbereiche, Raumzugriff und Kategoriezugriff. Wer in mehreren
-- Teams ist, bekommt alle Rechte zusammen. users.role stammt aus v0.3 und wird nicht mehr ausgewertet.
CREATE TABLE IF NOT EXISTS teams (
  id             INTEGER PRIMARY KEY,
  name           TEXT NOT NULL UNIQUE COLLATE NOCASE,
  all_rooms      INTEGER NOT NULL DEFAULT 0 CHECK (all_rooms IN (0, 1)),
  all_categories INTEGER NOT NULL DEFAULT 0 CHECK (all_categories IN (0, 1))
);
CREATE TABLE IF NOT EXISTS team_members (
  team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (team_id, user_id)
);
CREATE TABLE IF NOT EXISTS team_areas (
  team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  area    TEXT NOT NULL CHECK (area IN ('meldungen', 'entnommen', 'artikel', 'lager', 'nutzer')),
  PRIMARY KEY (team_id, area)
);
CREATE TABLE IF NOT EXISTS team_rooms (
  team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  PRIMARY KEY (team_id, room_id)
);
CREATE TABLE IF NOT EXISTS team_categories (
  team_id     INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  PRIMARY KEY (team_id, category_id)
);
CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- Räume mit Grundfläche in Metern. Jeder Raum hat ein eigenes Inventar.
CREATE TABLE IF NOT EXISTS rooms (
  id    INTEGER PRIMARY KEY,
  name  TEXT NOT NULL UNIQUE COLLATE NOCASE,
  width REAL NOT NULL,
  depth REAL NOT NULL
);
-- x/z: Mittelpunkt des Regals in Metern, rotation in Grad (im Uhrzeigersinn von oben), width = Länge in Metern.
-- Regalnamen gelten raumübergreifend, damit Kistennummern eindeutig bleiben.
CREATE TABLE IF NOT EXISTS shelves (
  id       INTEGER PRIMARY KEY,
  name     TEXT NOT NULL UNIQUE,
  x        REAL NOT NULL,
  z        REAL NOT NULL,
  rotation REAL NOT NULL DEFAULT 0,
  room_id  INTEGER REFERENCES rooms(id) ON DELETE CASCADE,
  width    REAL NOT NULL DEFAULT 2.0
);
-- Wände zur Raumtrennung von (x1, z1) nach (x2, z2). transparent = 1 verdeckt in 3D keine Regale.
CREATE TABLE IF NOT EXISTS walls (
  id          INTEGER PRIMARY KEY,
  room_id     INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  x1          REAL NOT NULL,
  z1          REAL NOT NULL,
  x2          REAL NOT NULL,
  z2          REAL NOT NULL,
  transparent INTEGER NOT NULL DEFAULT 0 CHECK (transparent IN (0, 1))
);
-- level: Reihe 1 (unten) bis 8, slot: Platz 1 bis 20 von links. Die Anzahl der Reihen eines Regals
-- ergibt sich aus seinen Kisten; die Kisten einer Reihe teilen sich ihre Breite gleichmäßig.
CREATE TABLE IF NOT EXISTS boxes (
  id       INTEGER PRIMARY KEY,
  shelf_id INTEGER NOT NULL REFERENCES shelves(id) ON DELETE CASCADE,
  level    INTEGER NOT NULL CHECK (level BETWEEN 1 AND 8),
  slot     INTEGER NOT NULL CHECK (slot BETWEEN 1 AND 20),
  UNIQUE (shelf_id, level, slot)
);
-- Kategorien für den Katalog, ein Artikel hat höchstens eine
CREATE TABLE IF NOT EXISTS categories (
  id   INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE
);
-- quantity: bei normalen Gegenständen der Gesamtbestand (inklusive entnommener
-- Stücke), bei Verbrauchsgegenständen der aktuelle Vorrat
CREATE TABLE IF NOT EXISTS items (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sku         TEXT NOT NULL DEFAULT '',
  unit        TEXT NOT NULL DEFAULT 'Stück',
  kind        TEXT NOT NULL CHECK (kind IN ('normal', 'consumable')),
  quantity    INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  min_stock   INTEGER NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
  assign_only INTEGER NOT NULL DEFAULT 0,  -- 1 = nur über die Verwaltung zuweisbar, nicht ausleihbar
  photo       TEXT,
  box_id      INTEGER REFERENCES boxes(id) ON DELETE SET NULL,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  room_id     INTEGER REFERENCES rooms(id)
);
-- currentHolder: wer hält wie viele Stück. Bei Verbrauchsmaterial die entnommene Menge,
-- von der Reste zurückgegeben werden können (zählt nicht zum Vorrat)
CREATE TABLE IF NOT EXISTS holdings (
  item_id  INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (item_id, user_id)
);
-- Merkliste. picked: im Lager bereits eingesammelte Menge, NULL = noch offen
CREATE TABLE IF NOT EXISTS wishlist (
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id  INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  picked   INTEGER,
  PRIMARY KEY (user_id, item_id)
);
-- Schadensmeldungen, werden nach der Bearbeitung gelöscht (keine Historie)
CREATE TABLE IF NOT EXISTS reports (
  id         INTEGER PRIMARY KEY,
  item_id    INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  quantity   INTEGER NOT NULL CHECK (quantity > 0),
  note       TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
"""


def connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def get_db():
    """FastAPI-Abhängigkeit: eine Verbindung pro Anfrage, Commit bei Erfolg."""
    conn = connect()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def migrate(conn: sqlite3.Connection) -> None:
    """Zieht ältere Datenbanken auf den aktuellen Stand nach (neue Spalten, mehrere Räume)."""
    def add_column(table, column, definition):
        if column not in {row["name"] for row in conn.execute(f"PRAGMA table_info({table})")}:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")

    add_column("items", "category_id", "INTEGER REFERENCES categories(id) ON DELETE SET NULL")
    add_column("items", "room_id", "INTEGER REFERENCES rooms(id)")
    add_column("items", "assign_only", "INTEGER NOT NULL DEFAULT 0")
    add_column("shelves", "room_id", "INTEGER REFERENCES rooms(id) ON DELETE CASCADE")
    add_column("shelves", "width", "REAL NOT NULL DEFAULT 2.0")
    # Bis v0.3 erlaubte boxes nur 3 Reihen und 8 Kisten. CHECK lässt sich in SQLite nicht ändern,
    # daher wird die Tabelle neu angelegt; die IDs bleiben, damit items.box_id weiter stimmt.
    boxes_sql = conn.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'boxes'").fetchone()["sql"]
    if "BETWEEN 1 AND 3" in boxes_sql:
        conn.commit()
        conn.execute("PRAGMA foreign_keys = OFF")
        conn.executescript("""
            BEGIN;
            CREATE TABLE boxes_new (
              id       INTEGER PRIMARY KEY,
              shelf_id INTEGER NOT NULL REFERENCES shelves(id) ON DELETE CASCADE,
              level    INTEGER NOT NULL CHECK (level BETWEEN 1 AND 8),
              slot     INTEGER NOT NULL CHECK (slot BETWEEN 1 AND 20),
              UNIQUE (shelf_id, level, slot)
            );
            INSERT INTO boxes_new (id, shelf_id, level, slot) SELECT id, shelf_id, level, slot FROM boxes;
            DROP TABLE boxes;
            ALTER TABLE boxes_new RENAME TO boxes;
            COMMIT;
        """)
        conn.execute("PRAGMA foreign_keys = ON")
    # Bis v0.3 gab es genau einen Raum in der Tabelle room
    if conn.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'room'").fetchone():
        old = conn.execute("SELECT width, depth FROM room WHERE id = 1").fetchone()
        if old and not conn.execute("SELECT 1 FROM rooms").fetchone():
            conn.execute("INSERT INTO rooms (name, width, depth) VALUES ('Lager', ?, ?)", (old["width"], old["depth"]))
        conn.execute("DROP TABLE room")
    # Bis v0.4 gab es nur die Rolle admin/user: daraus werden zwei Teams, die Rechte bleiben gleich
    if not conn.execute("SELECT 1 FROM teams").fetchone() and conn.execute("SELECT 1 FROM users").fetchone():
        admins = conn.execute("INSERT INTO teams (name, all_rooms, all_categories) VALUES ('Administration', 1, 1)").lastrowid
        everyone = conn.execute("INSERT INTO teams (name, all_rooms, all_categories) VALUES ('Alle', 1, 1)").lastrowid
        conn.executemany("INSERT INTO team_areas (team_id, area) VALUES (?, ?)", [(admins, area) for area in AREAS])
        conn.execute("INSERT INTO team_members SELECT ?, id FROM users WHERE role = 'admin'", (admins,))
        conn.execute("INSERT INTO team_members SELECT ?, id FROM users WHERE role <> 'admin'", (everyone,))
    first = conn.execute("SELECT id FROM rooms ORDER BY id LIMIT 1").fetchone()
    if first:
        conn.execute("UPDATE shelves SET room_id = ? WHERE room_id IS NULL", (first["id"],))
        conn.execute(
            "UPDATE items SET room_id = COALESCE((SELECT s.room_id FROM boxes b JOIN shelves s ON s.id = b.shelf_id "
            "WHERE b.id = items.box_id), ?) WHERE room_id IS NULL",
            (first["id"],),
        )


def init_db() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    conn = connect()
    conn.executescript(SCHEMA)
    migrate(conn)
    conn.commit()
    conn.close()
