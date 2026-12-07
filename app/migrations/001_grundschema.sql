-- Grundschema (Stand v0.6). Alle Tabellen mit IF NOT EXISTS, damit die Datei auch auf Datenbanken
-- läuft, die es schon vor den nummerierten Migrationen gab.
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
