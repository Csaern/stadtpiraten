"""Schwaches Netz: Wiederholt der Browser eine Anfrage mit derselben Kennung, wird nicht doppelt gebucht."""


def test_gleiche_kennung_bucht_nur_einmal(anna, lager):
    hammer = lager.item("Hammer")
    body = {"items": [{"item_id": hammer["id"], "quantity": 1}]}

    erste = anna.post("/api/checkout", json=body, headers={"X-Request-Id": "versuch-1"})
    zweite = anna.post("/api/checkout", json=body, headers={"X-Request-Id": "versuch-1"})

    assert erste.status_code == zweite.status_code == 200
    assert zweite.json() == erste.json()
    assert lager.held("Hammer", "anna") == 1


def test_neue_kennung_bucht_erneut(anna, lager):
    hammer = lager.item("Hammer")
    body = {"items": [{"item_id": hammer["id"], "quantity": 1}]}

    anna.post("/api/checkout", json=body, headers={"X-Request-Id": "versuch-1"})
    anna.post("/api/checkout", json=body, headers={"X-Request-Id": "versuch-2"})

    assert lager.held("Hammer", "anna") == 2


def test_kennung_gilt_je_person(anna, admin, lager):
    hammer = lager.item("Hammer")
    body = {"items": [{"item_id": hammer["id"], "quantity": 1}]}

    anna.post("/api/checkout", json=body, headers={"X-Request-Id": "versuch-1"})
    admin.post("/api/checkout", json=body, headers={"X-Request-Id": "versuch-1"})

    assert lager.held("Hammer", "anna") == 1
    assert lager.held("Hammer", "admin") == 1


def test_fehler_werden_nicht_gemerkt(admin, lager):
    hammer, ben = lager.item("Hammer"), lager.user("ben")
    zu_viel = {"item_id": hammer["id"], "user_id": ben["id"], "quantity": 5}

    assert admin.post("/api/assign", json=zu_viel, headers={"X-Request-Id": "versuch-1"}).status_code == 409
    passend = admin.post("/api/assign", json={**zu_viel, "quantity": 1}, headers={"X-Request-Id": "versuch-1"})

    assert passend.status_code == 200
    assert lager.held("Hammer", "ben") == 1
