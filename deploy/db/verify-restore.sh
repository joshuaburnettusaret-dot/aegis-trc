#!/usr/bin/env bash
# Proves the newest backup can be restored: restores it into a scratch database, compares key
# tables with the live database, records the result in /backups/restore-check.json, and drops the
# scratch database. Runs in the backup container (PG* env set). Exit 0 = restore verified.
#   docker compose exec backup bash /verify-restore.sh
set -euo pipefail
# Names carry the UTC time, so the last in sort order is the newest (BusyBox find has no -printf).
dump=$(ls -1 /backups/aegis-trc-*.dump 2>/dev/null | sort | tail -1 || true)
if [ -z "$dump" ] || [ ! -s "$dump" ]; then echo "restore check: no backup found" >&2; exit 1; fi
scratch="aegis_restore_check"
result=/backups/restore-check.json
started=$(date -u +%Y-%m-%dT%H:%M:%SZ)
cleanup() { dropdb --if-exists "$scratch" >/dev/null 2>&1 || true; }
trap cleanup EXIT

fail() {
  printf '{"ok":false,"checked_at":"%s","dump":"%s","reason":"%s"}\n' "$started" "$(basename "$dump")" "$1" > "$result"
  echo "restore check FAILED: $1" >&2
  exit 1
}

cleanup
createdb "$scratch" || fail "could not create scratch database"
# Supabase Vault data is encrypted with a server key and not used by AEGIS-TRC: skip it.
list=$(mktemp)
pg_restore -l "$dump" | grep -v 'TABLE DATA vault ' > "$list"
if ! pg_restore --no-owner --no-privileges --exit-on-error -L "$list" -d "$scratch" "$dump" 2>/tmp/restore.err; then
  fail "pg_restore: $(tail -1 /tmp/restore.err | tr -d '"\\' | cut -c1-200)"
fi

# Every key table must come back; a table with rows live must have rows restored, never more than live.
summary=""
for t in public.tenants public.tenant_members public.assets public.findings public.canonical_events \
         public.risk_runs public.audit_events public.connectors auth.users app_meta.schema_migrations; do
  live=$(psql -tAc "select count(*) from $t") || fail "live count failed for $t"
  restored=$(psql -d "$scratch" -tAc "select count(*) from $t" 2>/dev/null) || fail "table $t missing from backup"
  if [ "$restored" -gt "$live" ] || { [ "$live" -gt 0 ] && [ "$restored" -eq 0 ]; }; then
    fail "$t: restored $restored rows, live $live"
  fi
  summary="$summary\"$t\":[$restored,$live],"
done
latest_live=$(psql -tAc "select max(name) from app_meta.schema_migrations")
latest_restored=$(psql -d "$scratch" -tAc "select max(name) from app_meta.schema_migrations")

printf '{"ok":true,"checked_at":"%s","dump":"%s","latest_migration":"%s","live_migration":"%s","counts_restored_live":{%s}}\n' \
  "$started" "$(basename "$dump")" "$latest_restored" "$latest_live" "${summary%,}" > "$result"
echo "restore check ok: $(basename "$dump") (schema $latest_restored)"
