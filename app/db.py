"""SQLite-Datenbank: Verbindung und Migrationen.

Das Schema steht in nummerierten SQL-Dateien unter app/migrations (001_..., 002_...). Die Tabelle
schema_version merkt sich die Nummer der letzten ausgeführten Datei; beim Start laufen alle neueren.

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
MIGRATIONS_DIR = Path(__file__).resolve().parent / "migrations"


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


def upgrade_legacy(conn: sqlite3.Connection) -> None:
    """Zieht Datenbanken von vor den nummerierten Migrationen (bis v0.6) auf das Grundschema nach.
    Läuft einmal zusammen mit Migration 001, innerhalb ihrer Transaktion und ohne Fremdschlüsselprüfung."""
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
        for statement in (
            """CREATE TABLE boxes_new (
              id       INTEGER PRIMARY KEY,
              shelf_id INTEGER NOT NULL REFERENCES shelves(id) ON DELETE CASCADE,
              level    INTEGER NOT NULL CHECK (level BETWEEN 1 AND 8),
              slot     INTEGER NOT NULL CHECK (slot BETWEEN 1 AND 20),
              UNIQUE (shelf_id, level, slot)
            )""",
            "INSERT INTO boxes_new (id, shelf_id, level, slot) SELECT id, shelf_id, level, slot FROM boxes",
            "DROP TABLE boxes",
            "ALTER TABLE boxes_new RENAME TO boxes",
        ):
            conn.execute(statement)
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


def schema_version(conn: sqlite3.Connection) -> int:
    conn.execute("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)")
    row = conn.execute("SELECT version FROM schema_version").fetchone()
    if row is None:
        conn.execute("INSERT INTO schema_version (version) VALUES (0)")
    conn.commit()
    return row["version"] if row else 0


def migration_files():
    """Dateien wie 002_name.sql, sortiert nach ihrer Nummer."""
    files = sorted((int(path.name.split("_")[0]), path) for path in MIGRATIONS_DIR.glob("[0-9]*.sql"))
    numbers = [number for number, _ in files]
    if len(set(numbers)) != len(numbers):
        raise RuntimeError("Zwei Migrationen in app/migrations tragen dieselbe Nummer")
    return files


def run_migrations(conn: sqlite3.Connection) -> None:
    """Führt alle Migrationen aus, die neuer sind als schema_version. Jede Datei läuft in einer eigenen
    Transaktion: Scheitert sie, bleibt die Datenbank auf dem Stand davor und die App startet nicht.
    Die Dateien enthalten kein BEGIN oder COMMIT. Während einer Migration ist die Fremdschlüsselprüfung aus,
    damit Tabellen neu angelegt werden können, ohne dass abhängige Zeilen mitgelöscht werden; vor dem
    Commit wird geprüft, dass dabei kein Verweis verloren ging."""
    version = schema_version(conn)
    for number, path in migration_files():
        if number <= version:
            continue
        conn.execute("PRAGMA foreign_keys = OFF")
        try:
            broken_before = len(conn.execute("PRAGMA foreign_key_check").fetchall())
            conn.executescript("BEGIN;\n" + path.read_text(encoding="utf-8"))
            if number == 1:
                upgrade_legacy(conn)
            if len(conn.execute("PRAGMA foreign_key_check").fetchall()) > broken_before:
                raise RuntimeError(f"Migration {path.name} hinterlässt Verweise auf fehlende Zeilen")
            conn.execute("UPDATE schema_version SET version = ?", (number,))
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.execute("PRAGMA foreign_keys = ON")


def init_db() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    conn = connect()
    try:
        run_migrations(conn)
    finally:
        conn.close()
