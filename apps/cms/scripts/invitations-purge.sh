#!/usr/bin/env bash
# ==============================================================================
# KalaWeb - Pemicu purge otomatis Undangan Digital Kala (Fase 5)
#
# Memanggil endpoint internal CMS:
#   POST ${PURGE_URL:-https://admin.kalababyspa.com/api/invitations/internal/purge}
# dengan header `Authorization: Bearer $INVITATION_CRON_SECRET`.
#
# Keamanan:
# - Secret TIDAK pernah dicetak ke log/argumen proses (dikirim via curl --config -).
# - Argumen `--dry-run` menambahkan `?dry_run=1` (hanya hitung, tanpa hapus).
# - Exit code nonzero bila HTTP gagal/timeout (untuk alert journal/systemd).
#
# Pemakaian:
#   INVITATION_CRON_SECRET=... ./invitations-purge.sh
#   INVITATION_CRON_SECRET=... ./invitations-purge.sh --dry-run
# ==============================================================================

set -euo pipefail

INVITATION_CRON_SECRET="${INVITATION_CRON_SECRET:-}"
PURGE_URL="${PURGE_URL:-https://admin.kalababyspa.com/api/invitations/internal/purge}"
DRY_RUN=0

for arg in "$@"; do
  case "$arg" in
    --dry-run)
      DRY_RUN=1
      ;;
    *)
      echo "Argumen tidak dikenal: $arg (yang didukung: --dry-run)" >&2
      exit 2
      ;;
  esac
done

if [ -z "${INVITATION_CRON_SECRET}" ]; then
  echo "INVITATION_CRON_SECRET belum diset." >&2
  exit 2
fi

case "${PURGE_URL}" in
  http://*|https://*) ;;
  *)
    echo "PURGE_URL harus diawali http:// atau https://" >&2
    exit 2
    ;;
esac

if [ "${DRY_RUN}" = "1" ]; then
  case "${PURGE_URL}" in
    *\?*) PURGE_URL="${PURGE_URL}&dry_run=1" ;;
    *) PURGE_URL="${PURGE_URL}?dry_run=1" ;;
  esac
fi

if ! command -v curl >/dev/null 2>&1; then
  echo "curl tidak ditemukan." >&2
  exit 3
fi

RESPONSE_FILE="$(mktemp)"
cleanup() {
  rm -f "${RESPONSE_FILE}"
}
trap cleanup EXIT

echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Memulai purge undangan (dry_run=${DRY_RUN})..."

# Header Authorization diberikan lewat stdin (--config -) agar secret tidak tampil di `ps`.
# Endpoint mengembalikan HTTP 500 bila ada `failures` (purge gagal sebagian), sehingga
# `--fail` membuat script exit non-zero dan systemd/journal menandai job gagal.
curl_rc=0
curl --fail --silent --show-error --max-time 120 \
  --request POST \
  --header "Content-Type: application/json" \
  --config - \
  --output "${RESPONSE_FILE}" \
  "${PURGE_URL}" <<EOF || curl_rc=$?
header = "Authorization: Bearer ${INVITATION_CRON_SECRET}"
EOF
if [ "${curl_rc}" -ne 0 ]; then
  echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Purge undangan GAGAL (curl exit ${curl_rc}; HTTP non-2xx/timeout)." >&2
  if [ -s "${RESPONSE_FILE}" ]; then
    echo "Respons server:" >&2
    cat "${RESPONSE_FILE}" >&2
    echo >&2
  fi
  exit "${curl_rc}"
fi

if [ -s "${RESPONSE_FILE}" ]; then
  cat "${RESPONSE_FILE}"
  echo
fi

echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Purge undangan selesai dipanggil."
