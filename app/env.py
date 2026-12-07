"""Liest lokal die Datei .env ein. Sie steht in .gitignore; .env.example zeigt, was hineingehört.

Muss laufen, bevor `app.main` importiert wird (run.py macht das), weil die Module ihre Einstellungen beim
Import lesen. Im Betrieb auf dem Pi kommen die Variablen aus dem systemd-Dienst, dort fehlt die Datei einfach.
"""
import os
from pathlib import Path

ENV_FILE = Path(__file__).resolve().parent.parent / ".env"


def load_env(path: Path = ENV_FILE) -> None:
    """Zeilen der Form NAME=Wert. Was schon in der Umgebung gesetzt ist, gewinnt."""
    if not path.is_file():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        name, value = line.split("=", 1)
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        os.environ.setdefault(name.strip(), value)
