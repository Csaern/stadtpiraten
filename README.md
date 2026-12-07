# Stadtpiraten – Lager

Lagerverwaltung mit Ausleihe für die Stadtpiraten: Bestand, Merkliste, Raumansicht in 3D und 2D, Entnahme, Rückgabe, Zuweisen, Schadensmeldungen und Verwaltung mit Teams und Rechten. Angemeldet wird über Microsoft Entra ID. Der Prototyp läuft lokal und braucht außer Python eine App-Registrierung in Entra ID.

Das Projekt liegt auf GitHub im Repository `csaern/stadtpiraten`.

## Starten

Voraussetzung ist Python 3.9 oder neuer.

**macOS / Linux**

```bash
git clone git@github.com:csaern/stadtpiraten.git
cd stadtpiraten
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env      # Werte eintragen, siehe „Anmeldung über Microsoft“
python run.py
```

**Windows**

```bat
git clone git@github.com:csaern/stadtpiraten.git
cd stadtpiraten
py -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env
python run.py
```

Danach im Browser http://localhost:8000 öffnen.

Die Datenbank ist am Anfang leer. Mit `LAGER_SEED_DEMO=1` legt die App beim Start Beispieldaten an, solange es weder Räume noch Artikel noch Teams gibt: zwei Räume („Lager“ und „Werkstatt“), 14 Regale, 30 Artikel und drei Beispielpersonen. Die Beispielpersonen haben kein Microsoft-Konto und können sich nicht anmelden; sie zeigen nur, wie Teams und „Entnommen“ aussehen.

### Anmeldung über Microsoft

Die App meldet über Microsoft Entra ID an (OpenID Connect, Authorization Code Flow). Einmalig im [Entra Admin Center](https://entra.microsoft.com) unter „App-Registrierungen“:

1. **Neue Registrierung:** Konten nur in diesem Organisationsverzeichnis. Umleitungs-URI vom Typ „Web“: `LAGER_BASE_URL` + `/auth/callback`, lokal also `http://localhost:8000/auth/callback`.
2. **Zertifikate & Geheimnisse:** einen geheimen Clientschlüssel anlegen und den Wert notieren (er wird nur einmal angezeigt).
3. **App-Rollen:** eine Rolle mit dem Wert `admin` anlegen (zulässige Mitgliedstypen: Benutzer/Gruppen). Unter „Unternehmensanwendungen“ → die App → „Benutzer und Gruppen“ den Administratoren diese Rolle zuweisen.
4. Verzeichnis-ID (Mandant), Anwendungs-ID (Client) und den Schlüssel in `.env` eintragen (Vorlage: `.env.example`). `.env` steht in `.gitignore` und gehört nicht ins Repository.

Wer sich zum ersten Mal anmeldet, wird automatisch als Person angelegt und über die Microsoft-Objekt-ID geführt; Name und E-Mail werden bei jeder Anmeldung aufgefrischt. Mit der Rolle `admin` darf jemand alles. Alle anderen sehen erst etwas, wenn ein Administrator sie unter „Verwaltung“ → „Personen und Teams“ in ein Team einträgt.

### Einstellungen

| Umgebungsvariable | Standard | Bedeutung |
| --- | --- | --- |
| `LAGER_HOST` | `127.0.0.1` | Adresse, auf der die App lauscht |
| `LAGER_PORT` | `8000` | Port |
| `LAGER_DATA` | `./data` | Datenverzeichnis mit `lager.db` und `uploads/` |
| `LAGER_TENANT_ID` | – | Verzeichnis-ID (Mandant) als GUID |
| `LAGER_CLIENT_ID` | – | Anwendungs-ID (Client) der App-Registrierung |
| `LAGER_CLIENT_SECRET` | – | Wert des geheimen Clientschlüssels |
| `LAGER_BASE_URL` | – | Adresse der App, z. B. `http://localhost:8000`. Umleitungs-URI ist diese Adresse + `/auth/callback`; beginnt sie mit `https`, wird das Sitzungs-Cookie mit `secure` gesetzt |
| `LAGER_SEED_DEMO` | – | `1` legt Beispieldaten an, solange das Lager leer ist |

`python run.py` liest diese Variablen lokal aus der Datei `.env`; was schon in der Umgebung gesetzt ist, gewinnt.

### Auf dem Smartphone testen

Smartphone und Rechner müssen im selben WLAN sein. Die App so starten, dass sie im Netz erreichbar ist:

```bash
LAGER_HOST=0.0.0.0 python run.py        # macOS / Linux
set LAGER_HOST=0.0.0.0 && python run.py  # Windows
```

Dann auf dem Smartphone `http://<IP-Adresse des Rechners>:8000` öffnen. Für die Anmeldung muss `LAGER_BASE_URL` dieselbe Adresse nennen; Microsoft lässt als Umleitungs-URI ohne HTTPS aber nur `http://localhost` zu. Anmelden vom Smartphone geht deshalb erst mit einer HTTPS-Adresse (z. B. über einen Tunnel).

### Von vorn beginnen

Den Ordner `data/` löschen und neu starten. Mit `LAGER_SEED_DEMO=1` werden die Beispieldaten dann neu angelegt.

## Betrieb auf dem Raspberry Pi

Dienst, tägliches Backup und automatisches Update liegen unter `deploy/`. Die Ersteinrichtung steht Schritt für Schritt in [`deploy/INSTALL.md`](deploy/INSTALL.md). Ist das Update eingerichtet, läuft jeder Stand von `main` nach spätestens 10 Minuten auf dem Pi; antwortet die App danach nicht, geht der Pi von selbst auf den vorherigen Stand zurück.

## Arbeitsweise

Auf `main` wird nicht direkt gearbeitet. Jede Änderung bekommt einen eigenen Feature-Branch und kommt über einen Pull Request zurück.

```bash
git switch main
git pull
git switch -c STP-02-kurzer-name     # Feature-Branch anlegen
# ... ändern, testen ...
git add <Dateien>
git commit -m "Was sich ändert"
git push -u origin STP-02-kurzer-name
```

Danach auf GitHub einen Pull Request nach `main` öffnen und dort mergen.

- **Branch-Namen:** `STP-<laufende Nummer>-<Kurzname>`, z. B. `STP-01-Design`.
- **Ein Branch je Thema:** lieber mehrere kleine Branches als einer mit allem.
- **Vor dem Pull Request:** `python -m pytest` laufen lassen (vorher `pip install -r requirements-dev.txt`), App starten und die geänderten Ansichten durchklicken.
- **Frontend geändert:** `CLAUDE.md` verlangt, `VERSION` in `static/js/app.js` zu erhöhen.
- **Schema geändert:** eine neue Datei `app/migrations/NNN_name.sql` mit der nächsten Nummer anlegen; sie läuft beim nächsten Start einmal. Vorhandene Dateien nicht mehr ändern.
- **Fachliche Änderungen** auch in `CLAUDE.md` nachziehen, dort stehen Datenmodell, Abläufe und Konventionen.

## Was man ausprobieren kann

Als Nutzerin (mit einem Team, das Räume freigibt), am besten auf dem Smartphone:

1. **Bestand:** Artikel als Liste suchen oder im Katalog nach Kategorie blättern, nach Raum filtern, mit „Merken“ auf die Merkliste setzen. Vormerken geht höchstens bis zur verfügbaren Menge. Ein Tipp auf den Namen zeigt Details und „Defekt melden“.
2. **Merkliste:** Mengen prüfen. Die Merkliste reserviert nichts.
3. **Raussuchen:** Der Raum wird gezeichnet, Kisten mit gemerkten Artikeln sind grün. Kiste antippen, Menge mit + und − anpassen, mit dem Haken bestätigen. Zum Schluss „Entnahme abschließen“: Liste prüfen, Mengen korrigieren, bestätigen.
4. **Bei mir:** Entnommene Gegenstände anhaken, „Rückgabe prüfen“, in der Raumansicht zurücklegen, bestätigen.

Als Administrator (Rolle `admin` in Entra ID), am besten am Laptop unter „Verwaltung“:

- **Meldungen:** Schadensmeldungen bearbeiten, Verbrauchsmaterial unter Mindestbestand sehen.
- **Entnommen:** sehen, wer was hat, je Raum und mit Filter nach Objekt und Person. Gegenstände einer Person zuweisen und zurücknehmen.
- **Artikel:** anlegen, bearbeiten, löschen, Foto hochladen, Kategorien pflegen, CSV importieren (`beispiel-import.csv` liegt bei). Mit „Nur zuweisen“ ist ein Artikel nicht ausleihbar: Nur wer das Recht „Entnommen“ hat, sieht ihn im Bestand und gibt beim Raussuchen für jedes Stück an, wer es bekommt.
- **Räume:** Räume anlegen, Regale und Wände im Grundriss verschieben, drehen, in der Länge ziehen. Reihen (1 bis 8, Reihe 1 ist die unterste) und Kisten pro Reihe (1 bis 20) je Regal festlegen. Die 3D-Vorschau zeigt das Ergebnis.
- **Personen und Teams:** Personen stehen als Übersicht da (sie entstehen bei der ersten Anmeldung), Teams legt man an. Teams bestimmen, welche Räume und Kategorien jemand ausleihen darf und welche Verwaltungsbereiche er sieht; die Rechte mehrerer Teams addieren sich.

## Aufbau

```
app/
  main.py    alle API-Routen, liefert auch static/ aus
  db.py      Verbindung und Migrationen
  migrations/  nummerierte SQL-Dateien mit dem Schema
  oidc.py    Anmeldung über Microsoft Entra ID (OpenID Connect)
  auth.py    Personen, Sitzung und Rechte
  env.py     liest .env ein
  seed.py    Beispieldaten (nur mit LAGER_SEED_DEMO=1)
static/
  index.html, css/app.css
  js/app.js          Anmeldeseite, Navigation, Routing
  js/core.js         Zustand, Hilfsfunktionen, Dialog, Mengenwähler, Icons
  js/views-user.js   Bestand (Liste und Katalog), Merkliste, Bei mir
  js/pick.js         Gegenstände raussuchen
  js/stage.js        Raumansicht mit Raumauswahl und Umschalter 3D/2D
  js/room3d.js       3D-Raum (Three.js)
  js/room2d.js       2D-Regalfronten
  js/admin.js        Verwaltung
  vendor/            Three.js und Schrift, lokal eingebunden (kein Internet nötig)
data/                entsteht beim Start: lager.db und uploads/
deploy/              Betrieb auf dem Raspberry Pi (systemd, Backup, Update, INSTALL.md)
run.py               Startskript
CLAUDE.md            Datenmodell, Abläufe, fachliche Entscheidungen und Konventionen
```

Technik: Python mit FastAPI, SQLite (Standardmodul `sqlite3`, kein ORM) und PyJWT für die Prüfung des ID-Tokens, im Browser Vanilla JavaScript als ES-Module ohne Build-Schritt.

## Bewusst vereinfacht im Prototyp

- Abmelden beendet nur die Sitzung in der App, nicht die bei Microsoft.
- Personen lassen sich in der App nicht löschen.
- Kein HTTPS, kein Zugriff von außerhalb des Heimnetzes.
- Keine Historie, keine Reservierungen, keine Rückgabefristen: Es zählt nur der aktuelle Stand.
- Die Benachrichtigung der Verwaltung erscheint in der App (Zähler an „Verwaltung“), nicht per E-Mail.

## Nächste Schritte

1. HTTPS über einen Tunnel vor die App auf dem Pi setzen.
2. Teams optional aus Entra-Gruppen befüllen.
