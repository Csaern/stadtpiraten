"""Lagerverwaltung mit Ausleihe: API und Auslieferung der Web-App."""
import csv
import html
import io
import logging
import os
import re
import secrets
import math
import sqlite3
from collections import OrderedDict
from typing import List, Literal, Optional

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import oidc
from .auth import COOKIE, SESSION_DAYS, create_session, current_user, permissions, require_area, session_user, sign_in
from .db import AREAS, BASE_DIR, UPLOAD_DIR, connect, get_db, init_db
from .seed import seed_if_empty

init_db()
if os.environ.get("LAGER_SEED_DEMO") == "1":
    seed_if_empty()

app = FastAPI(title="Lager", docs_url=None, redoc_url=None)


@app.middleware("http")
async def no_stale_files(request: Request, call_next):
    """Die Web-App besteht aus ES-Modulen ohne Bundler. Ohne diese Angabe mischt der Browser nach einem
    Update alte und neue Module aus dem Cache, der Import scheitert und die Seite bleibt weiß.
    no-cache heißt: jedes Mal nachfragen, unveränderte Dateien kommen als kurze 304-Antwort."""
    response = await call_next(request)
    if not request.url.path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-cache")
    return response


# Antworten auf schreibende Anfragen, nach Sitzung und Kennung (X-Request-Id). Die App wiederholt eine Anfrage
# mit derselben Kennung, wenn die Verbindung abriss („Erneut versuchen“). War die erste doch angekommen,
# kommt hier die gespeicherte Antwort zurück, statt ein zweites Mal zu buchen. Nur im Speicher, höchstens 500 Einträge.
REPLAY_LIMIT = 500
replayed = OrderedDict()


@app.middleware("http")
async def no_double_booking(request: Request, call_next):
    request_id = request.headers.get("x-request-id")
    if not request_id or request.method in ("GET", "HEAD") or not request.url.path.startswith("/api/"):
        return await call_next(request)
    key = (request.cookies.get(COOKIE, ""), request.method, request.url.path, request_id)
    if key in replayed:
        status, body, media_type = replayed[key]
        return Response(content=body, status_code=status, media_type=media_type)
    response = await call_next(request)
    if not 200 <= response.status_code < 300:
        return response
    body = b"".join([chunk async for chunk in response.body_iterator])
    replayed[key] = (response.status_code, body, response.media_type or response.headers.get("content-type"))
    while len(replayed) > REPLAY_LIMIT:
        replayed.popitem(last=False)
    answer = Response(content=body, status_code=response.status_code)
    answer.raw_headers = response.raw_headers
    return answer


# ---------- Zustand des Servers ----------

# Die Version steht nur an einer Stelle: VERSION in static/js/app.js
VERSION = re.search(r"VERSION = '([^']+)'", (BASE_DIR / "static" / "js" / "app.js").read_text(encoding="utf-8")).group(1)


@app.get("/api/health")
def health():
    """Ohne Anmeldung, für deploy/update.sh und Überwachung: Version der App und ob die Datenbank antwortet.
    503, wenn nicht. Einzelheiten zu einem Fehler stehen nur im Protokoll."""
    try:
        conn = connect()
        try:
            schema = conn.execute("SELECT version FROM schema_version").fetchone()[0]
            conn.execute("SELECT COUNT(*) FROM users").fetchone()
        finally:
            conn.close()
    except sqlite3.Error as error:
        logging.getLogger("lager").error("Datenbank antwortet nicht: %s", error)
        return JSONResponse({"status": "error", "version": VERSION, "database": {"ok": False}}, status_code=503)
    return {"status": "ok", "version": VERSION, "database": {"ok": True, "schema_version": schema}}


# ---------- Hilfsfunktionen ----------

def rows(db, sql, params=()):
    return [dict(r) for r in db.execute(sql, params).fetchall()]


def first_room(db) -> int:
    return db.execute("SELECT id FROM rooms ORDER BY id LIMIT 1").fetchone()["id"]


def check_room(db, room_id):
    if db.execute("SELECT 1 FROM rooms WHERE id = ?", (room_id,)).fetchone() is None:
        raise HTTPException(400, "Raum nicht gefunden")


def box_room(db, box_id: int) -> int:
    return db.execute(
        "SELECT s.room_id FROM boxes b JOIN shelves s ON s.id = b.shelf_id WHERE b.id = ?", (box_id,)
    ).fetchone()["room_id"]


def can_borrow(perms, item) -> bool:
    """Raum muss freigegeben sein; Artikel ohne Kategorie sind für alle mit Raumzugriff da.
    Artikel mit „nur zuweisen“ sieht und entnimmt nur, wer den Bereich „entnommen“ (Zuweisen) hat;
    beim Abschluss der Entnahme werden sie nicht auf ihn selbst, sondern auf die gewählten Personen gebucht."""
    if item["assign_only"]:
        return "entnommen" in perms["areas"]
    room_ok = perms["rooms"] is None or item["room_id"] in perms["rooms"]
    category_ok = item["category_id"] is None or perms["categories"] is None or item["category_id"] in perms["categories"]
    return room_ok and category_ok


def check_borrow(db, user, item):
    if not can_borrow(permissions(db, user["id"]), item):
        if item["assign_only"]:
            raise HTTPException(403, f"„{item['name']}“ kann nur von der Verwaltung zugewiesen werden")
        raise HTTPException(403, f"Für „{item['name']}“ hat keines deiner Teams eine Freigabe")


def get_item(db, item_id: int):
    item = db.execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone()
    if item is None:
        raise HTTPException(404, "Artikel nicht gefunden")
    return item


def lent(db, item_id: int) -> int:
    return db.execute(
        "SELECT COALESCE(SUM(quantity), 0) FROM holdings WHERE item_id = ?", (item_id,)
    ).fetchone()[0]


def held_by(db, item_id: int, user_id: int) -> int:
    row = db.execute(
        "SELECT quantity FROM holdings WHERE item_id = ? AND user_id = ?", (item_id, user_id)
    ).fetchone()
    return row["quantity"] if row else 0


def available(db, item) -> int:
    if item["kind"] == "consumable":
        return item["quantity"]
    return item["quantity"] - lent(db, item["id"])


def book_out(db, item, user_id: int, quantity: int) -> None:
    """Entnahme buchen. Verbrauchsmaterial verlässt den Vorrat sofort, wird aber trotzdem beim
    Nutzer vermerkt, damit Reste später zurückgegeben werden können."""
    if quantity <= 0:
        return
    if item["kind"] == "consumable":
        db.execute("UPDATE items SET quantity = quantity - ? WHERE id = ?", (quantity, item["id"]))
    db.execute(
        "INSERT INTO holdings (item_id, user_id, quantity) VALUES (?, ?, ?) "
        "ON CONFLICT (item_id, user_id) DO UPDATE SET quantity = quantity + excluded.quantity",
        (item["id"], user_id, quantity),
    )


def book_in(db, item, user_id: int, quantity: int) -> None:
    """Rückgabe buchen. Bei Verbrauchsmaterial geht die Menge zurück in den Vorrat, der Rest gilt als verbraucht."""
    if item["kind"] == "consumable":
        returned = min(quantity, held_by(db, item["id"], user_id))
        db.execute("UPDATE items SET quantity = quantity + ? WHERE id = ?", (returned, item["id"]))
        db.execute("DELETE FROM holdings WHERE item_id = ? AND user_id = ?", (item["id"], user_id))
    elif quantity > 0:
        reduce_holding(db, item["id"], user_id, quantity)


def reduce_holding(db, item_id: int, user_id: int, quantity: int) -> int:
    """Verringert die entnommene Menge eines Nutzers, gibt die tatsächlich abgezogene Menge zurück."""
    row = db.execute(
        "SELECT quantity FROM holdings WHERE item_id = ? AND user_id = ?", (item_id, user_id)
    ).fetchone()
    if row is None:
        return 0
    taken = min(quantity, row["quantity"])
    if taken >= row["quantity"]:
        db.execute("DELETE FROM holdings WHERE item_id = ? AND user_id = ?", (item_id, user_id))
    else:
        db.execute(
            "UPDATE holdings SET quantity = quantity - ? WHERE item_id = ? AND user_id = ?",
            (taken, item_id, user_id),
        )
    return taken


# ---------- Anmeldung ----------

LOGIN_COOKIE = "lager_login"  # state, nonce und PKCE-Geheimnis eines laufenden Anmeldeversuchs (10 Minuten)


# Nichts unter /auth darf aus einem Zwischenspeicher kommen (Browser, Cloudflare): Jede Antwort gehört zu genau
# einem Anmeldeversuch. Eine wiederverwendete Umleitung trüge state und nonce eines alten Versuchs zu Microsoft.
NO_STORE = {"Cache-Control": "no-store"}


def login_page(title: str, message: str, link: str, status: int = 200) -> HTMLResponse:
    """Kleine Seite rund um die Anmeldung; die Web-App selbst ist hier nicht geladen. Der Link startet die
    Anmeldung erst auf einen Klick, die Seite leitet nie von selbst weiter."""
    return HTMLResponse(
        '<!doctype html><html lang="de"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1"><title>Lager</title>'
        '<link rel="stylesheet" href="/css/app.css"></head><body><div class="login">'
        f'<h1>{html.escape(title)}</h1><p>{html.escape(message)}</p>'
        f'<p><a class="btn block" href="/auth/login">{html.escape(link)}</a></p></div></body></html>',
        status_code=status, headers=NO_STORE,
    )


def login_failed(message: str, status: int = 400) -> HTMLResponse:
    answer = login_page("Anmeldung nicht möglich", message, "Erneut versuchen", status)
    answer.delete_cookie(LOGIN_COOKIE, path="/auth")
    return answer


def only_preloading(request: Request) -> bool:
    """Der Browser lädt die Adresse auf Verdacht (Vorabladen beim Tippen der Adresse oder beim Berühren
    eines Links, z. B. durch Cloudflare „Speed Brain“), niemand hat sie geöffnet."""
    purpose = " ".join(request.headers.get(name, "") for name in ("sec-purpose", "purpose", "x-moz"))
    return "prefetch" in purpose.lower()


@app.get("/auth/login")
def auth_login(request: Request):
    if not oidc.configured():
        return login_failed("Die Anmeldung über Microsoft ist auf diesem Server noch nicht eingerichtet "
                            "(LAGER_TENANT_ID, LAGER_CLIENT_ID, LAGER_CLIENT_SECRET, LAGER_BASE_URL).", 503)
    if only_preloading(request):
        # Kein Anmeldeversuch auf Verdacht: Er überschriebe das Cookie eines laufenden Versuchs und schickte
        # eine zweite Anfrage zu Microsoft (AADSTS165000). Der Browser verwirft die Antwort und fragt beim
        # echten Aufruf noch einmal.
        return Response(status_code=503, headers=NO_STORE)
    login = oidc.new_login()
    answer = RedirectResponse(oidc.authorize_url(login), status_code=302, headers=NO_STORE)
    answer.set_cookie(LOGIN_COOKIE, ".".join((login["state"], login["nonce"], login["verifier"])), path="/auth",
                      httponly=True, samesite="lax", secure=oidc.secure_cookies(), max_age=600)
    return answer


@app.get("/auth/callback")
def auth_callback(request: Request, code: str = "", state: str = "", error: str = "", db=Depends(get_db)):
    if not oidc.configured():
        return login_failed("Die Anmeldung über Microsoft ist auf diesem Server noch nicht eingerichtet.", 503)
    parts = request.cookies.get(LOGIN_COOKIE, "").split(".")
    if len(parts) != 3 or not state or not secrets.compare_digest(parts[0], state):
        return login_failed("Die Anmeldung ist abgelaufen oder wurde in einem anderen Fenster begonnen.")
    if error or not code:
        return login_failed("Microsoft hat die Anmeldung abgebrochen." if error != "access_denied"
                            else "Die Anmeldung wurde abgelehnt oder abgebrochen.")
    try:
        claims = oidc.fetch_claims(code, {"state": parts[0], "nonce": parts[1], "verifier": parts[2]})
    except oidc.LoginError as problem:
        return login_failed(str(problem))
    user_id = sign_in(db, claims)
    db.execute("DELETE FROM sessions WHERE token = ?", (request.cookies.get(COOKIE, ""),))
    token = create_session(db, user_id)
    db.commit()
    answer = RedirectResponse("/", status_code=302, headers=NO_STORE)
    answer.delete_cookie(LOGIN_COOKIE, path="/auth")
    answer.set_cookie(COOKIE, token, httponly=True, samesite="lax", secure=oidc.secure_cookies(),
                      max_age=60 * 60 * 24 * SESSION_DAYS)
    return answer


@app.get("/auth/logout")
def auth_logout(request: Request, db=Depends(get_db)):
    """Beendet die Sitzung in der App. Bei Microsoft bleibt die Person angemeldet; beim nächsten Anmelden
    fragt Microsoft nach dem Konto (prompt=select_account). Die Antwort ist eine eigene kleine Seite und
    keine Umleitung nach /, denn die führte ohne Sitzung sofort wieder in die Anmeldung."""
    db.execute("DELETE FROM sessions WHERE token = ?", (request.cookies.get(COOKIE, ""),))
    db.commit()
    answer = login_page("Abgemeldet", "Die Sitzung in der App ist beendet.", "Mit Microsoft anmelden")
    answer.delete_cookie(COOKIE)
    return answer


# ---------- Gesamter Stand für die Oberfläche ----------

@app.get("/api/state")
def state(user=Depends(current_user), db=Depends(get_db)):
    perms = permissions(db, user["id"])
    held = {row[0] for row in db.execute("SELECT item_id FROM holdings WHERE user_id = ?", (user["id"],))}
    items = rows(db, "SELECT * FROM items ORDER BY name COLLATE NOCASE")
    for item in items:
        item["can_borrow"] = can_borrow(perms, item)
    # Ohne Verwaltungsbereich nur, was man ausleihen darf oder gerade selbst hat (zum Zurückgeben)
    if not perms["areas"]:
        items = [item for item in items if item["can_borrow"] or item["id"] in held]
    me = dict(user)
    me["areas"] = sorted(perms["areas"])
    me["rooms"] = None if perms["rooms"] is None else sorted(perms["rooms"])
    me["categories"] = None if perms["categories"] is None else sorted(perms["categories"])
    data = {
        "me": me,
        "rooms": rows(db, "SELECT * FROM rooms ORDER BY name COLLATE NOCASE"),
        "walls": rows(db, "SELECT * FROM walls ORDER BY id"),
        "shelves": rows(db, "SELECT * FROM shelves ORDER BY name COLLATE NOCASE"),
        "boxes": rows(db, "SELECT * FROM boxes ORDER BY shelf_id, level, slot"),
        "categories": rows(db, "SELECT * FROM categories ORDER BY name COLLATE NOCASE"),
        "items": items,
        "holdings": rows(
            db,
            "SELECT h.item_id, h.user_id, h.quantity, u.name AS user_name "
            "FROM holdings h JOIN users u ON u.id = h.user_id ORDER BY u.name",
        ),
        "wishlist": rows(
            db, "SELECT item_id, quantity, picked FROM wishlist WHERE user_id = ?", (user["id"],)
        ),
        "users": [],
        "teams": [],
        "reports": [],
    }
    # Personenliste auch für „Entnommen“, damit dort Gegenstände zugewiesen werden können
    if perms["areas"] & {"nutzer", "entnommen"}:
        data["users"] = rows(db, "SELECT id, name, email, role FROM users ORDER BY name COLLATE NOCASE")
    if "nutzer" in perms["areas"]:
        for entry in data["users"]:
            entry["team_ids"] = [row[0] for row in db.execute("SELECT team_id FROM team_members WHERE user_id = ?", (entry["id"],))]
        data["teams"] = rows(db, "SELECT * FROM teams ORDER BY name COLLATE NOCASE")
        for team in data["teams"]:
            def links(sql):
                return [row[0] for row in db.execute(sql, (team["id"],))]
            team["areas"] = links("SELECT area FROM team_areas WHERE team_id = ?")
            team["room_ids"] = links("SELECT room_id FROM team_rooms WHERE team_id = ?")
            team["category_ids"] = links("SELECT category_id FROM team_categories WHERE team_id = ?")
            team["member_ids"] = links("SELECT user_id FROM team_members WHERE team_id = ?")
    if "meldungen" in perms["areas"]:
        data["reports"] = rows(
            db,
            "SELECT r.id, r.item_id, r.user_id, r.quantity, r.note, r.created_at, u.name AS user_name "
            "FROM reports r JOIN users u ON u.id = r.user_id ORDER BY r.created_at DESC",
        )
    return data


# ---------- Merkliste und Entnahme ----------

class QuantityIn(BaseModel):
    quantity: int = Field(ge=0, le=100000)


class PickIn(BaseModel):
    quantity: Optional[int] = Field(default=None, ge=1, le=100000)


class Line(BaseModel):
    item_id: int
    quantity: int = Field(ge=0, le=100000)
    # Nur bei Artikeln mit „nur zuweisen“: je Stück die Person, die es bekommt
    user_ids: Optional[List[int]] = Field(default=None, max_length=1000)


class LinesIn(BaseModel):
    items: List[Line]


@app.put("/api/wishlist/{item_id}")
def set_wish(item_id: int, body: QuantityIn, user=Depends(current_user), db=Depends(get_db)):
    """Merkliste: Menge setzen, 0 entfernt den Eintrag. Reserviert nichts."""
    item = get_item(db, item_id)
    if body.quantity == 0:
        db.execute("DELETE FROM wishlist WHERE user_id = ? AND item_id = ?", (user["id"], item_id))
    else:
        check_borrow(db, user, item)
        # Höchstens so viel vormerken, wie gerade verfügbar ist. Eine bestehende höhere Menge darf bleiben oder sinken.
        free = available(db, item)
        wish = db.execute("SELECT quantity FROM wishlist WHERE user_id = ? AND item_id = ?", (user["id"], item_id)).fetchone()
        if body.quantity > free and body.quantity > (wish["quantity"] if wish else 0):
            raise HTTPException(409, f"Von „{item['name']}“ sind nur {free} verfügbar" if free else f"„{item['name']}“ ist zurzeit nicht verfügbar")
        db.execute(
            "INSERT INTO wishlist (user_id, item_id, quantity) VALUES (?, ?, ?) "
            "ON CONFLICT (user_id, item_id) DO UPDATE SET quantity = excluded.quantity",
            (user["id"], item_id, body.quantity),
        )
    db.commit()
    return {"ok": True}


@app.post("/api/wishlist/{item_id}/pick")
def pick(item_id: int, body: PickIn, user=Depends(current_user), db=Depends(get_db)):
    """Im Lager: Menge als eingesammelt abhaken (quantity) oder Haken zurücknehmen (null)."""
    item = get_item(db, item_id)
    if body.quantity is None:
        db.execute(
            "UPDATE wishlist SET picked = NULL WHERE user_id = ? AND item_id = ?", (user["id"], item_id)
        )
    else:
        check_borrow(db, user, item)
        if body.quantity > available(db, item):
            raise HTTPException(409, f"Von „{item['name']}“ sind nur noch {available(db, item)} verfügbar")
        db.execute(
            "INSERT INTO wishlist (user_id, item_id, quantity, picked) VALUES (?, ?, ?, ?) "
            "ON CONFLICT (user_id, item_id) DO UPDATE SET picked = excluded.picked",
            (user["id"], item_id, body.quantity, body.quantity),
        )
    db.commit()
    return {"ok": True}


@app.post("/api/checkout")
def checkout(body: LinesIn, user=Depends(current_user), db=Depends(get_db)):
    """Entnahme abschließen: normale Gegenstände gehen an den Nutzer, Verbrauch wird abgebucht.
    Artikel mit „nur zuweisen“ gehen Stück für Stück an die in user_ids genannten Personen."""
    notes = []
    perms = permissions(db, user["id"])
    for line in body.items:
        item = db.execute("SELECT * FROM items WHERE id = ?", (line.item_id,)).fetchone()
        if item is None:
            continue
        if not can_borrow(perms, item):
            notes.append(f"{item['name']}: " + ("kann nur zugewiesen werden" if item["assign_only"] else "keine Freigabe für dein Team"))
            db.execute("DELETE FROM wishlist WHERE user_id = ? AND item_id = ?", (user["id"], item["id"]))
            continue
        quantity = min(line.quantity, available(db, item))
        if item["assign_only"]:
            people = line.user_ids or []
            if len(people) != line.quantity or len(existing_ids(db, "users", people)) != len(set(people)):
                # Ohne vollständige Angabe nichts buchen, der Eintrag bleibt auf der Merkliste
                notes.append(f"{item['name']}: es fehlt, wem die Stücke zugewiesen werden")
                continue
            for person_id in people[:quantity]:
                book_out(db, item, person_id, 1)
        else:
            book_out(db, item, user["id"], quantity)
        if quantity < line.quantity:
            notes.append(f"{item['name']}: nur {quantity} von {line.quantity} verfügbar")
        db.execute("DELETE FROM wishlist WHERE user_id = ? AND item_id = ?", (user["id"], item["id"]))
    db.commit()
    return {"notes": notes}


@app.post("/api/return")
def give_back(body: LinesIn, user=Depends(current_user), db=Depends(get_db)):
    """Rückgabe: Gegenstände sind danach wieder verfügbar.

    Bei Verbrauchsmaterial geht die angegebene Menge zurück in den Vorrat,
    der Rest der Entnahme gilt als verbraucht.
    """
    for line in body.items:
        item = db.execute("SELECT * FROM items WHERE id = ?", (line.item_id,)).fetchone()
        if item is not None:
            book_in(db, item, user["id"], line.quantity)
    db.commit()
    return {"ok": True}


# ---------- Verwaltung: Gegenstände Personen zuweisen und zurücknehmen ----------

class AssignIn(BaseModel):
    item_id: int
    user_id: int
    quantity: int = Field(ge=1, le=100000)


def get_user(db, user_id: int):
    user = db.execute("SELECT id, name FROM users WHERE id = ?", (user_id,)).fetchone()
    if user is None:
        raise HTTPException(404, "Person nicht gefunden")
    return user


@app.post("/api/assign")
def assign(body: AssignIn, admin=Depends(require_area("entnommen")), db=Depends(get_db)):
    """Wie eine Entnahme, nur von der Verwaltung für eine andere Person gebucht (z. B. Hardware).
    Team-Freigaben der Person gelten hier nicht; sie sieht den Gegenstand danach unter „Bei mir“."""
    item = get_item(db, body.item_id)
    person = get_user(db, body.user_id)
    free = available(db, item)
    if body.quantity > free:
        raise HTTPException(409, f"Von „{item['name']}“ sind nur noch {free} verfügbar" if free else f"„{item['name']}“ ist zurzeit nicht verfügbar")
    book_out(db, item, person["id"], body.quantity)
    db.commit()
    return {"ok": True}


@app.post("/api/assign/return")
def take_back(body: AssignIn, admin=Depends(require_area("entnommen")), db=Depends(get_db)):
    """Rücknahme durch die Verwaltung, gebucht wie eine Rückgabe der Person."""
    item = get_item(db, body.item_id)
    person = get_user(db, body.user_id)
    if not held_by(db, item["id"], person["id"]):
        raise HTTPException(409, f"{person['name']} hat „{item['name']}“ nicht")
    book_in(db, item, person["id"], body.quantity)
    db.commit()
    return {"ok": True}


# ---------- Schadensmeldungen ----------

class ReportIn(BaseModel):
    item_id: int
    quantity: int = Field(ge=1, le=100000)
    note: str = Field(default="", max_length=500)


class ResolveIn(BaseModel):
    action: Literal["remove", "dismiss"]


@app.post("/api/reports")
def create_report(body: ReportIn, user=Depends(current_user), db=Depends(get_db)):
    item = get_item(db, body.item_id)
    if not held_by(db, item["id"], user["id"]):
        check_borrow(db, user, item)
    # Bei Verbrauchsmaterial zählt auch, was der Melder selbst noch bei sich hat
    limit = item["quantity"] + (held_by(db, item["id"], user["id"]) if item["kind"] == "consumable" else 0)
    quantity = max(1, min(body.quantity, limit))
    db.execute(
        "INSERT INTO reports (item_id, user_id, quantity, note) VALUES (?, ?, ?, ?)",
        (item["id"], user["id"], quantity, body.note.strip()),
    )
    db.commit()
    return {"ok": True}


@app.post("/api/reports/{report_id}/resolve")
def resolve_report(report_id: int, body: ResolveIn, admin=Depends(require_area("meldungen")), db=Depends(get_db)):
    report = db.execute("SELECT * FROM reports WHERE id = ?", (report_id,)).fetchone()
    if report is None:
        raise HTTPException(404, "Meldung nicht gefunden")
    if body.action == "remove":
        item = get_item(db, report["item_id"])
        if item["kind"] == "consumable":
            # Defektes Material liegt entweder noch beim Melder oder im Vorrat
            from_holder = reduce_holding(db, item["id"], report["user_id"], report["quantity"])
            quantity = min(report["quantity"] - from_holder, item["quantity"])
        else:
            quantity = min(report["quantity"], item["quantity"])
        remaining = item["quantity"] - quantity
        if item["kind"] == "normal":
            # Zuerst beim Melder abziehen, dann notfalls bei anderen, bis der Bestand wieder stimmt
            reduce_holding(db, item["id"], report["user_id"], quantity)
            for holding in rows(db, "SELECT user_id, quantity FROM holdings WHERE item_id = ?", (item["id"],)):
                over = lent(db, item["id"]) - remaining
                if over <= 0:
                    break
                reduce_holding(db, item["id"], holding["user_id"], over)
        if remaining == 0 and item["kind"] == "normal":
            delete_item_row(db, item)
        else:
            db.execute("UPDATE items SET quantity = ? WHERE id = ?", (remaining, item["id"]))
    db.execute("DELETE FROM reports WHERE id = ?", (report_id,))
    db.commit()
    return {"ok": True}


# ---------- Verwaltung: Artikel ----------

class ItemIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=1000)
    sku: str = Field(default="", max_length=60)
    unit: str = Field(default="Stück", max_length=30)
    kind: Literal["normal", "consumable"]
    quantity: int = Field(ge=0, le=100000)
    min_stock: int = Field(default=0, ge=0, le=100000)
    assign_only: bool = False
    box_id: Optional[int] = None
    category_id: Optional[int] = None
    room_id: Optional[int] = None


class BoxIn(BaseModel):
    box_id: Optional[int] = None


def check_box(db, box_id):
    if box_id is not None and db.execute("SELECT 1 FROM boxes WHERE id = ?", (box_id,)).fetchone() is None:
        raise HTTPException(400, "Kiste nicht gefunden")


def check_category(db, category_id):
    if category_id is not None and db.execute("SELECT 1 FROM categories WHERE id = ?", (category_id,)).fetchone() is None:
        raise HTTPException(400, "Kategorie nicht gefunden")


def delete_item_row(db, item):
    if item["photo"]:
        (UPLOAD_DIR / item["photo"]).unlink(missing_ok=True)
    db.execute("DELETE FROM items WHERE id = ?", (item["id"],))


def item_room(db, body: ItemIn) -> int:
    """Liegt der Artikel in einer Kiste, bestimmt die Kiste den Raum."""
    check_box(db, body.box_id)
    check_category(db, body.category_id)
    if body.box_id is not None:
        return box_room(db, body.box_id)
    if body.room_id is not None:
        check_room(db, body.room_id)
        return body.room_id
    return first_room(db)


def item_values(db, body: ItemIn):
    min_stock = body.min_stock if body.kind == "consumable" else 0
    return (body.name.strip(), body.description.strip(), body.sku.strip(), body.unit.strip() or "Stück",
            body.kind, body.quantity, min_stock, int(body.assign_only), body.box_id, body.category_id, item_room(db, body))


@app.post("/api/items")
def create_item(body: ItemIn, admin=Depends(require_area("artikel")), db=Depends(get_db)):
    item_id = db.execute(
        "INSERT INTO items (name, description, sku, unit, kind, quantity, min_stock, assign_only, box_id, category_id, room_id) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        item_values(db, body),
    ).lastrowid
    db.commit()
    return {"id": item_id}


@app.put("/api/items/{item_id}")
def update_item(item_id: int, body: ItemIn, admin=Depends(require_area("artikel")), db=Depends(get_db)):
    item = get_item(db, item_id)
    out = lent(db, item_id)
    if body.kind != item["kind"] and out:
        raise HTTPException(409, "Der Artikel ist noch entnommen. Der Typ lässt sich erst nach der Rückgabe ändern.")
    if body.kind == "normal" and body.quantity < out:
        raise HTTPException(409, f"Menge zu klein: {out} Stück sind gerade entnommen")
    db.execute(
        "UPDATE items SET name = ?, description = ?, sku = ?, unit = ?, kind = ?, quantity = ?, "
        "min_stock = ?, assign_only = ?, box_id = ?, category_id = ?, room_id = ? WHERE id = ?",
        item_values(db, body) + (item["id"],),
    )
    if body.assign_only:
        # Nicht mehr ausleihbar: offene Vormerkungen entfallen
        db.execute("DELETE FROM wishlist WHERE item_id = ?", (item["id"],))
    db.commit()
    return {"id": item_id}


@app.put("/api/items/{item_id}/box")
def move_item(item_id: int, body: BoxIn, admin=Depends(require_area("artikel", "lager")), db=Depends(get_db)):
    get_item(db, item_id)
    check_box(db, body.box_id)
    db.execute("UPDATE items SET box_id = ? WHERE id = ?", (body.box_id, item_id))
    if body.box_id is not None:
        db.execute("UPDATE items SET room_id = ? WHERE id = ?", (box_room(db, body.box_id), item_id))
    db.commit()
    return {"ok": True}


@app.delete("/api/items/{item_id}")
def delete_item(item_id: int, admin=Depends(require_area("artikel")), db=Depends(get_db)):
    delete_item_row(db, get_item(db, item_id))
    db.commit()
    return {"ok": True}


PHOTO_TYPES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}


@app.put("/api/items/{item_id}/photo")
async def upload_photo(item_id: int, request: Request, admin=Depends(require_area("artikel")), db=Depends(get_db)):
    item = get_item(db, item_id)
    extension = PHOTO_TYPES.get(request.headers.get("content-type", "").split(";")[0])
    if extension is None:
        raise HTTPException(400, "Bitte ein Foto als JPG, PNG oder WebP hochladen")
    data = await request.body()
    if len(data) > 5 * 1024 * 1024:
        raise HTTPException(400, "Das Foto ist größer als 5 MB")
    if item["photo"]:
        (UPLOAD_DIR / item["photo"]).unlink(missing_ok=True)
    filename = f"{item_id}-{secrets.token_hex(4)}.{extension}"
    (UPLOAD_DIR / filename).write_bytes(data)
    db.execute("UPDATE items SET photo = ? WHERE id = ?", (filename, item_id))
    db.commit()
    return {"photo": filename}


CSV_COLUMNS = "name;beschreibung;sku;einheit;typ;menge;mindestbestand;kiste;kategorie;raum"


@app.post("/api/items/import")
async def import_items(request: Request, admin=Depends(require_area("artikel")), db=Depends(get_db)):
    """CSV-Import. Spalten siehe CSV_COLUMNS, Trennzeichen Semikolon oder Komma."""
    text = (await request.body()).decode("utf-8-sig", errors="replace")
    first_line = text.splitlines()[0] if text.strip() else ""
    reader = csv.DictReader(io.StringIO(text), delimiter=";" if ";" in first_line else ",")
    labels = {
        f"{b['name']}-{b['level']}-{b['slot']}".lower(): b["id"]
        for b in rows(db, "SELECT b.id, b.level, b.slot, s.name FROM boxes b JOIN shelves s ON s.id = b.shelf_id")
    }
    rooms = {r["name"].lower(): r["id"] for r in rows(db, "SELECT id, name FROM rooms")}
    default_room = first_room(db)
    created, errors = 0, []
    for number, raw in enumerate(reader, start=2):
        row = {(k or "").strip().lower(): (v or "").strip() for k, v in raw.items()}
        name = row.get("name", "")
        if not name:
            errors.append(f"Zeile {number}: Name fehlt")
            continue
        try:
            quantity = int(row.get("menge") or 1)
            min_stock = int(row.get("mindestbestand") or 0)
            if quantity < 0 or min_stock < 0:
                raise ValueError
        except ValueError:
            errors.append(f"Zeile {number}: Menge oder Mindestbestand ist keine Zahl")
            continue
        kind = "consumable" if row.get("typ", "").lower().startswith("verbrauch") else "normal"
        box_label = row.get("kiste", "").lower()
        box_id = labels.get(box_label)
        if box_label and box_id is None:
            errors.append(f"Zeile {number}: Kiste „{row['kiste']}“ gibt es nicht, „{name}“ wurde ohne Kiste angelegt")
        category = row.get("kategorie", "")[:60]
        category_id = category_by_name(db, category) if category else None
        room_name = row.get("raum", "")
        room_id = rooms.get(room_name.lower(), default_room)
        if room_name and room_name.lower() not in rooms:
            errors.append(f"Zeile {number}: Raum „{room_name}“ gibt es nicht, „{name}“ kam in den ersten Raum")
        if box_id is not None:
            room_id = box_room(db, box_id)
        db.execute(
            "INSERT INTO items (name, description, sku, unit, kind, quantity, min_stock, box_id, category_id, room_id) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (name, row.get("beschreibung", ""), row.get("sku", ""), row.get("einheit") or "Stück",
             kind, quantity, min_stock if kind == "consumable" else 0, box_id, category_id, room_id),
        )
        created += 1
    db.commit()
    return {"created": created, "errors": errors}


# ---------- Verwaltung: Kategorien ----------

class CategoryIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)


def category_by_name(db, name: str) -> int:
    """Sucht eine Kategorie ohne Rücksicht auf Groß- und Kleinschreibung und legt sie bei Bedarf an."""
    found = db.execute("SELECT id FROM categories WHERE name = ?", (name,)).fetchone()
    return found["id"] if found else db.execute("INSERT INTO categories (name) VALUES (?)", (name,)).lastrowid


@app.post("/api/categories")
def create_category(body: CategoryIn, admin=Depends(require_area("artikel")), db=Depends(get_db)):
    try:
        category_id = db.execute("INSERT INTO categories (name) VALUES (?)", (body.name.strip(),)).lastrowid
    except sqlite3.IntegrityError:
        raise HTTPException(409, f"Die Kategorie „{body.name.strip()}“ gibt es schon")
    db.commit()
    return {"id": category_id}


@app.put("/api/categories/{category_id}")
def rename_category(category_id: int, body: CategoryIn, admin=Depends(require_area("artikel")), db=Depends(get_db)):
    check_category(db, category_id)
    try:
        db.execute("UPDATE categories SET name = ? WHERE id = ?", (body.name.strip(), category_id))
    except sqlite3.IntegrityError:
        raise HTTPException(409, f"Die Kategorie „{body.name.strip()}“ gibt es schon")
    db.commit()
    return {"id": category_id}


@app.delete("/api/categories/{category_id}")
def delete_category(category_id: int, admin=Depends(require_area("artikel")), db=Depends(get_db)):
    """Die Artikel bleiben erhalten und stehen danach ohne Kategorie im Katalog."""
    check_category(db, category_id)
    db.execute("DELETE FROM categories WHERE id = ?", (category_id,))
    db.commit()
    return {"ok": True}


# ---------- Verwaltung: Raum und Regale ----------

class RoomIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    width: float = Field(ge=2, le=100)
    depth: float = Field(ge=2, le=100)


class ShelfIn(BaseModel):
    name: str = Field(min_length=1, max_length=20)
    x: float
    z: float
    rotation: float = 0
    width: float = Field(default=2.0, ge=0.5, le=8)
    levels: List[int] = Field(min_length=1, max_length=8)  # Kisten pro Reihe, von unten nach oben
    room_id: Optional[int] = None  # nur beim Anlegen, Regale wechseln den Raum nicht


class WallIn(BaseModel):
    room_id: int
    x1: float
    z1: float
    x2: float
    z2: float
    transparent: bool = False


def check_levels(levels):
    if any(count < 1 or count > 20 for count in levels):
        raise HTTPException(400, "Jede Reihe braucht 1 bis 20 Kisten")


def box_in_use(db, shelf, box):
    used = db.execute("SELECT name FROM items WHERE box_id = ?", (box["id"],)).fetchone()
    if used:
        raise HTTPException(
            409,
            f"Kiste {shelf['name']}-{box['level']}-{box['slot']} enthält noch „{used['name']}“. "
            "Bitte zuerst den Inhalt umlagern.",
        )


@app.post("/api/rooms")
def create_room(body: RoomIn, admin=Depends(require_area("lager")), db=Depends(get_db)):
    try:
        room_id = db.execute(
            "INSERT INTO rooms (name, width, depth) VALUES (?, ?, ?)", (body.name.strip(), body.width, body.depth)
        ).lastrowid
    except sqlite3.IntegrityError:
        raise HTTPException(409, f"Einen Raum „{body.name.strip()}“ gibt es schon")
    db.commit()
    return {"id": room_id}


@app.put("/api/rooms/{room_id}")
def update_room(room_id: int, body: RoomIn, admin=Depends(require_area("lager")), db=Depends(get_db)):
    check_room(db, room_id)
    try:
        db.execute(
            "UPDATE rooms SET name = ?, width = ?, depth = ? WHERE id = ?",
            (body.name.strip(), body.width, body.depth, room_id),
        )
    except sqlite3.IntegrityError:
        raise HTTPException(409, f"Einen Raum „{body.name.strip()}“ gibt es schon")
    db.commit()
    return {"id": room_id}


@app.delete("/api/rooms/{room_id}")
def delete_room(room_id: int, admin=Depends(require_area("lager")), db=Depends(get_db)):
    """Regale, Kisten und Wände gehen mit. Artikel müssen vorher in einen anderen Raum."""
    check_room(db, room_id)
    if db.execute("SELECT COUNT(*) FROM rooms").fetchone()[0] == 1:
        raise HTTPException(409, "Der letzte Raum lässt sich nicht löschen")
    used = db.execute("SELECT COUNT(*) FROM items WHERE room_id = ?", (room_id,)).fetchone()[0]
    if used:
        raise HTTPException(
            409, f"In diesem Raum {'ist noch 1 Artikel' if used == 1 else f'sind noch {used} Artikel'}. Bitte zuerst in einen anderen Raum verschieben."
        )
    db.execute("DELETE FROM rooms WHERE id = ?", (room_id,))
    db.commit()
    return {"ok": True}


def wall_values(db, body: WallIn):
    check_room(db, body.room_id)
    if (body.x1, body.z1) == (body.x2, body.z2):
        raise HTTPException(400, "Anfang und Ende der Wand sind gleich")
    return (body.room_id, body.x1, body.z1, body.x2, body.z2, int(body.transparent))


@app.post("/api/walls")
def create_wall(body: WallIn, admin=Depends(require_area("lager")), db=Depends(get_db)):
    wall_id = db.execute(
        "INSERT INTO walls (room_id, x1, z1, x2, z2, transparent) VALUES (?, ?, ?, ?, ?, ?)", wall_values(db, body)
    ).lastrowid
    db.commit()
    return {"id": wall_id}


@app.put("/api/walls/{wall_id}")
def update_wall(wall_id: int, body: WallIn, admin=Depends(require_area("lager")), db=Depends(get_db)):
    if db.execute("SELECT 1 FROM walls WHERE id = ?", (wall_id,)).fetchone() is None:
        raise HTTPException(404, "Wand nicht gefunden")
    db.execute(
        "UPDATE walls SET room_id = ?, x1 = ?, z1 = ?, x2 = ?, z2 = ?, transparent = ? WHERE id = ?",
        wall_values(db, body) + (wall_id,),
    )
    db.commit()
    return {"id": wall_id}


@app.delete("/api/walls/{wall_id}")
def delete_wall(wall_id: int, admin=Depends(require_area("lager")), db=Depends(get_db)):
    db.execute("DELETE FROM walls WHERE id = ?", (wall_id,))
    db.commit()
    return {"ok": True}


# Regale als gedrehte Rechtecke im Grundriss; dieselbe Prüfung macht der Raum-Editor in static/js/layout.js
SHELF_DEPTH = 0.6
PLACE_EPS = 0.005  # Regale dürfen sich berühren


def shelf_corners(x, z, rotation, width):
    angle = math.radians(rotation)
    cos, sin = math.cos(angle), math.sin(angle)
    half_width, half_depth = width / 2, SHELF_DEPTH / 2
    return [(x + u * cos - v * sin, z + u * sin + v * cos)
            for u, v in ((-half_width, -half_depth), (half_width, -half_depth), (half_width, half_depth), (-half_width, half_depth))]


def shelves_overlap(a, b):
    # Trennachsen-Test: a und b sind (x, z, rotation, width)
    corners_a, corners_b = shelf_corners(*a), shelf_corners(*b)
    for shelf in (a, b):
        angle = math.radians(shelf[2])
        for ax, az in ((math.cos(angle), math.sin(angle)), (-math.sin(angle), math.cos(angle))):
            on_a = [px * ax + pz * az for px, pz in corners_a]
            on_b = [px * ax + pz * az for px, pz in corners_b]
            if max(on_a) <= min(on_b) + PLACE_EPS or max(on_b) <= min(on_a) + PLACE_EPS:
                return False
    return True


def check_shelf_place(db, room_id, shelf_id, x, z, rotation, width):
    room = db.execute("SELECT width, depth FROM rooms WHERE id = ?", (room_id,)).fetchone()
    place = (x, z, rotation, width)
    for px, pz in shelf_corners(*place):
        if px < -PLACE_EPS or pz < -PLACE_EPS or px > room["width"] + PLACE_EPS or pz > room["depth"] + PLACE_EPS:
            raise HTTPException(400, "Das Regal ragt über den Raum hinaus. Die Position wurde nicht gespeichert.")
    for other in rows(db, "SELECT * FROM shelves WHERE room_id = ? AND id IS NOT ?", (room_id, shelf_id)):
        if shelves_overlap(place, (other["x"], other["z"], other["rotation"], other["width"])):
            raise HTTPException(400, f"Das Regal überlappt mit Regal {other['name']}. Die Position wurde nicht gespeichert.")


@app.post("/api/shelves")
def create_shelf(body: ShelfIn, admin=Depends(require_area("lager")), db=Depends(get_db)):
    check_levels(body.levels)
    room_id = body.room_id if body.room_id is not None else first_room(db)
    check_room(db, room_id)
    check_shelf_place(db, room_id, None, body.x, body.z, body.rotation % 360, round(body.width, 2))
    try:
        shelf_id = db.execute(
            "INSERT INTO shelves (name, x, z, rotation, room_id, width) VALUES (?, ?, ?, ?, ?, ?)",
            (body.name.strip(), body.x, body.z, body.rotation % 360, room_id, round(body.width, 2)),
        ).lastrowid
    except sqlite3.IntegrityError:
        raise HTTPException(409, f"Ein Regal mit dem Namen „{body.name}“ gibt es schon")
    for level, count in enumerate(body.levels, start=1):
        for slot in range(1, count + 1):
            db.execute("INSERT INTO boxes (shelf_id, level, slot) VALUES (?, ?, ?)", (shelf_id, level, slot))
    db.commit()
    return {"id": shelf_id}


@app.put("/api/shelves/{shelf_id}")
def update_shelf(shelf_id: int, body: ShelfIn, admin=Depends(require_area("lager")), db=Depends(get_db)):
    shelf = db.execute("SELECT * FROM shelves WHERE id = ?", (shelf_id,)).fetchone()
    if shelf is None:
        raise HTTPException(404, "Regal nicht gefunden")
    check_levels(body.levels)
    # Lage nur prüfen, wenn sie sich ändert: Regale, die in älteren Daten schon ungültig stehen, bleiben bearbeitbar
    place = (body.x, body.z, body.rotation % 360, round(body.width, 2))
    if place != (shelf["x"], shelf["z"], shelf["rotation"], shelf["width"]):
        check_shelf_place(db, shelf["room_id"], shelf_id, *place)
    # Weggefallene Reihen oben, dann überzählige Kisten rechts in jeder Reihe; nur wenn sie leer sind
    for box in rows(db, "SELECT id, level, slot FROM boxes WHERE shelf_id = ? AND level > ?", (shelf_id, len(body.levels))):
        box_in_use(db, shelf, box)
        db.execute("DELETE FROM boxes WHERE id = ?", (box["id"],))
    for level, count in enumerate(body.levels, start=1):
        existing = rows(db, "SELECT id, level, slot FROM boxes WHERE shelf_id = ? AND level = ? ORDER BY slot", (shelf_id, level))
        for box in existing[count:]:
            box_in_use(db, shelf, box)
            db.execute("DELETE FROM boxes WHERE id = ?", (box["id"],))
        for slot in range(len(existing) + 1, count + 1):
            db.execute("INSERT INTO boxes (shelf_id, level, slot) VALUES (?, ?, ?)", (shelf_id, level, slot))
    try:
        db.execute(
            "UPDATE shelves SET name = ?, x = ?, z = ?, rotation = ?, width = ? WHERE id = ?",
            (body.name.strip(), body.x, body.z, body.rotation % 360, round(body.width, 2), shelf_id),
        )
    except sqlite3.IntegrityError:
        raise HTTPException(409, f"Ein Regal mit dem Namen „{body.name}“ gibt es schon")
    db.commit()
    return {"id": shelf_id}


@app.delete("/api/shelves/{shelf_id}")
def delete_shelf(shelf_id: int, admin=Depends(require_area("lager")), db=Depends(get_db)):
    used = db.execute(
        "SELECT COUNT(*) FROM items i JOIN boxes b ON b.id = i.box_id WHERE b.shelf_id = ?", (shelf_id,)
    ).fetchone()[0]
    if used:
        raise HTTPException(409, f"In diesem Regal liegen noch {used} Artikel. Bitte zuerst umlagern.")
    db.execute("DELETE FROM shelves WHERE id = ?", (shelf_id,))
    db.commit()
    return {"ok": True}


# ---------- Verwaltung: Nutzer ----------

# Personen entstehen bei der ersten Anmeldung über Microsoft und werden hier nicht bearbeitet;
# die Liste kommt mit GET /api/state. Verwaltet werden nur die Teams.

def ensure_user_admin(db):
    """Damit sich niemand aussperrt: mindestens eine Person muss Personen und Teams verwalten dürfen,
    über ein Team oder als Administrator aus Entra ID."""
    left = db.execute(
        "SELECT (SELECT COUNT(*) FROM team_members m JOIN team_areas a ON a.team_id = m.team_id WHERE a.area = 'nutzer')"
        " + (SELECT COUNT(*) FROM users WHERE role = 'admin')"
    ).fetchone()[0]
    if not left:
        raise HTTPException(409, "Mindestens eine Person muss in einem Team mit dem Recht „Personen und Teams“ bleiben")


def existing_ids(db, table, ids):
    if not ids:
        return []
    return [row[0] for row in db.execute(f"SELECT id FROM {table} WHERE id IN ({','.join('?' * len(ids))})", ids)]


class TeamIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    areas: List[Literal[AREAS]] = []
    all_rooms: bool = False
    room_ids: List[int] = []
    all_categories: bool = False
    category_ids: List[int] = []
    member_ids: List[int] = []


def save_team(db, team_id, body: TeamIn):
    db.execute("UPDATE teams SET all_rooms = ?, all_categories = ? WHERE id = ?",
               (int(body.all_rooms), int(body.all_categories), team_id))
    for table in ("team_areas", "team_rooms", "team_categories", "team_members"):
        db.execute(f"DELETE FROM {table} WHERE team_id = ?", (team_id,))
    db.executemany("INSERT INTO team_areas (team_id, area) VALUES (?, ?)", [(team_id, area) for area in set(body.areas)])
    if not body.all_rooms:
        db.executemany("INSERT INTO team_rooms (team_id, room_id) VALUES (?, ?)",
                       [(team_id, room_id) for room_id in existing_ids(db, "rooms", body.room_ids)])
    if not body.all_categories:
        db.executemany("INSERT INTO team_categories (team_id, category_id) VALUES (?, ?)",
                       [(team_id, category_id) for category_id in existing_ids(db, "categories", body.category_ids)])
    db.executemany("INSERT INTO team_members (team_id, user_id) VALUES (?, ?)",
                   [(team_id, user_id) for user_id in existing_ids(db, "users", body.member_ids)])
    ensure_user_admin(db)


@app.post("/api/teams")
def create_team(body: TeamIn, admin=Depends(require_area("nutzer")), db=Depends(get_db)):
    try:
        team_id = db.execute("INSERT INTO teams (name) VALUES (?)", (body.name.strip(),)).lastrowid
    except sqlite3.IntegrityError:
        raise HTTPException(409, f"Ein Team „{body.name.strip()}“ gibt es schon")
    save_team(db, team_id, body)
    db.commit()
    return {"id": team_id}


@app.put("/api/teams/{team_id}")
def update_team(team_id: int, body: TeamIn, admin=Depends(require_area("nutzer")), db=Depends(get_db)):
    if db.execute("SELECT 1 FROM teams WHERE id = ?", (team_id,)).fetchone() is None:
        raise HTTPException(404, "Team nicht gefunden")
    try:
        db.execute("UPDATE teams SET name = ? WHERE id = ?", (body.name.strip(), team_id))
    except sqlite3.IntegrityError:
        raise HTTPException(409, f"Ein Team „{body.name.strip()}“ gibt es schon")
    save_team(db, team_id, body)
    db.commit()
    return {"id": team_id}


@app.delete("/api/teams/{team_id}")
def delete_team(team_id: int, admin=Depends(require_area("nutzer")), db=Depends(get_db)):
    db.execute("DELETE FROM teams WHERE id = ?", (team_id,))
    ensure_user_admin(db)
    db.commit()
    return {"ok": True}


# ---------- Fotos und Web-App ----------

@app.get("/uploads/{name}")
def upload(name: str, user=Depends(current_user)):
    """Fotos nur für angemeldete Personen."""
    path = UPLOAD_DIR / name
    if path.parent != UPLOAD_DIR or not path.is_file():
        raise HTTPException(404, "Foto nicht gefunden")
    return FileResponse(path, headers={"Cache-Control": "private, no-cache"})


@app.get("/")
@app.get("/index.html")
def web_app(request: Request, db=Depends(get_db)):
    """Die Seite der Web-App gibt es nur mit Sitzung. Ohne Sitzung beginnt hier die Anmeldung, und zwar
    genau einmal je Seitenaufruf: Der Server leitet um, bevor irgendein Skript läuft."""
    if session_user(db, request.cookies.get(COOKIE)) is None:
        return RedirectResponse("/auth/login", status_code=302, headers=NO_STORE)
    return FileResponse(BASE_DIR / "static" / "index.html")


app.mount("/", StaticFiles(directory=BASE_DIR / "static", html=True), name="static")
