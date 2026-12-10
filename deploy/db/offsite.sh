#!/bin/sh
# Copies backups off the host, encrypted on this side with rclone crypt (the storage provider never
# sees the data or file names). S3-compatible storage (AWS S3, Backblaze B2, Wasabi, MinIO, ...).
# Enable with: docker compose --profile offsite up -d   (settings: OFFSITE_* in .env)
set -eu
: "${OFFSITE_PASSPHRASE:?set OFFSITE_PASSPHRASE (keep a copy outside this server: without it the backups cannot be read)}"
if [ -n "${OFFSITE_LOCAL_PATH:-}" ]; then
  # Test/air-gapped mode: a mounted directory (e.g. NFS) instead of S3.
  export RCLONE_CONFIG_STORE_TYPE=local
  target="store:${OFFSITE_LOCAL_PATH}"
else
  : "${OFFSITE_S3_BUCKET_PATH:?set OFFSITE_S3_BUCKET_PATH, e.g. my-bucket/aegis-trc}"
  export RCLONE_CONFIG_STORE_TYPE=s3
  export RCLONE_CONFIG_STORE_PROVIDER="${OFFSITE_S3_PROVIDER:-Other}"
  export RCLONE_CONFIG_STORE_ENDPOINT="${OFFSITE_S3_ENDPOINT:-}"
  export RCLONE_CONFIG_STORE_REGION="${OFFSITE_S3_REGION:-}"
  export RCLONE_CONFIG_STORE_ACCESS_KEY_ID="${OFFSITE_S3_ACCESS_KEY_ID:?}"
  export RCLONE_CONFIG_STORE_SECRET_ACCESS_KEY="${OFFSITE_S3_SECRET_ACCESS_KEY:?}"
  export RCLONE_CONFIG_STORE_NO_CHECK_BUCKET=true
  target="store:${OFFSITE_S3_BUCKET_PATH}"
fi
export RCLONE_CONFIG_VAULT_TYPE=crypt
export RCLONE_CONFIG_VAULT_REMOTE="$target"
RCLONE_CONFIG_VAULT_PASSWORD=$(rclone obscure "$OFFSITE_PASSPHRASE")
RCLONE_CONFIG_VAULT_PASSWORD2=$(rclone obscure "aegis-trc-offsite-salt:$OFFSITE_PASSPHRASE")
export RCLONE_CONFIG_VAULT_PASSWORD RCLONE_CONFIG_VAULT_PASSWORD2

while true; do
  if rclone copy /backups vault: --include 'aegis-trc-*.dump' --include 'restore-check.json' --immutable=false -q \
     && rclone delete vault: --include 'aegis-trc-*.dump' --min-age "${OFFSITE_KEEP_DAYS:-90}d" -q; then
    date -u +%Y-%m-%dT%H:%M:%SZ > /tmp/offsite-ok
    echo "offsite copy ok $(cat /tmp/offsite-ok)"
  else
    echo "offsite copy FAILED $(date -u +%Y-%m-%dT%H:%M:%SZ)" >&2
  fi
  sleep "$(( ${OFFSITE_INTERVAL_HOURS:-6} * 3600 ))"
done
