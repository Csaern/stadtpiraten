"""Startet die Lagerverwaltung lokal: python run.py"""
import os

import uvicorn

if __name__ == "__main__":
    host = os.environ.get("LAGER_HOST", "127.0.0.1")
    port = int(os.environ.get("LAGER_PORT", "8000"))
    print(f"Lager läuft auf http://{'localhost' if host == '127.0.0.1' else host}:{port}")
    uvicorn.run("app.main:app", host=host, port=port, log_level="warning")
