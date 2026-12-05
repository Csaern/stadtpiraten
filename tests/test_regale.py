"""Regale im Grundriss: berühren ist erlaubt, überlappen und über den Raum hinausragen nicht.

Beispieldaten im Raum „Lager“ (12 × 9 m): Regal A steht bei x 1,6 / z 1,5 und ist 2 m lang,
Regal B bei x 4,5 / z 1,5, die nächste Reihe (E bis H) bei z 4,5. Alle Regale sind 0,6 m tief.
"""
import pytest

from app.main import shelves_overlap


def shelf(lager, name):
    return next(entry for entry in lager.state["shelves"] if entry["name"] == name)


def move(client, entry, **changes):
    body = {"name": entry["name"], "x": entry["x"], "z": entry["z"], "rotation": entry["rotation"], "width": entry["width"], "levels": [4, 4, 3], **changes}
    return client.put(f"/api/shelves/{entry['id']}", json=body)


@pytest.mark.parametrize("a, b, erwartet", [
    ((1, 1, 0, 2), (2, 1, 0, 2), True),        # halb übereinander
    ((1, 1, 0, 2), (3, 1, 0, 2), False),       # Ende an Ende: berühren ist erlaubt
    ((1, 1, 0, 2), (1, 1.6, 0, 2), False),     # Rücken an Rücken
    ((1, 1, 0, 2), (1, 1.5, 0, 2), True),      # 10 cm ineinander
    ((1, 1, 0, 2), (5, 5, 45, 2), False),      # weit auseinander
    ((2, 2, 0, 2), (2, 2, 90, 2), True),       # gekreuzt
    ((2, 2, 0, 2), (3.3, 2, 90, 2), False),    # gedreht daneben, berührt die Stirnseite
])
def test_ueberlappung(a, b, erwartet):
    assert shelves_overlap(a, b) is erwartet
    assert shelves_overlap(b, a) is erwartet


def test_regal_auf_freien_platz_verschieben(admin, lager):
    a = shelf(lager, "A")

    assert move(admin, a, x=1.6, z=3.0).status_code == 200

    assert shelf(lager, "A")["z"] == 3.0


def test_regal_darf_nicht_auf_ein_anderes(admin, lager):
    a, b = shelf(lager, "A"), shelf(lager, "B")

    answer = move(admin, a, x=b["x"] - 0.5)

    assert answer.status_code == 400
    assert "überlappt mit Regal B" in answer.json()["detail"]
    assert shelf(lager, "A")["x"] == a["x"]


def test_regal_darf_das_nachbarregal_beruehren(admin, lager):
    a, b = shelf(lager, "A"), shelf(lager, "B")

    assert move(admin, a, x=b["x"] - 2.0).status_code == 200


def test_regal_darf_nicht_ueber_den_raum_hinausragen(admin, lager):
    a = shelf(lager, "A")

    answer = move(admin, a, x=0.5)

    assert answer.status_code == 400
    assert "ragt über den Raum hinaus" in answer.json()["detail"]


def test_neues_regal_wird_genauso_geprueft(admin, lager):
    a = shelf(lager, "A")
    body = {"name": "Z", "x": a["x"], "z": a["z"], "rotation": 0, "width": 2, "levels": [3], "room_id": a["room_id"]}

    assert admin.post("/api/shelves", json=body).status_code == 400
    assert admin.post("/api/shelves", json={**body, "z": 3.0}).status_code == 200


def test_regal_mit_inhalt_laesst_sich_nicht_entfernen(admin, lager):
    answer = admin.delete(f"/api/shelves/{shelf(lager, 'A')['id']}")

    assert answer.status_code == 409
    assert any(entry["name"] == "A" for entry in lager.state["shelves"])
