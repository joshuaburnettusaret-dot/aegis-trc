#!/usr/bin/env bash
# Applies supabase/migrations/*.sql in name order, once each, recorded in app_meta.schema_migrations.
set -euo pipefail
psql -v ON_ERROR_STOP=1 -q <<'SQL'
create schema if not exists app_meta;
create table if not exists app_meta.schema_migrations (
  name text primary key,
  applied_at timestamptz not null default now()
);
SQL
for f in $(ls /migrations/*.sql | sort); do
  name=$(basename "$f")
  done=$(psql -tAc "select 1 from app_meta.schema_migrations where name = '$name'")
  if [ "$done" = "1" ]; then
    echo "skip  $name"
    continue
  fi
  echo "apply $name"
  psql -v ON_ERROR_STOP=1 -q --single-transaction \
    -f "$f" \
    -c "insert into app_meta.schema_migrations (name) values ('$name')"
done
# PostgREST picks up schema changes
psql -qc "notify pgrst, 'reload schema'"
echo "migrations complete"
