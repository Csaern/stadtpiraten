"""Anmeldung über Microsoft Entra ID: OpenID Connect mit Authorization Code Flow und PKCE.

Hier steht nur das Gespräch mit Microsoft. Die Routen /auth/... liegen in main.py, Personen und
Sitzungen in auth.py. Eingerichtet wird ausschließlich über Umgebungsvariablen (lokal aus .env).
"""
import base64
import hashlib
import hmac
import json
import logging
import os
import secrets
import urllib.error
import urllib.parse
import urllib.request

import jwt

log = logging.getLogger("lager.oidc")

TENANT_ID = os.environ.get("LAGER_TENANT_ID", "").strip()
CLIENT_ID = os.environ.get("LAGER_CLIENT_ID", "").strip()
CLIENT_SECRET = os.environ.get("LAGER_CLIENT_SECRET", "").strip()
BASE_URL = os.environ.get("LAGER_BASE_URL", "").strip().rstrip("/")

TIMEOUT = 10  # Sekunden für Anfragen an Microsoft
_jwks = {}    # Schlüssel-Abruf je Mandant; PyJWKClient merkt sich die Schlüssel


class LoginError(Exception):
    """Die Anmeldung ist gescheitert. Der Text ist für die Person bestimmt, Einzelheiten stehen im Protokoll."""


def configured() -> bool:
    return all((TENANT_ID, CLIENT_ID, CLIENT_SECRET, BASE_URL))


def secure_cookies() -> bool:
    return BASE_URL.lower().startswith("https")


def authority() -> str:
    return f"https://login.microsoftonline.com/{TENANT_ID}"


def redirect_uri() -> str:
    return BASE_URL + "/auth/callback"


def new_login() -> dict:
    """Zufallswerte für einen Anmeldeversuch: state gegen untergeschobene Antworten, nonce bindet das
    ID-Token an diesen Versuch, verifier ist das PKCE-Geheimnis für den Tausch des Codes."""
    return {name: secrets.token_urlsafe(32) for name in ("state", "nonce", "verifier")}


def authorize_url(login: dict) -> str:
    challenge = base64.urlsafe_b64encode(hashlib.sha256(login["verifier"].encode()).digest()).rstrip(b"=").decode()
    return authority() + "/oauth2/v2.0/authorize?" + urllib.parse.urlencode({
        "client_id": CLIENT_ID,
        "response_type": "code",
        "response_mode": "query",
        "redirect_uri": redirect_uri(),
        "scope": "openid profile email",
        "state": login["state"],
        "nonce": login["nonce"],
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        # Nach dem Abmelden in der App nicht stillschweigend wieder mit demselben Konto anmelden
        "prompt": "select_account",
    })


def exchange_code(code: str, verifier: str) -> str:
    """Tauscht den Code am Token-Endpunkt gegen das ID-Token."""
    body = urllib.parse.urlencode({
        "client_id": CLIENT_ID,
        "client_secret": CLIENT_SECRET,
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": redirect_uri(),
        "code_verifier": verifier,
    }).encode()
    request = urllib.request.Request(authority() + "/oauth2/v2.0/token", data=body)
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT) as answer:
            data = json.load(answer)
    except urllib.error.HTTPError as error:
        try:
            detail = json.load(error).get("error_description", "")
        except ValueError:
            detail = ""
        log.warning("Token-Endpunkt antwortet mit %s: %s", error.code, detail)
        raise LoginError("Microsoft hat die Anmeldung abgelehnt.")
    except (OSError, ValueError) as error:
        log.warning("Token-Endpunkt nicht erreichbar: %s", error)
        raise LoginError("Microsoft ist gerade nicht erreichbar.")
    if not data.get("id_token"):
        raise LoginError("Microsoft hat kein ID-Token geliefert.")
    return data["id_token"]


def signing_key(token: str):
    """Öffentlicher Schlüssel von Microsoft, mit dem das Token unterschrieben wurde."""
    if TENANT_ID not in _jwks:
        _jwks[TENANT_ID] = jwt.PyJWKClient(authority() + "/discovery/v2.0/keys", timeout=TIMEOUT)
    return _jwks[TENANT_ID].get_signing_key_from_jwt(token).key


def verify_id_token(token: str, nonce: str) -> dict:
    """Prüft Unterschrift, Aussteller (unser Mandant), Empfänger (unsere App), Ablauf und nonce."""
    try:
        claims = jwt.decode(
            token, signing_key(token), algorithms=["RS256"],
            audience=CLIENT_ID, issuer=authority() + "/v2.0", leeway=60,
            options={"require": ["exp", "iat", "iss", "aud", "oid"]},
        )
    except jwt.PyJWTError as error:
        log.warning("ID-Token abgelehnt: %s", error)
        raise LoginError("Die Antwort von Microsoft ließ sich nicht prüfen.")
    if not hmac.compare_digest(str(claims.get("nonce", "")), nonce):
        log.warning("ID-Token abgelehnt: nonce passt nicht")
        raise LoginError("Die Antwort von Microsoft gehört nicht zu dieser Anmeldung.")
    return claims


def fetch_claims(code: str, login: dict) -> dict:
    return verify_id_token(exchange_code(code, login["verifier"]), login["nonce"])
