"""Anmeldung für den Prototyp: Benutzername, Passwort und Sitzungs-Cookie.

Dieses Modul ist bewusst klein gehalten. Für den Umbau auf die Microsoft-
Anmeldung wird nur der Login-Weg ersetzt; current_user(), permissions() und
require_area() bleiben die Schnittstelle für den Rest der App.
"""
import hashlib
import hmac
import secrets
from typing import Optional

from fastapi import Cookie, Depends, HTTPException

from .db import AREAS, get_db

COOKIE = "lager_sid"


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 200_000)
    return f"{salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        salt_hex, digest_hex = stored.split("$")
    except ValueError:
        return False
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt_hex), 200_000)
    return hmac.compare_digest(digest.hex(), digest_hex)


def create_session(db, user_id: int) -> str:
    token = secrets.token_urlsafe(32)
    db.execute("INSERT INTO sessions (token, user_id) VALUES (?, ?)", (token, user_id))
    return token


def current_user(lager_sid: Optional[str] = Cookie(None), db=Depends(get_db)):
    user = None
    if lager_sid:
        user = db.execute(
            "SELECT u.id, u.name, u.username FROM sessions s "
            "JOIN users u ON u.id = s.user_id WHERE s.token = ?",
            (lager_sid,),
        ).fetchone()
    if user is None:
        raise HTTPException(401, "Nicht angemeldet")
    return user


def permissions(db, user_id: int) -> dict:
    """Rechte aus allen Teams zusammen. rooms/categories = None heißt: alle."""
    teams = db.execute(
        "SELECT t.id, t.all_rooms, t.all_categories FROM teams t "
        "JOIN team_members m ON m.team_id = t.id WHERE m.user_id = ?",
        (user_id,),
    ).fetchall()
    ids = [team["id"] for team in teams]
    marks = ",".join("?" * len(ids))

    def collect(sql):
        return {row[0] for row in db.execute(sql.format(marks), ids)} if ids else set()

    return {
        "areas": collect("SELECT DISTINCT area FROM team_areas WHERE team_id IN ({})"),
        "rooms": None if any(team["all_rooms"] for team in teams)
        else collect("SELECT DISTINCT room_id FROM team_rooms WHERE team_id IN ({})"),
        "categories": None if any(team["all_categories"] for team in teams)
        else collect("SELECT DISTINCT category_id FROM team_categories WHERE team_id IN ({})"),
    }


def require_area(*areas: str):
    """Abhängigkeit für Verwaltungsrouten: eines der Teams muss einen der Bereiche freigeben."""
    def check(user=Depends(current_user), db=Depends(get_db)):
        if not permissions(db, user["id"])["areas"] & set(areas):
            raise HTTPException(403, "Dafür hat keines deiner Teams die Berechtigung")
        return user
    return check
