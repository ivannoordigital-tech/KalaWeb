#!/usr/bin/env bash
# ==============================================================================
# KalaWeb - Backup Media Undangan (Fase 5)
#
# Backup foto/media dari volume Docker `cms_media` (produksi) atau fallback
# folder lokal `apps/cms/public/media` (dev/non-Docker).
# Retensi: 30 hari (file lebih tua dari RETENTION_DAYS dihapus otomatis).
# Opsional: unggah ke Cloudflare R2/S3 hanya bila AWS CLI + env tersedia.
#
# Pemakaian:
#   BACKUP_DIR=/var/backups/kala-media ./backup-media.sh
# ==============================================================================

set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/kala-media}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
MEDIA_VOLUME="${MEDIA_VOLUME:-cms_media}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
BACKUP_FILE="${BACKUP_DIR}/kala_media_${TIMESTAMP}.tar.gz"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FALLBACK_MEDIA_DIR="${MEDIA_FALLBACK_DIR:-${SCRIPT_DIR}/../public/media}"

if ! [[ "${RETENTION_DAYS}" =~ ^[0-9]+$ ]] || [ "${RETENTION_DAYS}" -lt 1 ]; then
  echo "RETENTION_DAYS tidak valid: ${RETENTION_DAYS}" >&2
  exit 2
fi

mkdir -p "${BACKUP_DIR}"

echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Memulai backup media (volume=${MEDIA_VOLUME}, retensi=${RETENTION_DAYS} hari)..."

BACKED_UP=0
if command -v docker >/dev/null 2>&1 && docker volume inspect "${MEDIA_VOLUME}" >/dev/null 2>&1; then
  echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Backup dari volume Docker ${MEDIA_VOLUME}..."
  # -C /data . : arsip berisi isi volume (bukan path absolut host)
  docker run --rm \
    -v "${MEDIA_VOLUME}:/data:ro" \
    -v "${BACKUP_DIR}:/backup" \
    alpine:3 sh -c "tar czf /backup/$(basename "${BACKUP_FILE}") -C /data ."
  BACKED_UP=1
elif [ -d "${FALLBACK_MEDIA_DIR}" ]; then
  echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Volume Docker tidak tersedia; backup dari folder ${FALLBACK_MEDIA_DIR}..."
  tar czf "${BACKUP_FILE}" -C "${FALLBACK_MEDIA_DIR}" .
  BACKED_UP=1
else
  echo "Sumber media tidak ditemukan (volume Docker '${MEDIA_VOLUME}' maupun folder '${FALLBACK_MEDIA_DIR}')." >&2
  exit 1
fi

if [ "${BACKED_UP}" != "1" ] || [ ! -f "${BACKUP_FILE}" ]; then
  echo "File backup media tidak ditemukan setelah proses: ${BACKUP_FILE}" >&2
  exit 1
fi

FILESIZE="$(du -h "${BACKUP_FILE}" | cut -f1)"
echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Backup media selesai: ${BACKUP_FILE} (${FILESIZE})"

# Opsional: unggah ke Cloudflare R2/S3 bila AWS CLI + env tersedia.
# Catatan: atur lifecycle bucket maksimal 30 hari agar backup lama otomatis terhapus.
if command -v aws >/dev/null 2>&1 && [ -n "${R2_BUCKET_NAME:-}" ] && [ -n "${R2_ENDPOINT_URL:-}" ]; then
  echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Mengunggah backup media ke R2 bucket: ${R2_BUCKET_NAME}..."
  aws s3 cp "${BACKUP_FILE}" "s3://${R2_BUCKET_NAME}/media-backups/" \
    --endpoint-url "${R2_ENDPOINT_URL:-}"
  echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Unggah backup media selesai."
fi

# Rotasi: hapus backup media lebih tua dari RETENTION_DAYS.
echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Menghapus backup media lebih tua dari ${RETENTION_DAYS} hari..."
find "${BACKUP_DIR}" -maxdepth 1 -type f -name "kala_media_*.tar.gz" -mtime +"${RETENTION_DAYS}" -delete

echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] Proses backup media selesai."
