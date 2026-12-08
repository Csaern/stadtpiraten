# Lager – Prototyp (Stand v0.3)

Webbasierte Lagerverwaltung mit Ausleihe für einen Lagerraum mit 12–15 Regalen. Nutzer merken sich Artikel vor, entnehmen sie im Lager mithilfe einer Raumansicht und geben sie zurück. Was jemand darf, bestimmen Teams: Raumzugriff, Kategoriezugriff und Verwaltungsbereiche (Artikel, Räume, Nutzer usw.). Angemeldet wird über Microsoft Entra ID. Der Prototyp läuft lokal; Ziel ist der Betrieb auf einem Raspberry Pi 4.

## Starten

```bash
python3 -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                                 # Werte der App-Registrierung eintragen
python run.py                                        # http://localhost:8000
```

- Umgebungsvariablen: `LAGER_HOST` (Standard 127.0.0.1), `LAGER_PORT` (8000), `LAGER_DATA` (Datenverzeichnis, Standard `./data`), für die Anmeldung `LAGER_TENANT_ID`, `LAGER_CLIENT_ID`, `LAGER_CLIENT_SECRET`, `LAGER_BASE_URL` und `LAGER_SEED_DEMO`. `run.py` liest sie lokal aus `.env` (`app/env.py`; steht in `.gitignore`, Vorlage `.env.example`); was schon in der Umgebung gesetzt ist, gewinnt. Geheimnisse stehen nie im Code oder in Git.
- Ohne die vier Anmelde-Variablen startet die App, aber niemand kann sich anmelden (`/auth/login` antwortet mit 503 und einem Hinweis).
- Beispieldaten legt `app/seed.py` nur mit `LAGER_SEED_DEMO=1` an und nur, solange es weder Räume noch Artikel noch Teams gibt. Die Beispielpersonen (Administrator, Anna, Ben) haben kein Microsoft-Konto und können sich nicht anmelden. `data/` löschen setzt alles zurück.
- Kein Build-Schritt.

## Tests

```bash
pip install -r requirements-dev.txt   # pytest und httpx, nur für die Entwicklung
python -m pytest                      # rund 20 Sekunden
```

- `tests/` prüft den Server über die API (`TestClient`), nicht einzelne interne Funktionen: Entnehmen, Zurückgeben, Zuweisen und Merkliste (`test_ausleihe.py`), Rechte der Teams (`test_rechte.py`), Regalplätze (`test_regale.py`), Schutz vor doppelter Buchung (`test_wiederholung.py`), Anmeldung über Microsoft, Rolle und Fotos (`test_anmeldung.py`), Migrationen (`test_migrationen.py`), `/api/health` (`test_health.py`). Die Skripte in `deploy/` haben keine Tests.
- `tests/conftest.py` setzt `LAGER_DATA` auf einen eigenen Ordner, bevor `app` importiert wird, und legt vor jedem Test die Beispieldaten aus `app/seed.py` neu an. `data/lager.db` wird nie angefasst. Die Tests hängen an den Beispieldaten (Hammer 4 Stück, Gewebeband 9 Rollen, Ben nur Werkstatt); wer `seed.py` ändert, muss sie mitziehen. Die Fixtures `admin`, `anna` und `ben` legen die Sitzung direkt in der Datenbank an (`login()`), ohne Microsoft. `test_anmeldung.py` geht den Weg über `/auth/login` und `/auth/callback`; ersetzt sind dort nur der Token-Endpunkt (`oidc.exchange_code`) und der Schlüssel (`oidc.signing_key`), das Token prüft die App wie im Betrieb.
- Für das Frontend gibt es noch keine Tests.
- Nach Änderungen an `app/` die Tests laufen lassen; neue Buchungs- oder Rechteregeln bekommen einen Test.

## Technik

- **Backend:** Python, FastAPI, SQLite über das Standardmodul `sqlite3` (kein ORM). Abhängigkeiten nur `fastapi`, `uvicorn` und `PyJWT[crypto]` (prüft die Unterschrift des ID-Tokens); Anfragen an Microsoft laufen über `urllib` aus der Standardbibliothek.
- **Frontend:** Vanilla JavaScript als ES-Module, ohne Framework und ohne Bundler. Three.js und die Schrift Atkinson Hyperlegible liegen lokal in `static/vendor/`.
- **Daten:** `data/lager.db` und `data/uploads/` (Fotos). Nicht in Git.

## Aufbau

```
app/main.py    alle API-Routen, die Routen /auth/login, /auth/callback und /auth/logout, die Seite / (nur mit Sitzung), liefert auch static/ und /uploads aus
app/db.py      Verbindung, get_db(), Migrationen (run_migrations(), upgrade_legacy())
app/migrations/  nummerierte SQL-Dateien: 001_grundschema.sql, 002_entra_anmeldung.sql
app/oidc.py    Microsoft Entra ID: Einstellungen, Adresse zur Anmeldung, Tausch des Codes, Prüfung des ID-Tokens
app/env.py     liest .env ein (load_env())
app/auth.py    Person aus dem ID-Token (sign_in()), Sitzung, current_user(), permissions(), require_area()
app/seed.py    Beispieldaten (nur mit LAGER_SEED_DEMO=1)
deploy/        Betrieb auf dem Raspberry Pi: systemd-Dienste und Timer, backup.sh, update.sh, INSTALL.md
static/js/app.js         Start, Link zu Microsoft nach „Zurück“ aus der Anmeldung, Navigation mit Icons und „Mehr“, Routing über location.hash, VERSION
static/js/start.js       Startseite (Entnehmen, Zuweisen, eingeklappt Bei mir, Merkliste und Wegweiser in die Verwaltung)
static/js/motion.js      Feder (`spring()`), Wurfweite, weicher Anschlag und das wegziehbare Blatt (`attachSheet()`)
static/js/core.js        Zustand S, api(), reload(), attempt() mit „Erneut versuchen“, Ladeanzeige und Sperre, Offline-Hinweis, h()/fill()/svg(), Dialog, Mengenwähler
static/js/views-user.js  Bestand (Liste/Katalog), Merkliste, Bei mir (Rückgabe)
static/js/pick.js        Seite „Entnehmen“ (Route `#raussuchen`)
static/js/stage.js       Raumansicht mit Raumauswahl und Umschalter 3D/2D
static/js/room3d.js      3D-Raum mit Wänden (Three.js, OrbitControls), Kamerafahrt zum Regal, Kistennummern, halbtransparente Regale
static/js/room2d.js      2D-Regalfronten
static/js/layout.js       Geometrie für den Grundriss: Regal im Raum, Überlappung, Einrasten, freier Platz
static/js/admin.js       Verwaltung: Seitenleiste mit den Bereichen (`viewAdmin()`, `AREAS`); die Bereiche liegen in admin/
static/js/admin/shared.js     gewählter Raum (`activeRoom()`, `setActiveRoom()`), `fold()`, Auswahl von Kiste und Kategorie
static/js/admin/meldungen.js  Schadensmeldungen und Mindestbestände
static/js/admin/entnommen.js  wer hat was (Raum/Artikel/Person), Zuweisen (`assignForm()`, Seite „Zuweisen“), Zurücknehmen
static/js/admin/artikel.js    Artikel je Raum, Artikelformular, Kategorien, CSV-Import
static/js/admin/raeume.js     Raum-Editor (`tabLager()`): Leiste, Auswahl (`editor`), Regal und Wand anlegen, 3D-Vorschau
static/js/admin/raum-plan.js    Grundriss (`drawPlan()`): Regale und Wände ziehen, Enden ziehen, Einrasten, Statuszeile
static/js/admin/raum-panel.js   Panel zum gewählten Regal oder zur Wand (`drawPanel()`): Reihen, Kisten, drehen, duplizieren, entfernen
static/js/admin/raum-dialoge.js Dialoge „Raum bearbeiten/anlegen“ (`openRoomForm()`) und Inhalt einer Kiste (`openBoxContent()`)
static/js/admin/raum-modell.js  Grenzwerte (`SHELF`, `WALL`), Nutzlasten für die API, Nachbarregale, nächster Regalname
static/js/admin/personen.js   Personen (nur Übersicht) und Teams
```

## Datenmodell

- **Migrationen:** Das Schema steht in `app/migrations/NNN_name.sql`. Die Tabelle `schema_version` (eine Zeile, `version`) merkt sich die Nummer der letzten ausgeführten Datei; `init_db()` führt beim Start alle neueren der Reihe nach aus (`run_migrations()` in `db.py`). Jede Datei läuft in einer eigenen Transaktion und enthält selbst kein `BEGIN`/`COMMIT`; scheitert sie, bleibt der Stand davor und die App startet nicht. Währenddessen ist die Fremdschlüsselprüfung aus, damit sich Tabellen neu anlegen lassen (`CREATE …_new`, kopieren, `DROP`, `RENAME`), ohne dass abhängige Zeilen mitgelöscht werden; vor dem Commit läuft `PRAGMA foreign_key_check`. Schemaänderungen kommen nur noch als neue Datei mit der nächsten Nummer, ausgelieferte Dateien werden nicht mehr geändert. Datenbanken von vor den Migrationen (bis v0.6) zieht `upgrade_legacy()` einmalig zusammen mit 001 nach.
- `users` (oid, name, email, role), `sessions`. `oid` ist die unveränderliche Microsoft-Objekt-ID (eindeutig; NULL bei Personen aus der Zeit vor Microsoft und bei Beispielpersonen, die sich nicht anmelden können). Name, E-Mail und `role` (`admin` | `user`) werden bei jeder Anmeldung aus dem ID-Token überschrieben. Sitzungen gelten 30 Tage (`SESSION_DAYS`).
- `teams` (name, all_rooms, all_categories) mit `team_members`, `team_areas` (meldungen, entnommen, artikel, lager, nutzer), `team_rooms`, `team_categories`. Ältere Datenbanken bekommen in `upgrade_legacy()` die Teams „Administration“ (alle Rechte, bisherige Admins) und „Alle“ (übrige Nutzer).
- `rooms` (name, width, depth in Metern). Jeder Raum hat ein eigenes Inventar. Ältere Datenbanken mit der Tabelle `room` werden in `upgrade_legacy()` zu einem Raum „Lager“.
- `walls` (room_id, x1, z1, x2, z2, transparent). Transparente Wände werden in 3D als Glas gezeichnet, schreiben keine Tiefe und blockieren keine Klicks; feste Wände schon.
- `shelves` (room_id, name, x, z = Mittelpunkt, rotation in Grad im Uhrzeigersinn von oben, width = Länge 0,5–8 m). Regalnamen sind raumübergreifend eindeutig, damit `A-1-3` eindeutig bleibt.
- `boxes` (shelf_id, level 1–8 mit 1 = unten, slot 1–20). Die Zahl der Reihen ergibt sich aus den Kisten (`levelsOf()` in `core.js`). Ältere Datenbanken mit CHECK 1–3 werden in `upgrade_legacy()` umgebaut, die Kisten-IDs bleiben. Kistennummer wird berechnet: `Regal-Reihe-Kiste`, z. B. `A-1-3`.
- `categories` (name, eindeutig ohne Groß-/Kleinschreibung)
- `items` (kind: `normal` | `consumable`, quantity, min_stock, assign_only, photo, box_id, category_id, room_id). `assign_only` = nur zuweisbar: `can_borrow()` gilt dann nur mit dem Bereich „entnommen“ (Team-Freigaben für Raum und Kategorie zählen dabei nicht), alle anderen sehen den Artikel nicht im Bestand. Beim Raussuchen wählt man in der Kiste je Stück eine Person (`assignees` in `pick.js`, nur im Frontend); `POST /api/checkout` bucht die Stücke über `user_ids` auf diese Personen statt auf sich selbst. `POST /api/assign` geht weiterhin. Mit Kiste bestimmt die Kiste den Raum (Server setzt `room_id`), ohne Kiste gilt der gewählte Raum. Holdings haben keinen eigenen Raum, er kommt über den Artikel. Höchstens eine Kategorie je Artikel; wird sie gelöscht, steht der Artikel unter „Ohne Kategorie“. Neue Spalten kommen über eine Migration. Ein Artikel liegt vollständig in einer Kiste; eine Kiste kann mehrere Artikel enthalten.
- `holdings` (item_id, user_id, quantity) = currentHolder
- `wishlist` (user_id, item_id, quantity, picked) = Merkliste; `picked` ist die im Lager abgehakte Menge, NULL = offen
- `reports` (Schadensmeldungen)

**Bedeutung von `items.quantity`:** Bei normalen Gegenständen der Gesamtbestand inklusive entnommener Stücke (verfügbar = quantity − Summe holdings). Bei Verbrauchsmaterial der aktuelle Vorrat im Lager; holdings zählen dort nicht zum Vorrat.

## Abläufe und fachliche Entscheidungen

- **Anmeldung** (OpenID Connect, Authorization Code Flow mit PKCE, `app/oidc.py`): Eine eigene Anmeldeseite gibt es nicht: Wer `/` ohne gültige Sitzung öffnet, wird vom Server nach `/auth/login` umgeleitet (`web_app()` in `main.py`); die übrigen Dateien unter `static/` bleiben frei. Je Seitenaufruf darf nur eine Anmeldung beginnen, mehrere Anfragen an Microsoft nebeneinander scheitern dort mit AADSTS165000. Deshalb: Liefert die API 401, leitet `api()` in `core.js` einmal nach `/auth/login` weiter (`toLogin()`), auch wenn mehrere Aufrufe gleichzeitig 401 bekommen; alle Antworten unter `/auth` tragen `Cache-Control: no-store`; ruft der Browser `/auth/login` nur auf Verdacht ab (`Sec-Purpose: prefetch`, z. B. Cloudflare „Speed Brain“), antwortet der Server mit 503, ohne einen Versuch zu beginnen (`only_preloading()`). Den Link „Mit Microsoft anmelden“ zeigen nur noch die Seite nach dem Abmelden und die App, wenn jemand mit „Zurück“ von Microsoft kommt (`showLogin()` in `app.js`). `/auth/login` legt `state`, `nonce` und das PKCE-Geheimnis für 10 Minuten im Cookie `lager_login` ab und leitet zu Microsoft; die Umleitungs-URI ist `LAGER_BASE_URL` + `/auth/callback`. `/auth/callback` vergleicht `state`, tauscht den Code am Token-Endpunkt und prüft das ID-Token (Unterschrift über die Schlüssel des Mandanten, Aussteller = unser Mandant, Empfänger = unsere Client-ID, Ablauf, `nonce`). `sign_in()` in `auth.py` legt die Person beim ersten Mal an und führt sie über den Claim `oid`; danach wird das Sitzungs-Cookie `lager_sid` gesetzt (`httponly`, `samesite=lax`, `secure`, sobald `LAGER_BASE_URL` mit https beginnt). Fehler zeigt der Server als kleine Seite mit „Erneut versuchen“, Einzelheiten stehen nur im Protokoll. `/auth/logout` löscht die Sitzung in der App und zeigt eine kleine Seite „Abgemeldet“ mit dem Link zur Anmeldung (keine Umleitung nach `/`, die begänne sofort die nächste Anmeldung); bei Microsoft bleibt die Person angemeldet, deshalb fragt die Anmeldung jedes Mal nach dem Konto (`prompt=select_account`). `LAGER_TENANT_ID` muss die GUID des Mandanten sein (ein Mandant, nicht `common`).
- **Rolle:** Enthält der Claim `roles` den Wert `admin` (App-Rolle in Entra ID), ist die Person Administrator: `permissions()` gibt ihr alle Bereiche, Räume und Kategorien, auch ohne Team. Alle anderen sind Nutzer und bekommen ihre Rechte nur aus Teams; wer neu ist, hat kein Team und sieht nichts, bis ein Administrator ihn am Team einträgt. Die Rolle wird nur bei der Anmeldung gelesen: Wer sie in Entra verliert, behält sie bis zum Ende seiner Sitzung (höchstens 30 Tage).
- **Personen:** In der Verwaltung nur eine Übersicht (Name, E-Mail, Rolle, Teams, Entnommenes) ohne Anlegen, Bearbeiten oder Löschen; die Routen `/api/users` gibt es nicht mehr. Teams ordnet man im Formular des Teams zu („Mitglieder“).
- **Rechte:** Mehrere Teams pro Person, Rechte addieren sich. `permissions()` liefert Bereiche sowie Räume/Kategorien (`None` = alle). Verwaltungsrouten prüfen `require_area(...)`, die Ausleihe `can_borrow()` (Raum freigegeben und Kategorie freigegeben oder keine Kategorie). Ohne Verwaltungsbereich liefert `/api/state` nur ausleihbare Artikel und solche, die man selbst hat (zum Zurückgeben); jeder Artikel hat `can_borrow`. Mindestens eine Person muss das Recht „nutzer“ behalten, über ein Team oder als Administrator (`ensure_user_admin()`). Im Frontend `can(area)`, `canManage()`, `canBorrow(item)`, `roomAllowed(id)` aus `core.js`.

- **Start** (`#start`, `viewStart()` in `start.js`): erste Seite nach der Anmeldung, erster Punkt der Navigation und Ziel des Markenlinks oben links; unbekannte Adressen landen hier. Oben der Knopf „Artikel entnehmen“ und, mit dem Bereich „entnommen“, „Artikel zuweisen“ (führt nach `#zuweisen`). Darunter drei eingeklappte Abschnitte mit der Zahl der Einträge in Klammern: „Bei mir“ (mit Kistennummer und Verweis zur Rückgabe), „Merkliste“ (die ersten fünf Einträge) und, für alle mit einem Verwaltungsbereich, „Verwaltung“ als Wegweiser: je freigegebenem Bereich eine Zeile, die dorthin führt (Meldungen mit offenen Schadensmeldungen und Mindestbeständen, Entnommen, Artikel, Räume, Personen und Teams). Die Zahl an „Verwaltung“ ist die Summe aus offenen Schadensmeldungen und unterschrittenen Mindestbeständen und erscheint nur mit dem Bereich „meldungen“. Aufgeklappte Abschnitte bleiben offen, bis die Seite neu geladen wird. Nur Anzeige, keine eigenen Buchungen.
- **Navigation:** Die Hauptnavigation zeigt Icons (`icon` je Route in `app.js`, Pfade in `ICONS` in `core.js`); der Name steht als Tooltip und `aria-label` am Link, Zähler als kleine Marke am Icon. Passen nicht alle Punkte in die Leiste (52 px je Punkt, `SLOT`), liegen die letzten hinter dem Knopf „Mehr“ (⋯) in einem Menü mit Icon und Namen; Escape oder ein Klick daneben schließt es. Welche Punkte jemand sieht, bestimmt `allowed` an der Route.
- **Zuweisen als Menüpunkt** (`#zuweisen`, `viewAssign()` in `admin/entnommen.js`, nur mit dem Bereich „entnommen“): zeigt das Formular zum Zuweisen (Person, Raum, Gegenstand, Menge) direkt auf der Seite; nach dem Buchen ist es wieder leer. Dasselbe Formular (`assignForm()`) steckt im Dialog „Artikel zuweisen“ der Verwaltung. Person, Raum und Gegenstand wählt man über `picker()` aus `core.js`: ein Knopf, der ein Blatt mit großen Zeilen öffnet (Gegenstände mit Kistennummer und verfügbarer Menge, mit Suche), statt des Aufklappmenüs des Browsers, dessen Liste am Rechner sehr klein ist. Wer was hat und Zurücknehmen bleiben unter „Verwaltung“ → „Entnommen“.
- **Bestand:** umschaltbar zwischen „Liste“ mit Suche (`#bestand`) und „Katalog“ (`#bestand/katalog`) mit Karten nach Kategorie. Zeilen und Karten sind bewusst schlank: Name, Kurzstand (`shortStatus()`: „3 verfügbar“, „15 Paar“, „Entnommen“, „Aufgebraucht“) und „Merken“. Ort, Art, Kategorie, Artikelnummer, Beschreibung und wer den Artikel hat stehen im Blatt zum Artikel (`openItemDialog()`, Tipp auf den Namen). Über beiden stehen dieselben Filter (`filters` und `filterBar()` in `views-user.js`): eine Auswahl „Alle Kategorien“ bzw. eine Kategorie (nur Kategorien mit Artikeln im gewählten Raum, dazu „Ohne Kategorie“) und das Häkchen „Verfügbar“ (`availableOf(item) > 0`), das nach dem Laden der Seite gesetzt ist. Filter, Raumauswahl und Suche wirken zusammen; die Filter bleiben beim Wechsel zwischen Liste und Katalog erhalten, bis die Seite neu geladen wird. Passt nichts, hebt „Alle Artikel zeigen“ Kategorie, Häkchen und Suche auf. Kategorien pflegt die Verwaltung unter „Artikel“ → „Kategorien“; beim CSV-Import legt die Spalte `kategorie` unbekannte Kategorien an.
- **Rückmeldung:** Solange eine Anfrage läuft, setzt `api()` in `core.js` `data-busy` am `<html>`: oben läuft der Balken `#progress` (150 ms verzögert), und Klicks auf Schaltflächen sowie das Absenden von Formularen werden abgefangen, damit nichts doppelt gebucht wird. Der Fokus bleibt dabei stehen; Links und Eingabefelder sind nicht gesperrt. Beim ersten Laden steht „Lager wird geladen“.
- **Schwaches Netz:** Anfragen brechen nach 15 s ab (Uploads 60 s). Scheitert eine Anfrage an der Verbindung (`error.network`), fragt `attempt()` mit einem bleibenden Hinweis „Erneut versuchen“ / „Abbrechen“ und wartet; der Aufrufer läuft erst danach weiter, offene Dialoge und Eingaben bleiben stehen. Jede schreibende Anfrage trägt `X-Request-Id` (Versuch, laufende Nummer, Prüfsumme des Inhalts). Die Middleware `no_double_booking` in `main.py` merkt sich erfolgreiche Antworten je Sitzung und Kennung (im Speicher, 500 Einträge) und liefert sie bei einer Wiederholung zurück, statt erneut zu buchen. `#offline` zeigt einen Hinweis, solange das Gerät offline ist oder der Server zuletzt nicht erreichbar war. Kein Service Worker, kein Manifest.
- **Merkliste** reserviert nichts und hat keine Ablaufzeit. Vormerken geht höchstens bis zur gerade verfügbaren Menge (Server prüft in `set_wish`); ist nichts verfügbar, ist „Merken“ gesperrt. Eine ältere höhere Menge bleibt stehen und lässt sich nur verringern.
- **Entnahme:** Raumansicht markiert Kisten mit offenen Merklisten-Artikeln grün. Kiste antippen, Menge mit +/− anpassen, Haken setzt `picked`. Gebucht wird erst über „Entnahme abschließen“ (`POST /api/checkout`) mit korrigierbarer Liste. Auch Artikel ohne Merkliste können entnommen werden.
- **Normale Gegenstände:** Entnahme erzeugt einen holdings-Eintrag. Mehrere Nutzer können Teilmengen desselben Artikels halten.
- **Verbrauchsmaterial:** Entnahme zieht vom Vorrat ab und erzeugt zusätzlich einen holdings-Eintrag. Bei der Rückgabe geht die angegebene Menge zurück in den Vorrat, der Rest gilt als verbraucht und der Eintrag wird gelöscht.
- **Zuweisen** (Verwaltung, Bereich „entnommen“): `POST /api/assign` bucht einen Gegenstand auf eine Person wie eine Entnahme, `POST /api/assign/return` nimmt ihn zurück wie eine Rückgabe. Beide nutzen `book_out()`/`book_in()` wie Checkout und Rückgabe. Team-Freigaben der Person gelten dabei nicht; zugewiesene Gegenstände sieht sie unter „Bei mir“. Kein Merkmal „zugewiesen“, es zählt nur der Bestand bei der Person.
- **Rückgabe** („Bei mir“): Erst Gegenstände anhaken (ohne Raumansicht), dann „Rückgabe prüfen“ öffnet die Raumansicht mit grünen Zielkisten. Kiste antippen, Menge anpassen, Haken bestätigt „zurückgelegt“ (nur im Frontend, nicht gespeichert). „Rückgabe abschließen“ zeigt die korrigierbare Liste, dann `POST /api/return`. Keine Fristen, keine Erinnerungen.
- **Schäden:** Nutzer melden, Administrator sieht die Meldung mit Hinweis, ob der Gegenstand noch beim Melder ist, und kann ihn aus dem Bestand entfernen oder die Meldung verwerfen. Gelöscht wird endgültig, ohne Archiv.
- **Mindestbestand:** Warnung bei Verbrauchsmaterial, wenn quantity < min_stock.
- **Keine Historie:** Es zählt nur der aktuelle Stand.
- **Räume:** `locTag(item)` zeigt überall Raum und Kistennummer. Die Raumansicht (`roomStage`) hat eine Raumauswahl, sobald es mehrere Räume gibt, und wechselt automatisch in einen Raum mit markierten Kisten. Im Bestand filtert eine Raumauswahl Liste und Katalog. Einen Raum löschen geht nur ohne Artikel und nie beim letzten Raum; Regale, Kisten und Wände gehen mit.
- **Raumansicht 3D:** Ein Tipp auf ein Regal (Rahmen, Böden, freier Platz im Regal oder der Regalname, nicht eine Kiste) fährt die Kamera vor das Regal (`focusOn()` in `room3d.js`); der Knopf „Ganzer Raum“ (`.stage-back`, in `stage.js`) führt zurück. Tipps wertet `room3d.js` beim `click` aus, nicht beim `pointerup`: Nach einem Fingertipp schickt der Browser den Klick hinterher, und der würde ein schon geöffnetes Blatt über seine Abdunklung sofort wieder schließen. Am herangezoomten Regal tragen die Kisten ihre Nummer (`labelBoxes()`). Regale zwischen Kamera und einer markierten Kiste oder dem herangezoomten Regal werden halbtransparent (`updateGhosts()`), ihre Kisten lassen Tipps durch; markierte Kisten bleiben deckend grün. Feste Wände werden nicht durchsichtig.
- **Zur Kiste springen:** `roomStage().focusBox(boxId)` wechselt bei Bedarf den Raum und zeigt die Kiste, ohne sie zu öffnen: in 3D per Kamerafahrt, in 2D durch Blättern zur Kiste mit Fokus und Rahmen. Genutzt von den Listen „Noch offen“ (Raussuchen) und „Noch zurücklegen“ (Bei mir); geöffnet wird die Kiste erst beim Tipp auf die Kiste. Artikel ohne Kiste öffnen weiter direkt den Dialog.
- **Aufbau der Verwaltung** (`viewAdmin()` und `AREAS` in `admin.js`): keine Reiter. Am Laptop links eine Seitenleiste mit den freigegebenen Bereichen (Icon, Name, bei „Meldungen“ die Zahl der offenen Punkte), rechts der gewählte Bereich mit seinem Namen als Überschrift; `#verwaltung` zeigt den ersten Bereich. Bis 900 px Breite zeigt `#verwaltung` nur die Liste der Bereiche, ein Tipp führt hinein und „‹ Verwaltung“ zurück.
- **Verwaltung:** Im Artikelformular zeigt eine Raumansicht (`roomStage` mit `fixedRoom`) den gewählten Raum; Kiste antippen wählt sie aus, die gewählte Kiste ist markiert. Unter „Artikel“ eine eingeklappte Liste je Raum, unter „Entnommen“ je Raum eingeklappt, wer was hat, mit Filter nach Raum, Artikel und Person.
- **Raum-Editor:** In der Leiste über dem Grundriss sind „Raum bearbeiten“, „Raum anlegen“, „Wand hinzufügen“ und „Regal hinzufügen“ Schaltflächen nur mit Icon (`tool()` in `admin/raeume.js`, Name als Tooltip und `aria-label`); unter dem Grundriss steht kein Hilfstext. Regal- und Wand-Panel haben keine Felder für X und Z, die Lage bestimmt man nur durch Ziehen; das Wand-Panel zeigt die Länge, „Transparent“ (speichert sofort) und „Entfernen“. Im Regal-Panel drehen „90° drehen“ (um die Mitte) und „Regal duplizieren“ (gleiche Länge, Drehung, Reihen und Kisten, ohne Inhalt; Name ist der nächste freie Buchstabe, Platz bevorzugt in einer Reihe neben dem Original, sonst der nächste freie über `freeSpot()`). Beim Verschieben rasten Regale im Umkreis von 15 cm an Kanten und Mitten der Nachbarn und an den Raumkanten ein (`snapMove()`, gestrichelte Hilfslinie; mit Alt-Taste aus). Regale dürfen sich berühren, aber nicht überlappen und nicht über den Raum hinausragen: Beim Ziehen wird das Regal rot gestrichelt und die Zeile `.plan-status` nennt den Grund, beim Loslassen springt es zurück und nichts wird gespeichert. Dieselbe Prüfung macht der Server in `check_shelf_place()` (Antwort 400), aber nur, wenn sich Lage, Drehung oder Länge ändern; Regale, die in älteren Daten schon ungültig stehen, bleiben bearbeitbar und werden im Grundriss markiert. Wände werden nicht geprüft.
- **Lageraufbau:** Tiefe 0,6 m gilt für alle Regale, die Höhe hängt von den Reihen ab: 1 Reihe 0,6 m, 2 Reihen 1,2 m, ab 3 Reihen 1,8 m. Länge und Zahl der Reihen (1–8) sind je Regal einstellbar, im Grundriss lassen sich die Enden des gewählten Regals ziehen. Die Reihen teilen sich die Höhe, die Kisten einer Reihe füllen sie komplett und teilen sich die Länge gleichmäßig. Kisten, Reihen und Regale mit Inhalt lassen sich nicht entfernen, der Inhalt muss vorher umgelagert werden.

## Arbeitsweise

- Nie direkt auf `main` arbeiten. Für jede Änderung zuerst einen Feature-Branch von `main` anlegen (`STP-<Nummer>-<Kurzname>`, z. B. `STP-01-Design`), dann über einen Pull Request zurück nach `main`.
- Claude committet, mergt und pusht nicht von sich aus, sondern nur auf ausdrückliche Anweisung. Änderungen bleiben bis dahin auf dem Feature-Branch im Arbeitsverzeichnis liegen.
- Das Repository liegt auf GitHub (`csaern/stadtpiraten`), der Projektordner heißt `stadtpiraten`.

## Konventionen

- Oberfläche und Fehlermeldungen ausschließlich auf Deutsch, Anführungszeichen „so“.
- Begriffe in der Oberfläche: „Artikel“ (nicht Gegenstand oder Objekt), „Person“ (nicht Nutzer), „Entnehmen“ für den Weg ins Lager (die Route heißt weiter `#raussuchen`), „Entnommen“ für das, was jemand hat, „Leihartikel“ und „Verbrauchsmaterial“ für die beiden Arten. Die App heißt in der Kopfleiste „Lager“. Bereichs- und Routenschlüssel im Code (`nutzer`, `lager`, `raussuchen`, `meine`) bleiben.
- DOM nur über `h()` aus `core.js` aufbauen, kein `innerHTML`.
- Module der Verwaltung: ein Bereich je Datei in `static/js/admin/`. Was ein anderer Bereich braucht, wird dort exportiert und direkt importiert (z. B. `openAssign` aus `entnommen.js`, `openItemForm` aus `artikel.js`); gemeinsame Helfer liegen in `shared.js`. Der Raum-Editor ist der einzige Bereich mit mehreren Dateien (`raeume.js` und `raum-*.js`): `tabLager()` legt das Objekt `editor` an (`selected`, `isSelected()`, `drawPlan()`, `drawPanel()`, `draw()`, `refresh()`) und reicht es an Grundriss und Panel weiter; die Auswahl ändern sie über `editor.selected`, nach dem Speichern rufen sie `editor.refresh()`. Zustand eines Moduls ändern andere nur über eine Funktion (`setActiveRoom()`), nie über die Variable.
- Nach jeder Änderung `await reload()` aufrufen und die Ansicht neu zeichnen; `S` ist der einzige Zustand im Frontend und kommt komplett aus `GET /api/state`.
- Schreibende Routen rufen `db.commit()` ausdrücklich auf.
- Design minimalistisch: Farben nur über CSS-Variablen in `app.css` (hell und dunkel). Grün (`--mark`) steht ausschließlich für markierte Kisten im Raum. Listen (`.list`) stehen als zusammengehörige Gruppe auf einer Karte, in Dialogen flach. Karten haben keinen Rahmen, sie heben sich als helle Fläche vom Grund ab (Rahmen nur bei „mehr Kontrast“); Trennlinien in Listen beginnen am Text. Zweitrangige Schaltflächen (`.btn.ghost`) sind eine ruhige gefüllte Fläche (`--fill`) ohne Rahmen. Kopfleiste und untere Navigation sind durchscheinend (`--glass` mit `backdrop-filter`), der Inhalt läuft darunter durch; bei „weniger Transparenz“ oder „mehr Kontrast“ sind sie deckend.
- Bewegung: Rückmeldung sofort beim Drücken (`:active`), nicht erst beim Loslassen. Was man mit dem Finger bewegt, läuft über `spring()` aus `motion.js` (startet vom aktuellen Wert, übernimmt die Geschwindigkeit, lässt sich mitten im Lauf greifen), nicht über CSS-Übergänge. Dialoge sind am Smartphone ein Blatt von unten: Es folgt am Kopf dem Finger, schließt bei weitem oder schnellem Zug nach unten (Wurfweite über `project()`), federt sonst zurück und verlässt den Bildschirm auf demselben Weg, auf dem es kam; `dialog.close()` und Escape nehmen denselben Weg. Am Desktop erscheint der Dialog kurz aus der Mitte. Menüs wachsen aus ihrem Knopf. Mit „Bewegung reduzieren“ entfallen Federn und Einblendungen. Keine Bewegung beim Wechsel zwischen Ansichten.
- Auswahlfelder: kein `<select>`, sondern `picker()` aus `core.js`. Der Knopf sieht aus wie ein Feld und öffnet ein Blatt mit großen Zeilen (Zusatzangabe je Zeile, Gruppen, ab neun Einträgen Suche), weil die Liste eines `<select>` am Rechner sehr klein ist und sich nicht gestalten lässt. Er verhält sich wie ein `<select>`: `value` lesen und setzen, „change“-Ereignis nach der Wahl, `setOptions()` zum Tauschen der Einträge; „alle“ oder „keine“ ist ein Eintrag mit `value: ''`. Ohne sichtbares Etikett `label` angeben.
- Tabellen der Verwaltung passen am Rechner ohne Blättern zur Seite: wenige Spalten, Text bricht um, Nebenangaben stehen klein unter dem Namen (`.sub`, z. B. Artikelnummer, Benutzername, „mindestens 6“). Aktionen einer Zeile sind Icons in der ersten Spalte (`rowTool()` aus `admin/shared.js`, `td.tools`; Name als Tooltip und `aria-label`), nicht Text in der letzten.
- Smartphone zuerst für Nutzeransichten, Verwaltung für den Laptop.
- Bei Änderungen am Frontend `VERSION` in `static/js/app.js` erhöhen (aktuell 0.7.1); sie wird oben rechts neben dem Namen angezeigt.
- Schreibende Aufrufe im Frontend immer über `attempt(() => api(...))`, sonst fehlen Rückfrage und Schutz vor doppelter Buchung.
- Alle Nicht-API-Antworten tragen `Cache-Control: no-cache` (Middleware in `main.py`). Ohne das mischt der Browser nach Updates alte und neue ES-Module und die Seite bleibt weiß. `index.html` zeigt nach 4 s einen Hinweis, falls `#app` leer bleibt.
- Koordinaten: Raum von (0,0) bis (width, depth), x nach rechts, z nach vorn. In Three.js gilt `rotation.y = -Grad`, damit 3D und Grundriss übereinstimmen.

## Betrieb auf dem Pi

Alles dazu liegt in `deploy/`, die Ersteinrichtung Schritt für Schritt in `deploy/INSTALL.md`. Code in `/opt/lager/app` (Branch `main`), venv in `/opt/lager/venv`, Daten in `/opt/lager/data`, Einstellungen in `/etc/lager/lager.env`; alles läuft als Nutzer `lager`.

- **Dienst** (`lager.service`): uvicorn auf `127.0.0.1:8010`, Neustart bei Absturz, schreiben darf er nur in `/opt/lager/data`. Die Adresse steht fest in der Unit, der Port nur in `deploy/port.env` (`LAGER_PORT`); die Unit liest die Datei als `EnvironmentFile`, `update.sh` für die Prüfung von `/api/health`. `LAGER_HOST`/`LAGER_PORT` aus `lager.env` wirken nicht. `run.py` und `.env` spielen auf dem Pi keine Rolle, lokal bleibt es bei Port 8000.
- **`GET /api/health`** (ohne Anmeldung): `{status, version, database: {ok, schema_version}}`, 503, wenn die Datenbank nicht antwortet. `version` liest `main.py` aus `VERSION` in `static/js/app.js`, es gibt sie nur dort.
- **Backup** (`backup.sh`, täglich 03:00 Uhr über `lager-backup.timer`): je Lauf ein Ordner `BACKUP_DIR/lager-JJJJ-MM-TT_HHMMSS` mit `lager.db` (über `sqlite3 .backup`, danach `integrity_check`) und `uploads.tar.gz`; Ordner älter als `BACKUP_KEEP_DAYS` (14) werden gelöscht, aber erst nach einem gelungenen Lauf.
- **Update** (`update.sh`, alle 10 Minuten über `lager-update.timer`): tut nichts, solange `origin/main` nicht neuer ist. Sonst Dienst anhalten, Backup, `git merge --ff-only`, `pip install`, Dienst starten, `/api/health` prüfen (30 Versuche). Bei einem Fehlschlag `git reset --hard` auf den vorherigen Commit; hat der neue Stand das Schema verändert (`schema_version`), kommt die Datenbank aus dem Backup zurück und die migrierte bleibt als `lager.db.nach-update-<Commit>` liegen. Der gescheiterte Commit steht in `data/update-fehlgeschlagen` und wird übersprungen, bis `origin/main` weitergeht. Heißt: Was auf `main` landet, läuft nach spätestens 10 Minuten auf dem Pi.
- Die Units werden nach `/etc/systemd/system` kopiert; ändert sich eine Datei in `deploy/*.service`, `*.timer` oder `lager.sudoers`, muss man sie auf dem Pi von Hand neu kopieren (steht in `INSTALL.md`). Die Skripte laufen direkt aus dem Repository und kommen mit dem Update.

## Bewusst vereinfacht

- Abmelden beendet nur die Sitzung in der App, nicht die bei Microsoft.
- Personen lassen sich nicht löschen; wer Entra verlässt, bleibt in der Liste stehen.
- Kein HTTPS und kein Zugriff von außen: Die App lauscht auf dem Pi nur auf 127.0.0.1.
- Das Backup liegt in der Voreinstellung auf demselben Datenträger wie die Daten.
- Fotos unter `/uploads` gibt es nur mit Anmeldung (Route `upload()` in `main.py`).
- Benachrichtigung nur in der App (Zähler an „Verwaltung“ für Teams mit dem Bereich „Meldungen“).

## Nächste Schritte

1. **HTTPS:** Cloudflare Tunnel oder Tailscale vor `127.0.0.1:8010`; erst damit ist die Anmeldung von anderen Geräten möglich (`LAGER_BASE_URL` mit https).
2. **Offen:** Teams optional aus Entra-Gruppen befüllen; Personen entfernen, die es in Entra nicht mehr gibt.

## Nicht-Ziele

Bestellverwaltung, Reservierungen, Rückgabefristen, Historie. QR- oder Barcode-Scan ist höchstens ein späterer Ausbau.
