#!/usr/bin/env bash
# Creates the first user and tenant. Run once after `docker compose up -d`.
# Usage: ./bootstrap.sh admin@example.org "Tenant Name" tenant-slug [USD|EUR]
set -euo pipefail
cd "$(dirname "$0")"
set -a; . ./.env; set +a
EMAIL=${1:?email}; NAME=${2:?tenant name}; SLUG=${3:?tenant slug}; CUR=${4:-USD}
read -rsp "Password for $EMAIL (min 12 chars): " PASS; echo
docker compose exec -T web wget -qO- --header "apikey: $SERVICE_ROLE_KEY" \
  --header "Authorization: Bearer $SERVICE_ROLE_KEY" --header "Content-Type: application/json" \
  --post-data "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"email_confirm\":true}" \
  http://auth:9999/admin/users >/dev/null
docker compose exec -T -e EMAIL="$EMAIL" -e NAME="$NAME" -e SLUG="$SLUG" -e CUR="$CUR" db \
  psql -U postgres -v ON_ERROR_STOP=1 -v email="$EMAIL" -v name="$NAME" -v slug="$SLUG" -v cur="$CUR" <<'SQL'
with u as (select id from auth.users where email = :'email'),
     t as (insert into public.tenants (name, slug, base_currency, created_by)
           select :'name', :'slug', :'cur', id from u returning id)
insert into public.tenant_members (tenant_id, user_id, role)
select t.id, u.id, 'owner' from t, u;
SQL
echo "Created $EMAIL as owner of $NAME"
