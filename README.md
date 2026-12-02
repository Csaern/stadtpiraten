# Stadtpiraten – Lager

Lagerverwaltung mit Ausleihe für die Stadtpiraten: Bestand, Merkliste, Raumansicht in 3D und 2D, Entnahme, Rückgabe, Zuweisen, Schadensmeldungen und Verwaltung mit Teams und Rechten. Der Prototyp läuft lokal und braucht außer Python nichts.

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
python run.py
```

**Windows**

```bat
git clone git@github.com:csaern/stadtpiraten.git
cd stadtpiraten
py -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python run.py
```

Danach im Browser http://localhost:8000 öffnen.

Beim ersten Start legt die App Beispieldaten an: zwei Räume („Lager“ und „Werkstatt“), 14 Regale, 30 Artikel und drei Testzugänge (`admin`, `anna`, `ben`). Die Zugänge stehen auf der Anmeldeseite (ein Klick füllt das Formular) und in `app/seed.py`; das Passwort entspricht dem Benutzernamen.

### Einstellungen

| Umgebungsvariable | Standard | Bedeutung |
| --- | --- | --- |
| `LAGER_HOST` | `127.0.0.1` | Adresse, auf der die App lauscht |
| `LAGER_PORT` | `8000` | Port |
| `LAGER_DATA` | `./data` | Datenverzeichnis mit `lager.db` und `uploads/` |

### Auf dem Smartphone testen

Smartphone und Rechner müssen im selben WLAN sein. Die App so starten, dass sie im Netz erreichbar ist:

```bash
LAGER_HOST=0.0.0.0 python run.py        # macOS / Linux
set LAGER_HOST=0.0.0.0 && python run.py  # Windows
```

Dann auf dem Smartphone `http://<IP-Adresse des Rechners>:8000` öffnen.

### Von vorn beginnen

Den Ordner `data/` löschen und neu starten. Die Beispieldaten werden dann neu angelegt.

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
- **Vor dem Pull Request:** App starten und die geänderten Ansichten durchklicken; automatische Tests gibt es nicht.
- **Frontend geändert:** `CLAUDE.md` verlangt, `VERSION` in `static/js/app.js` zu erhöhen.
- **Fachliche Änderungen** auch in `CLAUDE.md` nachziehen, dort stehen Datenmodell, Abläufe und Konventionen.

## Was man ausprobieren kann

Als Nutzerin (z. B. `anna`), am besten auf dem Smartphone:

1. **Bestand:** Artikel als Liste suchen oder im Katalog nach Kategorie blättern, nach Raum filtern, mit „Merken“ auf die Merkliste setzen. Vormerken geht höchstens bis zur verfügbaren Menge. Ein Tipp auf den Namen zeigt Details und „Defekt melden“.
2. **Merkliste:** Mengen prüfen. Die Merkliste reserviert nichts.
3. **Raussuchen:** Der Raum wird gezeichnet, Kisten mit gemerkten Artikeln sind grün. Kiste antippen, Menge mit + und − anpassen, mit dem Haken bestätigen. Zum Schluss „Entnahme abschließen“: Liste prüfen, Mengen korrigieren, bestätigen.
4. **Bei mir:** Entnommene Gegenstände anhaken, „Rückgabe prüfen“, in der Raumansicht zurücklegen, bestätigen.

Als Administrator (`admin`), am besten am Laptop unter „Verwaltung“:

- **Meldungen:** Schadensmeldungen bearbeiten, Verbrauchsmaterial unter Mindestbestand sehen.
- **Entnommen:** sehen, wer was hat, je Raum und mit Filter nach Objekt und Person. Gegenstände einer Person zuweisen und zurücknehmen.
- **Artikel:** anlegen, bearbeiten, löschen, Foto hochladen, Kategorien pflegen, CSV importieren (`beispiel-import.csv` liegt bei). Mit „Nur zuweisen“ ist ein Artikel nicht ausleihbar: Nur wer das Recht „Entnommen“ hat, sieht ihn im Bestand und gibt beim Raussuchen für jedes Stück an, wer es bekommt.
- **Räume:** Räume anlegen, Regale und Wände im Grundriss verschieben, drehen, in der Länge ziehen. Reihen (1 bis 8, Reihe 1 ist die unterste) und Kisten pro Reihe (1 bis 20) je Regal festlegen. Die 3D-Vorschau zeigt das Ergebnis.
- **Nutzer:** Personen und Teams anlegen. Teams bestimmen, welche Räume und Kategorien jemand ausleihen darf und welche Verwaltungsbereiche er sieht; die Rechte mehrerer Teams addieren sich.

## Aufbau

```
app/
  main.py    alle API-Routen, liefert auch static/ aus
  db.py      SQLite-Schema, Verbindung, Migration älterer Datenbanken
  auth.py    Anmeldung, Sitzung und Rechte – wird später gegen Microsoft-Login getauscht
  seed.py    Beispieldaten und Testzugänge
static/
  index.html, css/app.css
  js/app.js          Anmeldung, Navigation, Routing
  js/core.js         Zustand, Hilfsfunktionen, Dialog, Mengenwähler, Icons
  js/views-user.js   Bestand (Liste und Katalog), Merkliste, Bei mir
  js/pick.js         Gegenstände raussuchen
  js/stage.js        Raumansicht mit Raumauswahl und Umschalter 3D/2D
  js/room3d.js       3D-Raum (Three.js)
  js/room2d.js       2D-Regalfronten
  js/admin.js        Verwaltung
  vendor/            Three.js und Schrift, lokal eingebunden (kein Internet nötig)
data/                entsteht beim Start: lager.db und uploads/
run.py               Startskript
CLAUDE.md            Datenmodell, Abläufe, fachliche Entscheidungen und Konventionen
```

Technik: Python mit FastAPI und SQLite (Standardmodul `sqlite3`, kein ORM), im Browser Vanilla JavaScript als ES-Module ohne Build-Schritt.

## Bewusst vereinfacht im Prototyp

- Anmeldung mit lokalen Testzugängen statt Microsoft.
- Kein HTTPS, kein Zugriff von außerhalb des Heimnetzes.
- Kein automatisches Backup.
- Fotos unter `/uploads` sind ohne Anmeldung abrufbar.
- Keine Historie, keine Reservierungen, keine Rückgabefristen: Es zählt nur der aktuelle Stand.
- Die Benachrichtigung der Verwaltung erscheint in der App (Zähler an „Verwaltung“), nicht per E-Mail.

## Nächste Schritte

1. Betrieb auf dem Raspberry Pi: Dienst einrichten, Datenverzeichnis auf SSD, tägliches Backup, HTTPS über einen Tunnel.
2. Anmeldung über Microsoft Entra ID; Personen werden dann über die Microsoft-Benutzer-ID geführt, Teams weiter in der App.
3. Fotos hinter die Anmeldung legen.
