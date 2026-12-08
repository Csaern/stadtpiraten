"""Anmeldung über Microsoft Entra ID. Microsoft selbst wird ersetzt: Der Token-Endpunkt liefert ein Token,
das die Tests mit einem eigenen Schlüssel unterschreiben; geprüft wird es von der App wie im Betrieb."""
import time
from urllib.parse import parse_qs, urlparse

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

from app import db as database
from app import main, oidc

TENANT, CLIENT = "11111111-2222-3333-4444-555555555555", "client-der-app"
KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
ANNA = {"oid": "oid-anna", "name": "Anna Beispiel", "email": "anna@example.org"}
ASKED = {}  # nonce der letzten Anfrage an Microsoft; ein echtes Token trägt sie wieder zurück


@pytest.fixture
def microsoft(monkeypatch):
    """Eingerichtete Anmeldung; `microsoft.claims` ist, was Microsoft beim nächsten Login bescheinigt."""
    monkeypatch.setattr(oidc, "TENANT_ID", TENANT)
    monkeypatch.setattr(oidc, "CLIENT_ID", CLIENT)
    monkeypatch.setattr(oidc, "CLIENT_SECRET", "geheim")
    monkeypatch.setattr(oidc, "BASE_URL", "https://lager.example.org")
    monkeypatch.setattr(oidc, "signing_key", lambda token: KEY.public_key())

    class Microsoft:
        claims = dict(ANNA)
        signed_with = KEY
        codes = []

    def exchange_code(code, verifier):
        Microsoft.codes.append((code, verifier))
        now = int(time.time())
        token = {"iss": f"https://login.microsoftonline.com/{TENANT}/v2.0", "aud": CLIENT,
                 "iat": now, "exp": now + 300, "nonce": ASKED["nonce"], **Microsoft.claims}
        return jwt.encode(token, Microsoft.signed_with, algorithm="RS256")

    monkeypatch.setattr(oidc, "exchange_code", exchange_code)
    return Microsoft


def sign_in(client=None, **changes):
    """Geht den ganzen Weg: /auth/login, Umleitung zu Microsoft, Rückkehr nach /auth/callback."""
    client = client or TestClient(main.app, base_url="https://lager.example.org")
    to_microsoft = client.get("/auth/login", follow_redirects=False)
    assert to_microsoft.status_code == 302
    query = parse_qs(urlparse(to_microsoft.headers["location"]).query)
    ASKED["nonce"] = query["nonce"][0]
    params = {"code": "code-von-microsoft", "state": query["state"][0], **changes}
    return client, query, client.get("/auth/callback", params=params, follow_redirects=False)


def people():
    conn = database.connect()
    found = {row["oid"]: dict(row) for row in conn.execute("SELECT * FROM users WHERE oid IS NOT NULL")}
    conn.close()
    return found


def test_login_leitet_zu_microsoft(microsoft):
    _, query, _ = sign_in()
    target = urlparse(TestClient(main.app).get("/auth/login", follow_redirects=False).headers["location"])

    assert target.netloc == "login.microsoftonline.com"
    assert target.path == f"/{TENANT}/oauth2/v2.0/authorize"
    assert query["redirect_uri"] == ["https://lager.example.org/auth/callback"]
    assert query["response_type"] == ["code"]
    assert query["client_id"] == [CLIENT]
    assert "openid" in query["scope"][0].split()
    assert query["code_challenge_method"] == ["S256"]


def test_erste_anmeldung_legt_die_person_an(microsoft):
    client, query, answer = sign_in()

    assert answer.status_code == 302 and answer.headers["location"] == "/"
    me = client.get("/api/state").json()["me"]
    assert (me["name"], me["email"], me["role"]) == ("Anna Beispiel", "anna@example.org", "user")
    assert me["areas"] == []
    # Der Code wurde mit dem PKCE-Geheimnis getauscht, das zur Anfrage gehört
    assert microsoft.codes[-1][0] == "code-von-microsoft"
    assert len(microsoft.codes[-1][1]) >= 43


def test_name_und_mail_werden_bei_jeder_anmeldung_aufgefrischt(microsoft):
    sign_in()
    first = people()["oid-anna"]
    microsoft.claims = {"oid": "oid-anna", "name": "Anna Neuname", "preferred_username": "anna.neuname@example.org"}
    sign_in()

    again = people()
    assert list(again) == ["oid-anna"]
    assert again["oid-anna"]["id"] == first["id"]
    assert (again["oid-anna"]["name"], again["oid-anna"]["email"]) == ("Anna Neuname", "anna.neuname@example.org")


def test_rolle_admin_darf_alles_und_gilt_nur_solange_microsoft_sie_meldet(microsoft):
    microsoft.claims = {**ANNA, "roles": ["admin"]}
    client, _, _ = sign_in()

    me = client.get("/api/state").json()["me"]
    assert me["role"] == "admin"
    assert set(me["areas"]) == {"meldungen", "entnommen", "artikel", "lager", "nutzer"}
    assert me["rooms"] is None and me["categories"] is None
    assert client.post("/api/teams", json={"name": "Jugend"}).status_code == 200

    microsoft.claims = {**ANNA, "roles": ["leser"]}
    client, _, _ = sign_in()
    assert client.get("/api/state").json()["me"]["areas"] == []
    assert client.post("/api/teams", json={"name": "Noch eins"}).status_code == 403


def test_antwort_mit_fremdem_state_wird_abgelehnt(microsoft):
    client, _, answer = sign_in(state="untergeschoben")

    assert answer.status_code == 400
    assert client.get("/api/state").status_code == 401
    assert people() == {}


def test_callback_ohne_begonnene_anmeldung_wird_abgelehnt(microsoft):
    answer = TestClient(main.app).get("/auth/callback", params={"code": "x", "state": "y"}, follow_redirects=False)

    assert answer.status_code == 400
    assert microsoft.codes == [] or microsoft.codes[-1][0] != "x"


def test_abbruch_bei_microsoft_meldet_niemanden_an(microsoft):
    client, _, answer = sign_in(code="", error="access_denied")

    assert answer.status_code == 400
    assert client.get("/api/state").status_code == 401


@pytest.mark.parametrize("wrong", [
    {"aud": "andere-app"},
    {"iss": "https://login.microsoftonline.com/fremder-mandant/v2.0"},
    {"exp": 1},
    {"nonce": "aus-einer-anderen-anmeldung"},
])
def test_token_mit_falschen_angaben_wird_abgelehnt(microsoft, wrong):
    microsoft.claims = {**ANNA, **wrong}
    client, query, answer = sign_in()

    assert answer.status_code == 400
    assert client.get("/api/state").status_code == 401
    assert people() == {}


def test_token_mit_fremder_unterschrift_wird_abgelehnt(microsoft):
    microsoft.signed_with = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    client, _, answer = sign_in()

    assert answer.status_code == 400
    assert people() == {}


def test_abmelden_beendet_die_sitzung(microsoft):
    client, _, _ = sign_in()
    session = client.cookies.get("lager_sid")
    assert client.get("/api/state").status_code == 200

    # Eine eigene Seite mit Link, keine Umleitung: Abmelden darf nicht gleich die nächste Anmeldung beginnen
    goodbye = client.get("/auth/logout", follow_redirects=False)
    assert goodbye.status_code == 200
    assert 'href="/auth/login"' in goodbye.text
    assert client.get("/api/state").status_code == 401
    # Auch das alte Cookie gilt nicht mehr
    client.cookies.set("lager_sid", session)
    assert client.get("/api/state").status_code == 401


def test_seite_ohne_sitzung_leitet_einmal_zur_anmeldung(microsoft):
    client = TestClient(main.app, base_url="https://lager.example.org")
    for path in ("/", "/index.html"):
        answer = client.get(path, follow_redirects=False)
        assert answer.status_code == 302
        assert answer.headers["location"] == "/auth/login"
        assert answer.headers["cache-control"] == "no-store"
    # Was die Anmeldeseiten selbst brauchen, bleibt ohne Sitzung erreichbar, sonst entstünde eine Schleife
    assert client.get("/css/app.css", follow_redirects=False).status_code == 200

    sign_in(client)
    page = client.get("/", follow_redirects=False)
    assert page.status_code == 200
    assert '<div id="app">' in page.text

    client.get("/auth/logout")
    assert client.get("/", follow_redirects=False).status_code == 302


def test_seite_mit_abgelaufener_sitzung_leitet_zur_anmeldung(anna):
    conn = database.connect()
    conn.execute("UPDATE sessions SET created_at = datetime('now', '-31 days')")
    conn.commit()
    conn.close()

    assert anna.get("/", follow_redirects=False).headers["location"] == "/auth/login"


def test_antworten_der_anmeldung_werden_nicht_zwischengespeichert(microsoft):
    client = TestClient(main.app, base_url="https://lager.example.org")
    assert client.get("/auth/login", follow_redirects=False).headers["cache-control"] == "no-store"
    assert client.get("/auth/callback", follow_redirects=False).headers["cache-control"] == "no-store"
    assert client.get("/auth/logout", follow_redirects=False).headers["cache-control"] == "no-store"
    _, _, answer = sign_in()
    assert answer.status_code == 302
    assert answer.headers["cache-control"] == "no-store"


@pytest.mark.parametrize("header", [{"Sec-Purpose": "prefetch"}, {"Sec-Purpose": "prefetch;prerender"},
                                    {"Purpose": "prefetch"}])
def test_vorabladen_beginnt_keine_anmeldung(microsoft, header):
    client = TestClient(main.app, base_url="https://lager.example.org")
    started = client.get("/auth/login", follow_redirects=False)
    cookie = client.cookies.get("lager_login")

    guessed = client.get("/auth/login", headers=header, follow_redirects=False)

    assert guessed.status_code == 503
    assert "location" not in guessed.headers
    assert guessed.headers["cache-control"] == "no-store"
    assert "set-cookie" not in guessed.headers
    # Der laufende Versuch gilt weiter
    assert client.cookies.get("lager_login") == cookie
    ASKED["nonce"] = parse_qs(urlparse(started.headers["location"]).query)["nonce"][0]
    state = parse_qs(urlparse(started.headers["location"]).query)["state"][0]
    assert client.get("/auth/callback", params={"code": "c", "state": state}, follow_redirects=False).status_code == 302


def test_cookie_ist_secure_wenn_die_adresse_https_ist(microsoft, monkeypatch):
    def session_cookie(answer):
        return next(line for line in answer.headers.get_list("set-cookie") if line.startswith("lager_sid=")).lower()

    _, _, answer = sign_in()
    assert "secure" in session_cookie(answer)
    assert "httponly" in session_cookie(answer)

    monkeypatch.setattr(oidc, "BASE_URL", "http://localhost:8000")
    _, _, answer = sign_in(TestClient(main.app))
    assert "secure" not in session_cookie(answer)


def test_ohne_einrichtung_gibt_es_einen_hinweis_statt_einer_umleitung(monkeypatch):
    monkeypatch.setattr(oidc, "CLIENT_SECRET", "")
    answer = TestClient(main.app).get("/auth/login", follow_redirects=False)

    assert answer.status_code == 503
    assert "LAGER_CLIENT_SECRET" in answer.text


def test_anmeldung_mit_passwort_und_personen_anlegen_gibt_es_nicht_mehr(admin, lager):
    ben = lager.user("ben")["id"]

    assert admin.post("/api/login", json={"username": "admin", "password": "admin"}).status_code in (404, 405)
    assert admin.post("/api/users", json={"name": "Neu", "team_ids": []}).status_code in (404, 405)
    assert admin.put(f"/api/users/{ben}", json={"name": "Benjamin", "team_ids": []}).status_code in (404, 405)
    assert admin.delete(f"/api/users/{ben}").status_code in (404, 405)
    assert lager.user("ben")["name"] == "Ben"


def test_fotos_nur_fuer_angemeldete(ben):
    (database.UPLOAD_DIR / "hammer.jpg").write_bytes(b"foto")

    assert TestClient(main.app).get("/uploads/hammer.jpg").status_code == 401
    assert ben.get("/uploads/hammer.jpg").content == b"foto"
    assert ben.get("/uploads/fehlt.jpg").status_code == 404
    assert ben.get("/uploads/..%2Flager.db").status_code == 404
