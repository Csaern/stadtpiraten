"""Personen, Sitzungen und Rechte.

Angemeldet wird über Microsoft Entra ID (oidc.py und die Routen /auth/... in main.py). Hier entsteht daraus
die Person in der Datenbank und die Sitzung. current_user(), permissions() und require_area() sind die
Schnittstelle für den Rest der App.
"""
import secrets
from typing import Optional

from fastapi import Cookie, Depends, HTTPException

from .db import AREAS, get_db

COOKIE = "lager_sid"
SESSION_DAYS = 30
ADMIN_ROLE = "admin"  # Wert der App-Rolle in Entra ID


def create_session(db, user_id: int) -> str:
    token = secrets.token_urlsafe(32)
    db.execute("DELETE FROM sessions WHERE created_at <= datetime('now', ?)", (f"-{SESSION_DAYS} days",))
    db.execute("INSERT INTO sessions (token, user_id) VALUES (?, ?)", (token, user_id))
    return token


def sign_in(db, claims: dict) -> int:
    """Person zu einem geprüften ID-Token: beim ersten Mal anlegen, sonst Name, E-Mail und Rolle auffrischen.
    Geführt wird sie über die Objekt-ID (oid), die sich auch bei Namenswechsel nie ändert."""
    email = str(claims.get("email") or claims.get("preferred_username") or "").strip()
    name = str(claims.get("name") or "").strip() or email or "Ohne Namen"
    roles = claims.get("roles") or []
    role = "admin" if isinstance(roles, list) and ADMIN_ROLE in roles else "user"
    user = db.execute("SELECT id FROM users WHERE oid = ?", (claims["oid"],)).fetchone()
    if user is None:
        return db.execute("INSERT INTO users (oid, name, email, role) VALUES (?, ?, ?, ?)",
                          (claims["oid"], name, email, role)).lastrowid
    db.execute("UPDATE users SET name = ?, email = ?, role = ? WHERE id = ?", (name, email, role, user["id"]))
    return user["id"]


def session_user(db, token: Optional[str]):
    """Person zur Sitzung aus dem Cookie; None ohne gültige Sitzung."""
    if not token:
        return None
    return db.execute(
        "SELECT u.id, u.name, u.email, u.role FROM sessions s "
        "JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.created_at > datetime('now', ?)",
        (token, f"-{SESSION_DAYS} days"),
    ).fetchone()


def current_user(lager_sid: Optional[str] = Cookie(None), db=Depends(get_db)):
    user = session_user(db, lager_sid)
    if user is None:
        raise HTTPException(401, "Nicht angemeldet")
    return user


def permissions(db, user_id: int) -> dict:
    """Rechte aus allen Teams zusammen. rooms/categories = None heißt: alle.
    Administratoren (Rolle aus Entra ID) dürfen alles, auch ohne Team."""
    role = db.execute("SELECT role FROM users WHERE id = ?", (user_id,)).fetchone()
    if role and role["role"] == "admin":
        return {"areas": set(AREAS), "rooms": None, "categories": None}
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
            raise HTTPException(403, "Dafür hast du keine Berechtigung")
        return user
    return check
