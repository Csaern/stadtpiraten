# Lager auf dem Raspberry Pi einrichten

Für Raspberry Pi OS (64-Bit, Bookworm oder neuer). Die Befehle der Reihe nach kopieren; sie laufen als
normaler Nutzer mit `sudo`. Am Ende läuft die App als Dienst auf `127.0.0.1:8010`, sichert sich täglich
um 03:00 Uhr und holt sich neue Stände von `main` selbst.

| Was | Wo |
| --- | --- |
| Code (Git, Branch `main`) | `/opt/lager/app` |
| Python-Umgebung | `/opt/lager/venv` |
| Datenbank und Fotos | `/opt/lager/data` |
| Backups | `/opt/lager/backup` |
| Einstellungen und Geheimnis | `/etc/lager/lager.env` |

## 1. Pakete und Nutzer

```bash
sudo apt update
sudo apt install -y git python3-venv sqlite3 curl
sudo adduser --system --group --home /opt/lager --shell /usr/sbin/nologin lager
sudo install -d -o lager -g lager -m 750 /opt/lager /opt/lager/data /opt/lager/backup
sudo install -d -o root -g lager -m 750 /etc/lager
```

## 2. Zugriff auf das Repository

Ist das Repository privat, braucht der Pi einen eigenen Schlüssel, der nur lesen darf:

```bash
sudo -u lager mkdir -m 700 /opt/lager/.ssh
sudo -u lager ssh-keygen -t ed25519 -N "" -C "lager-pi" -f /opt/lager/.ssh/id_ed25519
sudo cat /opt/lager/.ssh/id_ed25519.pub
```

Die ausgegebene Zeile auf GitHub unter Repository → Settings → Deploy keys → „Add deploy key“ eintragen,
**ohne** Schreibzugriff. Danach den Schlüssel von GitHub einmal bestätigen (Antwort: „successfully authenticated“):

```bash
sudo -u lager ssh -o StrictHostKeyChecking=accept-new -T git@github.com
```

Ist das Repository öffentlich, entfällt dieser Schritt; in Schritt 3 dann
`https://github.com/csaern/stadtpiraten.git` als Adresse nehmen.

## 3. Code und Python-Umgebung

```bash
sudo -u lager git clone --branch main git@github.com:csaern/stadtpiraten.git /opt/lager/app
sudo -u lager python3 -m venv /opt/lager/venv
sudo -u lager /opt/lager/venv/bin/pip install -r /opt/lager/app/requirements.txt
```

## 4. Einstellungen

```bash
sudo install -m 640 -o root -g lager /opt/lager/app/deploy/lager.env.example /etc/lager/lager.env
sudo nano /etc/lager/lager.env
```

Einzutragen sind `LAGER_TENANT_ID`, `LAGER_CLIENT_ID`, `LAGER_CLIENT_SECRET` und `LAGER_BASE_URL`
(App-Registrierung: siehe README, „Anmeldung über Microsoft“). `LAGER_BASE_URL` ist die Adresse, unter der
Menschen die App im Browser öffnen; `LAGER_BASE_URL` + `/auth/callback` muss in Entra als Umleitungs-URI stehen.

## 5. Dienst, Backup und Update einrichten

```bash
cd /opt/lager/app/deploy
sudo install -m 644 lager.service lager-backup.service lager-backup.timer lager-update.service lager-update.timer /etc/systemd/system/
sudo install -m 440 -o root -g root lager.sudoers /etc/sudoers.d/lager
sudo visudo -cf /etc/sudoers.d/lager
sudo systemctl daemon-reload
sudo systemctl enable --now lager.service
```

## 6. Prüfen

```bash
systemctl status lager.service --no-pager
curl -s http://127.0.0.1:8010/api/health
```

Erwartet wird `{"status":"ok","version":"…","database":{"ok":true,"schema_version":…}}`.
Antwortet nichts: `journalctl -u lager.service -n 50 --no-pager`.

Einmal von Hand sichern und nachsehen, was entstanden ist:

```bash
sudo systemctl start lager-backup.service
journalctl -u lager-backup.service -n 5 --no-pager
ls -l /opt/lager/backup
```

## 7. Timer einschalten

```bash
sudo systemctl enable --now lager-backup.timer lager-update.timer
systemctl list-timers 'lager-*' --no-pager
```

Ab jetzt gilt: **Was auf `main` landet, läuft nach spätestens 10 Minuten auf dem Pi.** Wer das nicht will,
lässt `lager-update.timer` aus und startet Updates von Hand (siehe unten).

## 8. Von außen erreichbar machen

Die App lauscht nur auf dem Pi selbst. Damit andere Geräte sie erreichen und sich anmelden können, gehört ein
Tunnel oder Proxy mit HTTPS davor (z. B. Cloudflare Tunnel oder Tailscale Serve), der auf
`http://127.0.0.1:8010` zeigt. Microsoft lässt als Umleitungs-URI ohne HTTPS nur `http://localhost` zu.
Das ist nicht Teil dieser Anleitung.

---

## Im Betrieb

**Protokolle**

```bash
journalctl -u lager.service -f
journalctl -u lager-update.service -n 30 --no-pager
journalctl -u lager-backup.service -n 30 --no-pager
```

**Update von Hand**

```bash
sudo systemctl start lager-update.service
journalctl -u lager-update.service -n 20 --no-pager
```

Ist ein Update gescheitert, steht dort der Grund, und der Pi läuft wieder mit dem vorherigen Stand. Der
gescheiterte Commit wird übersprungen, bis es auf `main` einen neueren gibt. Hatte der gescheiterte Stand die
Datenbank umgebaut, liegt sie zur Ansicht unter `/opt/lager/data/lager.db.nach-update-<Commit>` und kann
gelöscht werden, wenn sie niemand mehr braucht.

**Backup zurückspielen** (`lager-JJJJ-MM-TT_HHMMSS` durch den gewünschten Ordner ersetzen). Der jetzige
Stand wird dabei nicht gelöscht, sondern zur Seite gelegt:

```bash
B=/opt/lager/backup/lager-JJJJ-MM-TT_HHMMSS
sudo systemctl stop lager.service
sudo -u lager mv /opt/lager/data /opt/lager/data.alt-$(date +%F_%H%M%S)
sudo -u lager mkdir -m 750 /opt/lager/data
sudo -u lager cp "$B/lager.db" /opt/lager/data/lager.db
sudo -u lager tar -xzf "$B/uploads.tar.gz" -C /opt/lager/data
sudo systemctl start lager.service
curl -s http://127.0.0.1:8010/api/health
```

**Units geändert?** Die Skripte `backup.sh` und `update.sh` kommen mit jedem Update. Die Dateien
`*.service`, `*.timer` und `lager.sudoers` liegen als Kopie im System; ändert sich eine davon im Repository,
Schritt 5 wiederholen und danach `sudo systemctl restart lager.service`.

**Anderer Port:** Der Port steht nur in `deploy/port.env` (`LAGER_PORT`, derzeit 8010); `lager.service` und
`update.sh` lesen ihn von dort. Er wird im Repository geändert und kommt mit dem nächsten Update auf den Pi.
Ein Tunnel oder Proxy davor muss auf denselben Port zeigen. Die `curl`-Befehle in dieser Anleitung nennen ihn fest.

**Backup auf einen anderen Datenträger:** `BACKUP_DIR` in `/etc/lager/lager.env` auf den eingehängten
Datenträger setzen; der Ordner muss dem Nutzer `lager` gehören. In der Voreinstellung liegen die Backups
auf demselben Datenträger wie die Daten und schützen nicht vor dessen Ausfall.
