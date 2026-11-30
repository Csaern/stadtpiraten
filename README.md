# Lager – Prototyp

Lagerverwaltung mit Ausleihe: Bestand, Merkliste, Raumansicht in 3D und 2D, Entnahme, Rückgabe, Schadensmeldungen und Verwaltung. Der Prototyp läuft lokal und braucht außer Python nichts.

## Starten

Voraussetzung ist Python 3.9 oder neuer.

**macOS / Linux**

```bash
cd lager-prototyp
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python run.py
```

**Windows**

```bat
cd lager-prototyp
py -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python run.py
```

Danach im Browser http://localhost:8000 öffnen.

Beim ersten Start legt die App Beispieldaten an: 12 Regale, 27 Artikel und drei Testzugänge. Die Zugänge stehen auf der Anmeldeseite (ein Klick füllt das Formular) und in `app/seed.py`.

### Auf dem Smartphone testen

Smartphone und Rechner müssen im selben WLAN sein. Die App so starten, dass sie im Netz erreichbar ist:

```bash
LAGER_HOST=0.0.0.0 python run.py        # macOS / Linux
set LAGER_HOST=0.0.0.0 && python run.py  # Windows
```

Dann auf dem Smartphone `http://<IP-Adresse des Rechners>:8000` öffnen.

### Von vorn beginnen

Den Ordner `data/` löschen und neu starten. Die Beispieldaten werden dann neu angelegt.

## Was man ausprobieren kann

Als Nutzerin (z. B. `anna`):

1. **Bestand**: Artikel suchen, mit „Merken“ auf die Merkliste setzen, Menge anpassen. Ein Tipp auf den Namen zeigt Details und „Defekt melden“.
2. **Merkliste**: Mengen prüfen. Die Merkliste reserviert nichts.
3. **Raussuchen**: Der Raum wird gerendert, Kisten mit gemerkten Artikeln sind grün. Kiste antippen, Menge mit + und − anpassen, mit dem Haken bestätigen. Zum Schluss „Entnahme abschließen“: Liste prüfen, Mengen korrigieren, bestätigen.
4. **Bei mir**: Entnommene Gegenstände anhaken, „Rückgabe prüfen“, Mengen korrigieren, bestätigen.

Als Administrator (`admin`), am besten am Laptop:

- **Artikel**: anlegen, bearbeiten, löschen, Foto hochladen, CSV importieren (`beispiel-import.csv` liegt bei).
- **Lager**: Regale im Grundriss verschieben, drehen, hinzufügen, entfernen. Kisten pro Reihe festlegen (1 bis 8). Kiste antippen, um Artikel zuzuordnen. Die 3D-Vorschau zeigt das Ergebnis.
- **Nutzer**: anlegen, bearbeiten, löschen, Gruppe festlegen.
- **Meldungen**: Schadensmeldungen bearbeiten, Verbrauchsgegenstände unter Mindestbestand sehen.

## Aufbau

```
app/
  main.py    API-Routen
  db.py      SQLite-Schema und Verbindung
  auth.py    Anmeldung (Passwort und Sitzung) – wird später gegen Microsoft-Login getauscht
  seed.py    Beispieldaten und Testzugänge
static/
  index.html, css/app.css
  js/app.js          Anmeldung, Navigation
  js/core.js         Daten, Hilfsfunktionen, Dialog, Mengenwähler
  js/views-user.js   Bestand, Merkliste, Bei mir
  js/pick.js         Gegenstände raussuchen
  js/room3d.js       3D-Raum (Three.js)
  js/room2d.js       2D-Regalfronten
  js/admin.js        Verwaltung
  vendor/            Three.js und Schrift, lokal eingebunden (kein Internet nötig)
data/                entsteht beim Start: lager.db und uploads/ (nicht in Git)
```

Das Datenverzeichnis lässt sich mit der Umgebungsvariable `LAGER_DATA` an einen anderen Ort legen, der Port mit `LAGER_PORT`.

## Bewusst vereinfacht im Prototyp

- Anmeldung mit lokalen Testzugängen statt Microsoft.
- Kein HTTPS, kein Zugriff von außerhalb des Heimnetzes.
- Kein automatisches Backup.
- Alle Regale haben dieselbe Größe (2,0 m breit, 0,6 m tief, 3 Reihen).
- Die Benachrichtigung des Administrators erscheint in der App (Zähler an „Verwaltung“), nicht per E-Mail.

## Nächste Schritte

1. Betrieb auf dem Raspberry Pi: Dienst einrichten, Datenverzeichnis auf SSD, tägliches Backup, HTTPS über einen Tunnel.
2. Anmeldung über Microsoft Entra ID; `currentHolder` wird dann die Microsoft-Benutzer-ID.
