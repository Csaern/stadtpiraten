#!/usr/bin/env bash
# Sichert die Datenbank und die Fotos nach BACKUP_DIR und räumt alte Sicherungen weg.
#
#   sudo -u lager /opt/lager/app/deploy/backup.sh
#
# Je Lauf entsteht ein Ordner BACKUP_DIR/lager-JJJJ-MM-TT_HHMMSS mit
#   lager.db        Kopie über „sqlite3 .backup“: in sich stimmig, auch wenn die App gerade schreibt
#   uploads.tar.gz  der Ordner uploads
# Die letzte Zeile der Ausgabe ist der Pfad dieses Ordners (update.sh liest ihn).
# Einstellungen kommen aus der Umgebung, sonst aus /etc/lager/lager.env.
set -euo pipefail

main() {
  local env_file=${ENV_FILE:-/etc/lager/lager.env}
  # Liest einen Wert aus lager.env, ohne die Datei als Shell-Skript auszuführen
  env_value() {
    [ -r "$env_file" ] || return 0
    sed -n "s/^$1=//p" "$env_file" | tail -n 1
  }
  local data=${LAGER_DATA:-$(env_value LAGER_DATA)}
  local target_root=${BACKUP_DIR:-$(env_value BACKUP_DIR)}
  local keep=${BACKUP_KEEP_DAYS:-$(env_value BACKUP_KEEP_DAYS)}
  data=${data:-/opt/lager/data}
  target_root=${target_root:-/opt/lager/backup}
  keep=${keep:-14}

  case $keep in ''|*[!0-9]*) echo "BACKUP_KEEP_DAYS muss eine Zahl sein: $keep" >&2; exit 1 ;; esac
  [ -f "$data/lager.db" ] || { echo "Keine Datenbank unter $data/lager.db" >&2; exit 1; }
  command -v sqlite3 >/dev/null || { echo "sqlite3 fehlt (sudo apt install sqlite3)" >&2; exit 1; }

  mkdir -p "$target_root"
  local name
  name="lager-$(date +%Y-%m-%d_%H%M%S)"
  local work="$target_root/.unfertig-$name"
  local target="$target_root/$name"
  [ ! -e "$target" ] || { echo "$target gibt es schon (zwei Läufe in derselben Sekunde?)" >&2; exit 1; }
  # Bricht der Lauf ab, bleibt kein halbes Backup liegen, das wie ein ganzes aussieht
  trap 'rm -rf "$work"' EXIT
  mkdir "$work"

  sqlite3 -cmd ".timeout 10000" "$data/lager.db" ".backup '$work/lager.db'"
  local check
  check=$(sqlite3 "$work/lager.db" "PRAGMA integrity_check;")
  [ "$check" = "ok" ] || { echo "Die gesicherte Datenbank ist beschädigt: $check" >&2; exit 1; }

  if [ -d "$data/uploads" ]; then
    tar -czf "$work/uploads.tar.gz" -C "$data" uploads
  fi

  mv "$work" "$target"
  trap - EXIT

  # Erst nach einem gelungenen Backup aufräumen, und nur Ordner, die dieses Skript angelegt hat
  find "$target_root" -mindepth 1 -maxdepth 1 -type d -name 'lager-20*' -mtime "+$keep" -exec rm -rf {} +
  find "$target_root" -mindepth 1 -maxdepth 1 -type d -name '.unfertig-lager-*' -mtime +1 -exec rm -rf {} +

  echo "Backup fertig: $(du -sh "$target" | cut -f1), Aufbewahrung $keep Tage"
  echo "$target"
}

main "$@"
