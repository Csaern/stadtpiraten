"""Teams bestimmen, was jemand sieht, entnehmen und verwalten darf.

Beispieldaten: Anna hat alle Räume und pflegt Artikel und Räume. Ben sieht nur die Werkstatt
und dort nur Werkzeug und Verbrauchsmaterial. Die Administration darf alles.
"""


def names(client):
    return {item["name"] for item in client.get("/api/state").json()["items"]}


def test_ohne_anmeldung_gibt_es_keine_daten():
    from fastapi.testclient import TestClient
    from app import main

    assert TestClient(main.app).get("/api/state").status_code == 401


def test_ben_sieht_nur_freigegebene_artikel_und_was_er_selbst_hat(ben):
    sichtbar = names(ben)

    assert "Heißklebepistole" in sichtbar      # Werkstatt, Werkzeug
    assert "Hammer" not in sichtbar            # anderer Raum
    assert "Mehrfachsteckdose" in sichtbar     # anderer Raum, aber bei Ben: zum Zurückgeben


def test_ben_kann_nichts_aus_einem_fremden_raum_entnehmen(ben, lager):
    hammer = lager.item("Hammer")

    notes = ben.post("/api/checkout", json={"items": [{"item_id": hammer["id"], "quantity": 1}]}).json()["notes"]

    assert notes == ["Hammer: keine Freigabe für dein Team"]
    assert lager.held("Hammer", "ben") == 0


def test_ben_kann_nichts_fremdes_vormerken(ben, lager):
    hammer = lager.item("Hammer")

    assert ben.put(f"/api/wishlist/{hammer['id']}", json={"quantity": 1}).status_code == 403


def test_ben_kann_zurueckgeben_was_ihm_zugewiesen_wurde(ben, lager):
    steckdose = lager.item("Mehrfachsteckdose")
    assert lager.held("Mehrfachsteckdose", "ben") == 2

    ben.post("/api/return", json={"items": [{"item_id": steckdose["id"], "quantity": 2}]})

    assert lager.held("Mehrfachsteckdose", "ben") == 0


def test_nur_zuweisbare_artikel_sieht_nur_wer_zuweisen_darf(admin, anna, lager):
    hammer = lager.item("Hammer")
    admin.put(f"/api/items/{hammer['id']}", json={**hammer, "assign_only": True})

    assert lager.item("Hammer")["can_borrow"] is True
    assert next(item for item in anna.get("/api/state").json()["items"] if item["name"] == "Hammer")["can_borrow"] is False
    assert anna.put(f"/api/wishlist/{hammer['id']}", json={"quantity": 1}).status_code == 403


def test_verwaltungsbereiche_sind_getrennt(anna, ben, lager):
    hammer, ben_id = lager.item("Hammer"), lager.user("ben")["id"]

    # Anna pflegt Artikel und Räume, darf aber weder zuweisen noch Personen verwalten
    assert anna.put(f"/api/items/{hammer['id']}", json={**hammer, "quantity": 6}).status_code == 200
    assert anna.post("/api/assign", json={"item_id": hammer["id"], "user_id": ben_id, "quantity": 1}).status_code == 403
    assert anna.delete(f"/api/users/{ben_id}").status_code == 403
    # Ben hat keinen Verwaltungsbereich
    assert ben.put(f"/api/items/{hammer['id']}", json={**hammer, "quantity": 99}).status_code == 403
    assert lager.item("Hammer")["quantity"] == 6


def test_person_mit_leihartikeln_laesst_sich_nicht_loeschen(admin, lager):
    answer = admin.delete(f"/api/users/{lager.user('ben')['id']}")

    assert answer.status_code == 409
    assert "2 Artikel" in answer.json()["detail"]


def test_man_kann_sich_nicht_selbst_loeschen(admin, lager):
    assert admin.delete(f"/api/users/{lager.user('admin')['id']}").status_code == 409
