"""Beispieldaten für den lokalen Test. Läuft nur, wenn die Datenbank leer ist."""
from .auth import hash_password
from .db import AREAS, connect

# Testzugänge für den Prototyp (Name, Benutzername, Passwort, Rolle)
DEMO_USERS = [
    ("Administrator", "admin", "admin", "admin"),
    ("Anna", "anna", "anna", "user"),
    ("Ben", "ben", "ben", "user"),
]

# 12 Regale in 3 Gängen, jeweils Kisten pro Reihe (unten, Mitte, oben)
SHELF_LEVELS = [
    (4, 4, 3), (6, 5, 4), (8, 6, 4), (3, 3, 2),
    (5, 5, 5), (4, 6, 8), (2, 3, 4), (6, 6, 6),
    (8, 8, 8), (1, 2, 3), (4, 5, 6), (5, 4, 3),
]

# Kategorie nach dem Präfix der Artikelnummer
CATEGORIES = {
    "WZ": "Werkzeug", "EL": "Strom und Licht", "MT": "Medientechnik",
    "AU": "Ausrüstung", "MB": "Möbel und Zelte", "VB": "Verbrauchsmaterial",
}

# (Name, Beschreibung, SKU, Einheit, Typ, Menge, Mindestbestand, Kiste)
ITEMS = [
    ("Akkuschrauber", "18 V, mit zwei Akkus und Ladegerät", "WZ-001", "Stück", "normal", 3, 0, "A-1-1"),
    ("Bohrmaschine", "Schlagbohrmaschine mit Koffer", "WZ-002", "Stück", "normal", 1, 0, "A-1-2"),
    ("Stichsäge", "", "WZ-003", "Stück", "normal", 1, 0, "A-1-2"),
    ("Hammer", "300 g", "WZ-010", "Stück", "normal", 4, 0, "A-2-1"),
    ("Wasserwaage", "60 cm", "WZ-011", "Stück", "normal", 2, 0, "A-2-1"),
    ("Zollstock", "2 m", "WZ-012", "Stück", "normal", 6, 0, "A-2-3"),
    ("Schraubendreher-Satz", "12-teilig", "WZ-013", "Satz", "normal", 2, 0, "A-3-1"),
    ("Kabeltrommel", "25 m, 4 Steckdosen", "EL-001", "Stück", "normal", 3, 0, "B-3-1"),
    ("Mehrfachsteckdose", "6-fach, 3 m", "EL-002", "Stück", "normal", 8, 0, "B-2-2"),
    ("Verlängerungskabel", "10 m", "EL-003", "Stück", "normal", 5, 0, "B-2-3"),
    ("Baustrahler", "LED, 50 W", "EL-004", "Stück", "normal", 2, 0, "B-1-4"),
    ("Beamer", "Full HD, mit Tasche", "MT-001", "Stück", "normal", 1, 0, "C-1-1"),
    ("HDMI-Kabel", "5 m", "MT-002", "Stück", "normal", 4, 0, "C-1-2"),
    ("Funkmikrofon", "Handsender mit Empfänger", "MT-003", "Stück", "normal", 2, 0, "C-1-5"),
    ("Lautsprecher", "aktiv, 12 Zoll", "MT-004", "Stück", "normal", 2, 0, "C-3-1"),
    ("Stirnlampe", "", "AU-001", "Stück", "normal", 6, 0, "E-1-3"),
    ("Erste-Hilfe-Tasche", "", "AU-002", "Stück", "normal", 2, 0, "E-2-1"),
    ("Klapptisch", "180 cm", "MB-001", "Stück", "normal", 4, 0, "F-3-2"),
    ("Pavillon", "3 x 3 m, mit Seitenwänden", "MB-002", "Stück", "normal", 2, 0, "F-3-6"),
    ("Gewebeband", "50 m, schwarz", "VB-001", "Rolle", "consumable", 9, 4, "D-1-1"),
    ("Kabelbinder", "200 mm, 100 Stück je Packung", "VB-002", "Packung", "consumable", 2, 3, "D-1-2"),
    ("Batterien AA", "", "VB-003", "Stück", "consumable", 40, 16, "D-2-1"),
    ("Batterien 9 V", "", "VB-004", "Stück", "consumable", 3, 6, "D-2-1"),
    ("Malerkrepp", "30 mm", "VB-005", "Rolle", "consumable", 12, 4, "D-2-2"),
    ("Müllsäcke", "120 l, 25 Stück je Rolle", "VB-006", "Rolle", "consumable", 7, 3, "D-3-1"),
    ("Arbeitshandschuhe", "Größe 9", "VB-007", "Paar", "consumable", 15, 6, "D-3-2"),
    ("Schrauben 4 x 40", "200 Stück je Packung", "VB-008", "Packung", "consumable", 5, 2, "H-2-4"),
    # Zweiter Raum "Werkstatt"
    ("Lötstation", "regelbar, mit Ablage", "WZ-030", "Stück", "normal", 2, 0, "M-1-1"),
    ("Heißklebepistole", "", "WZ-031", "Stück", "normal", 3, 0, "M-1-2"),
    ("Schleifpapier", "Körnung 120, 10 Bogen je Packung", "VB-010", "Packung", "consumable", 6, 2, "N-2-1"),
]

# Zweiter Raum mit zwei Regalen (Name, x, z, Drehung, Länge, Kisten pro Reihe von unten)
WORKSHOP_SHELVES = [("M", 1.8, 0.6, 0, 3.0, (3, 3, 3)), ("N", 5.4, 2.5, 90, 1.5, (1, 2, 2, 3))]


def seed_if_empty() -> None:
    db = connect()
    if db.execute("SELECT COUNT(*) FROM users").fetchone()[0]:
        db.close()
        return

    for name, username, password, role in DEMO_USERS:
        db.execute(
            "INSERT INTO users (name, username, password_hash, role) VALUES (?, ?, ?, ?)",
            (name, username, hash_password(password), role),
        )

    main_room = db.execute("INSERT INTO rooms (name, width, depth) VALUES ('Lager', 12, 9)").lastrowid
    workshop = db.execute("INSERT INTO rooms (name, width, depth) VALUES ('Werkstatt', 6, 5)").lastrowid
    # Glaswand zwischen den vorderen Gängen, feste Wand hinten rechts
    db.execute("INSERT INTO walls (room_id, x1, z1, x2, z2, transparent) VALUES (?, 0, 3, 5.9, 3, 1)", (main_room,))
    db.execute("INSERT INTO walls (room_id, x1, z1, x2, z2, transparent) VALUES (?, 5.95, 6, 5.95, 9, 0)", (main_room,))
    shelves = [("ABCDEFGHIJKL"[index], 1.6 + (index % 4) * 2.9, 1.5 + (index // 4) * 3.0, 0, 2.0, levels, main_room)
               for index, levels in enumerate(SHELF_LEVELS)]
    shelves += [(name, x, z, rotation, width, levels, workshop) for name, x, z, rotation, width, levels in WORKSHOP_SHELVES]
    box_ids, box_rooms = {}, {}
    for name, x, z, rotation, width, levels, room_id in shelves:
        shelf_id = db.execute(
            "INSERT INTO shelves (name, x, z, rotation, room_id, width) VALUES (?, ?, ?, ?, ?, ?)",
            (name, x, z, rotation, room_id, width),
        ).lastrowid
        for level, count in enumerate(levels, start=1):
            for slot in range(1, count + 1):
                box_id = db.execute(
                    "INSERT INTO boxes (shelf_id, level, slot) VALUES (?, ?, ?)",
                    (shelf_id, level, slot),
                ).lastrowid
                box_ids[f"{name}-{level}-{slot}"] = box_id
                box_rooms[box_id] = room_id

    category_ids = {
        prefix: db.execute("INSERT INTO categories (name) VALUES (?)", (name,)).lastrowid
        for prefix, name in CATEGORIES.items()
    }
    item_ids = {}
    for name, description, sku, unit, kind, quantity, min_stock, box in ITEMS:
        item_ids[name] = db.execute(
            "INSERT INTO items (name, description, sku, unit, kind, quantity, min_stock, box_id, category_id, room_id) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (name, description, sku, unit, kind, quantity, min_stock, box_ids[box], category_ids[sku[:2]],
             box_rooms[box_ids[box]]),
        ).lastrowid

    # Teams: Administration darf alles, Anna hat alle Räume und pflegt Artikel und Lager,
    # Ben sieht nur die Werkstatt und dort nur Werkzeug und Verbrauchsmaterial
    users = {row["username"]: row["id"] for row in db.execute("SELECT id, username FROM users")}
    for name, all_rooms, rooms, all_categories, prefixes, areas, members in [
        ("Administration", 1, [], 1, [], AREAS, ["admin"]),
        ("Alle Räume", 1, [], 1, [], (), ["anna"]),
        ("Lagerpflege", 1, [], 1, [], ("artikel", "lager"), ["anna"]),
        ("Werkstatt", 0, [workshop], 0, ["WZ", "VB"], (), ["ben"]),
    ]:
        team_id = db.execute("INSERT INTO teams (name, all_rooms, all_categories) VALUES (?, ?, ?)",
                             (name, all_rooms, all_categories)).lastrowid
        db.executemany("INSERT INTO team_areas VALUES (?, ?)", [(team_id, area) for area in areas])
        db.executemany("INSERT INTO team_rooms VALUES (?, ?)", [(team_id, room) for room in rooms])
        db.executemany("INSERT INTO team_categories VALUES (?, ?)", [(team_id, category_ids[p]) for p in prefixes])
        db.executemany("INSERT INTO team_members VALUES (?, ?)", [(team_id, users[member]) for member in members])

    # Damit beim ersten Start schon etwas "bei jemandem" ist
    db.execute("INSERT INTO holdings VALUES (?, ?, 1)", (item_ids["Beamer"], users["anna"]))
    db.execute("INSERT INTO holdings VALUES (?, ?, 2)", (item_ids["Mehrfachsteckdose"], users["ben"]))
    db.execute("INSERT INTO holdings VALUES (?, ?, 1)", (item_ids["Lötstation"], users["anna"]))

    db.commit()
    db.close()
