#!/usr/bin/env bash
# Holt den neuesten Stand von origin/main, falls es einen gibt, und stellt bei einem Fehlschlag den alten wieder her.
#
#   sudo -u lager /opt/lager/app/deploy/update.sh
#
# Ablauf: prüfen, ob origin/main neuer ist (sonst Ende) → Dienst anhalten → Backup → git auf den neuen Stand →
# pip install → Dienst starten → GET /api/health. Antwortet die App nicht mit 200, geht es zurück auf den
# vorherigen Commit. Hat der neue Stand das Datenbankschema verändert, kommt auch die Datenbank aus dem
# Backup von eben zurück; weil der Dienst währenddessen stand, geht dabei keine Buchung verloren.
# Ein fehlgeschlagener Commit wird gemerkt und nicht alle 10 Minuten erneut versucht.
#
# Läuft als Nutzer lager (nicht als root). Den Dienst schaltet es über sudo, siehe lager.sudoers.
set -uo pipefail

main() {
  local app=${APP_DIR:-/opt/lager/app}
  local venv=${VENV_DIR:-/opt/lager/venv}
  local env_file=${ENV_FILE:-/etc/lager/lager.env}
  local port_file=${PORT_FILE:-$app/deploy/port.env}
  local systemctl=${SYSTEMCTL:-sudo -n /usr/bin/systemctl}
  local service=lager.service

  env_value() {
    [ -r "$env_file" ] || return 0
    sed -n "s/^$1=//p" "$env_file" | tail -n 1
  }
  local data=${LAGER_DATA:-$(env_value LAGER_DATA)}
  data=${data:-/opt/lager/data}
  local failed_file="$data/update-fehlgeschlagen"
  local db="$data/lager.db"

  say() { echo "update: $*"; }
  fail() { echo "update: $*" >&2; exit 1; }
  schema_of() { sqlite3 "$1" "SELECT version FROM schema_version;" 2>/dev/null || echo "?"; }
  # Der Port steht nur in deploy/port.env (lager.service liest dieselbe Datei). Die Adresse wird bei jedem
  # Aufruf neu gebildet, weil ein Update oder das Zurücksetzen den Port ändern kann.
  health_url() {
    if [ -n "${HEALTH_URL:-}" ]; then echo "$HEALTH_URL"; return; fi
    echo "http://127.0.0.1:$(sed -n 's/^LAGER_PORT=//p' "$port_file" | tail -n 1)/api/health"
  }
  healthy() {
    local try health_url
    health_url=$(health_url)
    for try in $(seq 1 30); do
      curl --fail --silent --max-time 5 "$health_url" >/dev/null 2>&1 && return 0
      sleep 1
    done
    return 1
  }
  install_requirements() { "$venv/bin/pip" install --quiet --disable-pip-version-check -r "$app/requirements.txt"; }

  [ "$(id -u)" != 0 ] || fail "Bitte als Nutzer lager starten: sudo -u lager $0"
  cd "$app" || fail "Kein Verzeichnis $app"

  # Nie zwei Updates gleichzeitig
  exec 9>"$data/.update.lock" || fail "Kann $data/.update.lock nicht anlegen"
  flock -n 9 || { say "läuft bereits"; exit 0; }

  [ "$(git symbolic-ref --short HEAD 2>/dev/null)" = "main" ] || fail "$app steht nicht auf dem Branch main"
  git fetch --quiet origin main || fail "origin ist nicht erreichbar"
  local old new
  old=$(git rev-parse HEAD)
  new=$(git rev-parse origin/main)
  [ "$old" != "$new" ] || exit 0
  git merge-base --is-ancestor "$old" "$new" || fail "main auf dem Pi weicht von origin/main ab (lokale Commits?)"
  [ -z "$(git status --porcelain --untracked-files=no)" ] || fail "In $app liegen ungesicherte Änderungen"
  if [ -f "$failed_file" ] && [ "$(cat "$failed_file")" = "$new" ]; then
    say "${new:0:7} ist beim letzten Versuch gescheitert und wird übersprungen, bis es einen neueren Commit gibt"
    exit 0
  fi

  say "${old:0:7} → ${new:0:7}"
  $systemctl stop "$service" || fail "Dienst lässt sich nicht anhalten (sudo-Regel aus lager.sudoers eingerichtet?)"

  local backup
  if ! backup=$("$app/deploy/backup.sh" | tail -n 1) || [ ! -f "$backup/lager.db" ]; then
    $systemctl start "$service"
    fail "Backup gescheitert, es wurde nichts geändert"
  fi
  say "Backup: $backup"
  local schema_before
  schema_before=$(schema_of "$backup/lager.db")

  local problem=""
  if ! git merge --quiet --ff-only "$new"; then problem="git konnte den neuen Stand nicht übernehmen"
  elif ! install_requirements; then problem="pip install ist gescheitert"
  elif ! $systemctl start "$service"; then problem="der Dienst startet nicht"
  elif ! healthy; then problem="$(health_url) antwortet nicht mit 200"
  fi

  if [ -z "$problem" ]; then
    rm -f "$failed_file"
    say "fertig, es läuft ${new:0:7}"
    exit 0
  fi

  # ---------- zurück auf den vorherigen Stand ----------
  echo "update: $problem – zurück auf ${old:0:7}" >&2
  echo "$new" > "$failed_file"
  $systemctl stop "$service"
  git reset --quiet --hard "$old" || fail "git reset auf $old ist gescheitert, bitte von Hand prüfen"
  install_requirements || echo "update: pip install für den alten Stand ist gescheitert" >&2
  if [ "$(schema_of "$db")" != "$schema_before" ]; then
    # Der neue Stand hat die Datenbank migriert; der alte Code kann damit nichts anfangen
    local aside="$db.nach-update-${new:0:7}"
    mv "$db" "$aside"
    rm -f "$db-wal" "$db-shm"
    cp "$backup/lager.db" "$db"
    echo "update: Datenbank aus $backup zurückgeholt, die migrierte liegt unter $aside" >&2
  fi
  $systemctl start "$service"
  if healthy; then
    fail "${new:0:7} wurde zurückgenommen, es läuft wieder ${old:0:7}"
  fi
  fail "Auch der alte Stand ${old:0:7} antwortet nicht. Bitte nachsehen: journalctl -u $service"
}

# Das Skript ersetzt sich beim Update selbst. Die Shell liest es deshalb erst ganz ein (Funktion main)
# und führt danach nichts mehr aus der Datei aus.
main "$@"; exit
