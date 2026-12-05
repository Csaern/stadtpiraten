"""Entnehmen, Zurückgeben, Zuweisen und Merkliste: was danach im Bestand steht."""


def checkout(client, item, quantity, **extra):
    return client.post("/api/checkout", json={"items": [{"item_id": item["id"], "quantity": quantity, **extra}]})


def give_back(client, item, quantity):
    return client.post("/api/return", json={"items": [{"item_id": item["id"], "quantity": quantity}]})


def test_leihartikel_entnehmen_und_zurueckgeben(anna, lager):
    hammer = lager.item("Hammer")
    assert lager.available("Hammer") == 4

    assert checkout(anna, hammer, 3).json() == {"notes": []}
    assert lager.held("Hammer", "anna") == 3
    assert lager.available("Hammer") == 1
    assert lager.item("Hammer")["quantity"] == 4  # der Gesamtbestand bleibt, nur die Verfügbarkeit sinkt

    give_back(anna, hammer, 2)
    assert lager.held("Hammer", "anna") == 1
    assert lager.available("Hammer") == 3


def test_mehr_als_verfuegbar_wird_gekuerzt_und_gemeldet(anna, lager):
    hammer = lager.item("Hammer")

    notes = checkout(anna, hammer, 10).json()["notes"]

    assert lager.held("Hammer", "anna") == 4
    assert lager.available("Hammer") == 0
    assert notes == ["Hammer: nur 4 von 10 verfügbar"]


def test_zwei_personen_teilen_sich_einen_artikel(anna, admin, lager):
    hammer = lager.item("Hammer")

    checkout(anna, hammer, 1)
    checkout(admin, hammer, 2)

    assert lager.held("Hammer", "anna") == 1
    assert lager.held("Hammer", "admin") == 2
    assert lager.available("Hammer") == 1


def test_verbrauchsmaterial_rest_gilt_als_verbraucht(anna, lager):
    band = lager.item("Gewebeband")
    assert band["quantity"] == 9

    checkout(anna, band, 5)
    assert lager.item("Gewebeband")["quantity"] == 4  # verlässt den Vorrat sofort
    assert lager.held("Gewebeband", "anna") == 5

    give_back(anna, band, 2)
    assert lager.item("Gewebeband")["quantity"] == 6  # zwei zurück, drei verbraucht
    assert lager.held("Gewebeband", "anna") == 0


def test_verbrauchsmaterial_nicht_mehr_zurueck_als_entnommen(anna, lager):
    band = lager.item("Gewebeband")
    checkout(anna, band, 2)

    give_back(anna, band, 50)

    assert lager.item("Gewebeband")["quantity"] == 9


def test_rueckgabe_ohne_entnahme_aendert_nichts(admin, lager):
    hammer = lager.item("Hammer")

    give_back(admin, hammer, 3)

    assert lager.available("Hammer") == 4
    assert lager.held("Hammer", "admin") == 0


def test_merkliste_hoechstens_bis_zur_verfuegbaren_menge(anna, lager):
    hammer = lager.item("Hammer")

    assert anna.put(f"/api/wishlist/{hammer['id']}", json={"quantity": 4}).status_code == 200
    zu_viel = anna.put(f"/api/wishlist/{hammer['id']}", json={"quantity": 5})

    assert zu_viel.status_code == 409
    assert "nur 4 verfügbar" in zu_viel.json()["detail"]
    assert anna.get("/api/state").json()["wishlist"][0]["quantity"] == 4


def test_merkliste_reserviert_nichts(anna, admin, lager):
    hammer = lager.item("Hammer")
    anna.put(f"/api/wishlist/{hammer['id']}", json={"quantity": 4})

    checkout(admin, hammer, 4)

    assert lager.held("Hammer", "admin") == 4


def test_entnahme_leert_den_eintrag_der_merkliste(anna, lager):
    hammer = lager.item("Hammer")
    anna.put(f"/api/wishlist/{hammer['id']}", json={"quantity": 2})

    checkout(anna, hammer, 2)

    assert anna.get("/api/state").json()["wishlist"] == []


def test_zuweisen_und_zuruecknehmen(admin, lager):
    hammer, ben = lager.item("Hammer"), lager.user("ben")
    body = {"item_id": hammer["id"], "user_id": ben["id"], "quantity": 2}

    assert admin.post("/api/assign", json=body).status_code == 200
    assert lager.held("Hammer", "ben") == 2

    assert admin.post("/api/assign/return", json=body).status_code == 200
    assert lager.held("Hammer", "ben") == 0
    assert lager.available("Hammer") == 4


def test_zuweisen_nicht_ueber_den_bestand(admin, lager):
    hammer, ben = lager.item("Hammer"), lager.user("ben")

    answer = admin.post("/api/assign", json={"item_id": hammer["id"], "user_id": ben["id"], "quantity": 5})

    assert answer.status_code == 409
    assert lager.held("Hammer", "ben") == 0


def test_nur_zuweisbar_geht_an_die_gewaehlten_personen(admin, lager):
    hammer = lager.item("Hammer")
    admin.put(f"/api/items/{hammer['id']}", json={**hammer, "assign_only": True})
    anna, ben = lager.user("anna")["id"], lager.user("ben")["id"]

    assert checkout(admin, hammer, 3, user_ids=[anna, ben, ben]).json() == {"notes": []}

    assert lager.held("Hammer", "anna") == 1
    assert lager.held("Hammer", "ben") == 2
    assert lager.held("Hammer", "admin") == 0


def test_nur_zuweisbar_ohne_personen_bucht_nichts(admin, lager):
    hammer = lager.item("Hammer")
    admin.put(f"/api/items/{hammer['id']}", json={**hammer, "assign_only": True})

    notes = checkout(admin, hammer, 2).json()["notes"]

    assert notes == ["Hammer: es fehlt, wem die Stücke zugewiesen werden"]
    assert lager.available("Hammer") == 4
