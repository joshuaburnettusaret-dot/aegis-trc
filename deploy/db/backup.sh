#!/usr/bin/env bash
# Nightly logical backup with retention.
set -euo pipefail
while true; do
  ts=$(date -u +%Y%m%dT%H%M%SZ)
  # Write to a temp name first, so a failed dump never looks like a good backup.
  tmp="/backups/.aegis-trc-$ts.partial"
  if pg_dump -Fc -f "$tmp" && mv "$tmp" "/backups/aegis-trc-$ts.dump"; then
    echo "backup ok $ts"
  else
    echo "backup FAILED $ts" >&2
    find /backups -maxdepth 1 -name ".aegis-trc-$ts.partial" -delete
  fi
  find /backups -name 'aegis-trc-*.dump' -mtime +"${BACKUP_KEEP_DAYS}" -delete
  # Prove a backup restores: every RESTORE_CHECK_DAYS days (0 = never), into a scratch database.
  every=${RESTORE_CHECK_DAYS:-7}
  if [ "$every" -gt 0 ] && { [ ! -f /backups/restore-check.json ] || [ -n "$(find /backups -maxdepth 1 -name restore-check.json -mtime +$((every - 1)))" ]; }; then
    bash /verify-restore.sh || true
  fi
  sleep 86400
done
