-- Anmeldung über Microsoft Entra ID: Personen werden über die Objekt-ID (Claim oid) geführt,
-- Benutzername und Passwort entfallen. SQLite kann eine Spalte mit UNIQUE nicht löschen, deshalb wird
-- die Tabelle neu angelegt; die IDs bleiben, damit Teams, Entnommenes und Merklisten weiter stimmen.
-- oid ist NULL bei Personen, die sich noch nie über Microsoft angemeldet haben (Altbestand, Beispieldaten).
-- role kommt bei jeder Anmeldung aus dem Claim roles.
CREATE TABLE users_new (
  id    INTEGER PRIMARY KEY,
  oid   TEXT UNIQUE,
  name  TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  role  TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin'))
);
INSERT INTO users_new (id, name) SELECT id, name FROM users;
DROP TABLE users;
ALTER TABLE users_new RENAME TO users;
-- Sitzungen aus der Anmeldung mit Passwort gelten nicht weiter
DELETE FROM sessions;
