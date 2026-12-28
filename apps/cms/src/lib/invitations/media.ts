import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import {
  collectMediaPurgeUrls,
  purgeMediaCache,
  type CloudflarePurgeResult,
} from './cache'

/**
 * Pipeline media Undangan Digital Kala (Fase 3).
 *
 * - Hanya raster JPEG/PNG/WebP (validasi magic bytes + `sharp`).
 * - Re-encode WebP kualitas 82, sisi terpanjang maksimal 1600 px.
 * - EXIF/GPS/ICC/IPTU/XMP dihapus dan diverifikasi kosong pada hasil.
 * - Penyimpanan di disk VPS (Payload `Media`), R2 tidak dipakai.
 */

export const MAX_PHOTO_FILE_BYTES = 5 * 1024 * 1024
/** Batas panjang string base64 (5 MB ter-encode + toleransi header/JSON). */
export const MAX_PHOTO_BASE64_LENGTH = 7_500_000
export const MAX_RAW_PHOTO_BYTES_CLIENT = 15 * 1024 * 1024
export const MAX_PHOTO_DIMENSION = 1600
export const MAX_INPUT_PIXELS = 40_000_000
export const MAX_INPUT_DIMENSION = 12_000
export const OUTPUT_WEBP_QUALITY = 82

export const ALLOWED_PHOTO_CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export type AllowedPhotoContentType = (typeof ALLOWED_PHOTO_CONTENT_TYPES)[number]

export class MediaInputError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.name = 'MediaInputError'
    this.status = status
  }
}

export type RasterImageFormat = 'jpeg' | 'png' | 'webp'

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** Deteksi format berdasarkan magic bytes (bukan ekstensi/content-type klien). */
export function detectRasterImageFormat(buffer: Buffer): RasterImageFormat | null {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpeg'
  if (buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return 'png'
  if (
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp'
  }
  return null
}

export interface InspectedImage {
  format: RasterImageFormat
  width: number
  height: number
}

/**
 * Validasi gambar raster: magic bytes, decode `sharp`, tolak animasi/format lain/dimensi ekstrem.
 */
export async function inspectRasterImage(buffer: Buffer): Promise<InspectedImage> {
  const magic = detectRasterImageFormat(buffer)
  if (!magic) {
    throw new MediaInputError('Format foto tidak didukung. Gunakan gambar JPG, PNG, atau WebP.')
  }

  let meta: sharp.Metadata
  try {
    meta = await sharp(buffer, {
      failOn: 'error',
      limitInputPixels: MAX_INPUT_PIXELS,
    }).metadata()
  } catch {
    throw new MediaInputError('File gambar tidak valid atau rusak.')
  }

  const format = meta.format
  if (format !== 'jpeg' && format !== 'png' && format !== 'webp') {
    throw new MediaInputError('Format foto tidak didukung. Gunakan gambar JPG, PNG, atau WebP.')
  }
  if (format !== magic) {
    throw new MediaInputError('Isi file gambar tidak sesuai dengan format yang diklaim.')
  }
  if ((meta.pages || 1) > 1) {
    throw new MediaInputError('Gambar animasi tidak didukung. Gunakan foto biasa (tidak bergerak).')
  }
  const width = Number(meta.width || 0)
  const height = Number(meta.height || 0)
  if (!width || !height) {
    throw new MediaInputError('Ukuran gambar tidak dapat dibaca.')
  }
  if (
    width > MAX_INPUT_DIMENSION ||
    height > MAX_INPUT_DIMENSION ||
    width * height > MAX_INPUT_PIXELS
  ) {
    throw new MediaInputError('Dimensi gambar terlalu besar.')
  }

  return { format: magic, width, height }
}

export interface ProcessedImage {
  buffer: Buffer
  width: number
  height: number
  format: 'webp'
  byteLength: number
}

/**
 * Proses ulang gambar: auto-rotate, resize maks 1600 px (tanpa memperbesar),
 * re-encode WebP kualitas 82, lalu verifikasi metadata hasil benar-benar bersih.
 */
export async function processInvitationImage(buffer: Buffer): Promise<ProcessedImage> {
  await inspectRasterImage(buffer)

  let output: Buffer
  try {
    output = await sharp(buffer, {
      failOn: 'error',
      limitInputPixels: MAX_INPUT_PIXELS,
    })
      .rotate()
      .resize({
        width: MAX_PHOTO_DIMENSION,
        height: MAX_PHOTO_DIMENSION,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: OUTPUT_WEBP_QUALITY })
      .toBuffer()
  } catch {
    throw new MediaInputError('Gagal memproses gambar.')
  }

  let outMeta: sharp.Metadata
  try {
    outMeta = await sharp(output, { failOn: 'error' }).metadata()
  } catch {
    throw new Error('Hasil pemrosesan gambar tidak dapat diverifikasi.')
  }

  if (outMeta.format !== 'webp') {
    throw new Error('Hasil pemrosesan gambar bukan WebP.')
  }
  if (
    (outMeta.pages || 1) > 1 ||
    outMeta.exif ||
    outMeta.icc ||
    outMeta.iptc ||
    outMeta.xmp
  ) {
    throw new Error('Metadata gambar (EXIF/ICC/IPTC/XMP) gagal dihapus.')
  }
  if (outMeta.orientation !== undefined && outMeta.orientation !== 1) {
    throw new Error('Orientasi gambar belum dinormalisasi.')
  }

  const width = Number(outMeta.width || 0)
  const height = Number(outMeta.height || 0)
  if (
    !width ||
    !height ||
    width > MAX_PHOTO_DIMENSION ||
    height > MAX_PHOTO_DIMENSION
  ) {
    throw new Error('Dimensi hasil gambar tidak valid.')
  }

  return {
    buffer: output,
    width,
    height,
    format: 'webp',
    byteLength: output.length,
  }
}

const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/

export interface DecodedImageUpload {
  buffer: Buffer
  contentType: AllowedPhotoContentType
  filename: string | null
}

/**
 * Decode kontrak upload JSON: `{ filename?, content_type, data_base64 }`.
 * Validasi ukuran string base64 (<= ~7,5 MB) dan hasil decode (<= 5 MB).
 */
export function decodeBase64ImagePayload(body: any): DecodedImageUpload {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new MediaInputError('Body permintaan tidak valid.')
  }

  const rawType = typeof body.content_type === 'string' ? body.content_type.trim().toLowerCase() : ''
  if (!ALLOWED_PHOTO_CONTENT_TYPES.includes(rawType as AllowedPhotoContentType)) {
    throw new MediaInputError('Tipe foto harus image/jpeg, image/png, atau image/webp.')
  }

  let filename: string | null = null
  if (body.filename !== undefined && body.filename !== null) {
    if (typeof body.filename !== 'string' || body.filename.length > 255) {
      throw new MediaInputError('Nama file tidak valid.')
    }
    if (/[\u0000-\u001F\u007F]/.test(body.filename)) {
      throw new MediaInputError('Nama file tidak valid.')
    }
    filename = body.filename.trim() || null
  }

  const dataBase64 = body.data_base64
  if (typeof dataBase64 !== 'string' || dataBase64.length === 0) {
    throw new MediaInputError('Data foto wajib disertakan.')
  }
  if (dataBase64.length > MAX_PHOTO_BASE64_LENGTH) {
    throw new MediaInputError('Ukuran foto terlalu besar. Maksimal 5 MB per foto.', 413)
  }
  if (dataBase64.length % 4 !== 0 || !BASE64_RE.test(dataBase64)) {
    throw new MediaInputError('Data foto tidak valid (base64).')
  }

  const buffer = Buffer.from(dataBase64, 'base64')
  if (buffer.length === 0) {
    throw new MediaInputError('Data foto kosong.')
  }
  if (buffer.length > MAX_PHOTO_FILE_BYTES) {
    throw new MediaInputError('Ukuran foto terlalu besar. Maksimal 5 MB per foto.', 413)
  }

  return {
    buffer,
    contentType: rawType as AllowedPhotoContentType,
    filename,
  }
}

export function randomMediaFilename(extension = '.webp'): string {
  return `${crypto.randomBytes(16).toString('hex')}${extension}`
}

// ---------------------------------------------------------------------------
// Penghapusan media + residu file + purge cache
// ---------------------------------------------------------------------------

/**
 * Folder media lokal (disk VPS). `INVITATION_MEDIA_DIR` (mis. `/app/public/media`
 * di container Docker) diprioritaskan sebelum fallback path relatif sumber.
 */
export function resolveMediaDir(env: Record<string, string | undefined> = process.env): string {
  const override = typeof env.INVITATION_MEDIA_DIR === 'string' ? env.INVITATION_MEDIA_DIR.trim() : ''
  if (override) return path.resolve(override)
  const moduleDir = path.dirname(fileURLToPath(import.meta.url))
  return path.resolve(moduleDir, '../../../public/media')
}

export type InvitationMediaStorage = 'local' | 'r2'

/** True bila keempat env R2 lengkap (sama dengan kondisi `s3Storage` di payload.config). */
export function isR2MediaStorageConfigured(
  env: Record<string, string | undefined> = process.env
): boolean {
  return Boolean(
    String(env.R2_BUCKET || '').trim() &&
      String(env.R2_ENDPOINT || '').trim() &&
      String(env.R2_ACCESS_KEY_ID || '').trim() &&
      String(env.R2_SECRET_ACCESS_KEY || '').trim()
  )
}

/**
 * Topologi penyimpanan media undangan aktual (hanya nama, tanpa membocorkan nilai env).
 * Keputusan produk: undangan memakai disk lokal VPS (`local`); bila `r2`, objek undangan
 * ikut tersimpan di R2 dan harus dihapus/diperiksa operator.
 */
export function resolveInvitationMediaStorage(
  env: Record<string, string | undefined> = process.env
): InvitationMediaStorage {
  return isR2MediaStorageConfigured(env) ? 'r2' : 'local'
}

interface DeleteR2Result {
  attempted: boolean
  deleted: number
  failed: number
  reason?: 'not_configured' | 'sdk_unavailable'
}

/**
 * Hapus objek media undangan di R2 (best-effort) bila env R2 lengkap:
 * original + `thumbnail` + `hero` (prefix `media/`), termasuk semua versi bila
 * bucket versioning aktif. Bila SDK tidak tersedia, log peringatan agar operator
 * menghapus manual; jalur disk lokal tidak terpengaruh. Tidak pernah log secret.
 */
async function deleteR2MediaObjects(
  filenames: string[],
  env: Record<string, string | undefined>
): Promise<DeleteR2Result> {
  if (!isR2MediaStorageConfigured(env)) {
    return { attempted: false, deleted: 0, failed: 0, reason: 'not_configured' }
  }
  const safeNames = filenames.filter(isSafeFilename)
  if (safeNames.length === 0) return { attempted: true, deleted: 0, failed: 0 }

  let sdk: any
  try {
    sdk = await import('@aws-sdk/client-s3')
  } catch {
    console.warn(
      '[invitations] R2 aktif tetapi SDK S3 tidak tersedia; objek media R2 harus dihapus/dicek operator.'
    )
    return { attempted: false, deleted: 0, failed: safeNames.length, reason: 'sdk_unavailable' }
  }

  const bucket = String(env.R2_BUCKET).trim()
  const client = new sdk.S3Client({
    region: 'auto',
    endpoint: String(env.R2_ENDPOINT).trim(),
    forcePathStyle: true,
    credentials: {
      accessKeyId: String(env.R2_ACCESS_KEY_ID).trim(),
      secretAccessKey: String(env.R2_SECRET_ACCESS_KEY).trim(),
    },
  })

  let deleted = 0
  let failed = 0
  for (const filename of safeNames) {
    const key = `media/${filename}`
    try {
      let versionObjects: Array<{ Key: string; VersionId: string }> = []
      try {
        const listed = await client.send(
          new sdk.ListObjectVersionsCommand({ Bucket: bucket, Prefix: key })
        )
        versionObjects = [
          ...(listed?.Versions || []),
          ...(listed?.DeleteMarkers || []),
        ]
          .filter((item: any) => item?.Key === key && item?.VersionId !== undefined)
          .map((item: any) => ({ Key: key, VersionId: String(item.VersionId) }))
      } catch {
        versionObjects = []
      }
      if (versionObjects.length > 0) {
        await client.send(
          new sdk.DeleteObjectsCommand({
            Bucket: bucket,
            Delete: { Objects: versionObjects, Quiet: true },
          })
        )
      } else {
        await client.send(new sdk.DeleteObjectCommand({ Bucket: bucket, Key: key }))
      }
      deleted += 1
    } catch (err: any) {
      failed += 1
      console.error(
        '[invitations] Gagal menghapus objek media R2 (best-effort):',
        err?.name || 'unknown error'
      )
    }
  }
  try {
    client.destroy?.()
  } catch {
    // abaikan
  }
  return { attempted: true, deleted, failed }
}

function isSafeFilename(filename: unknown): filename is string {
  if (typeof filename !== 'string') return false
  const value = filename.trim()
  if (!value || value.length > 255) return false
  if (value.includes('/') || value.includes('\\') || value.includes('..')) return false
  if (/[\u0000-\u001F\u007F]/.test(value)) return false
  return true
}

/**
 * Hapus file sisa (original + `thumbnail` + `hero`) di disk lokal dengan proteksi
 * path traversal. Mengembalikan jumlah file yang benar-benar dihapus & jumlah gagal.
 */
export async function removeResidualMediaFiles(
  filenames: unknown[],
  mediaDir: string
): Promise<{ removed: number; failed: number }> {
  const root = path.resolve(mediaDir)
  let removed = 0
  let failed = 0
  for (const filename of filenames) {
    if (!isSafeFilename(filename)) continue
    const target = path.resolve(root, filename.trim())
    if (!target.startsWith(root + path.sep)) continue
    try {
      await fs.promises.unlink(target)
      removed += 1
    } catch (err: any) {
      if (err?.code === 'ENOENT') continue
      failed += 1
      console.error(
        '[invitations] Gagal menghapus file media sisa:',
        err?.code || 'unknown error'
      )
    }
  }
  return { removed, failed }
}

export interface DeleteInvitationMediaOptions {
  payload: any
  media: any
  env?: Record<string, string | undefined>
  fetchImpl?: typeof fetch
  mediaDir?: string
  /** Default true; false untuk test tanpa purge. */
  purge?: boolean
}

export interface DeleteInvitationMediaResult {
  mediaId: string | number | null
  docDeleted: boolean
  filesRemoved: number
  filesFailed: number
  /** Topologi storage aktual saat penghapusan ('local' disk VPS / 'r2'). */
  storage: InvitationMediaStorage
  r2FilesDeleted: number
  r2FilesFailed: number
  cachePurge: CloudflarePurgeResult
}

/**
 * Hapus satu media undangan: dokumen Payload (overrideAccess), verifikasi & hapus
 * residu file original/thumbnail/hero di disk lokal, lalu purge cache media.
 * R2 tidak dipakai (keputusan produk: disk VPS).
 */
export async function deleteInvitationMedia(
  options: DeleteInvitationMediaOptions
): Promise<DeleteInvitationMediaResult> {
  const { payload, media } = options
  if (!payload || !media || media.id === undefined || media.id === null) {
    throw new Error('Media tidak ditemukan untuk dihapus.')
  }

  const env = options.env || process.env
  let docDeleted = false
  try {
    await payload.delete({
      collection: 'media',
      id: media.id,
      overrideAccess: true,
    })
    docDeleted = true
  } catch (err: any) {
    if (err?.status === 404) {
      docDeleted = false
    } else {
      throw err
    }
  }

  const filenames: string[] = [
    media.filename,
    media.sizes?.thumbnail?.filename,
    media.sizes?.hero?.filename,
  ].filter((name): name is string => typeof name === 'string' && name.trim() !== '')

  const storage = resolveInvitationMediaStorage(env)
  const mediaDir = options.mediaDir || resolveMediaDir(env)
  const residue = await removeResidualMediaFiles(filenames, mediaDir)

  // Bila R2 aktif di produksi, hapus objek R2 (original + thumbnail + hero + versi)
  // secara best-effort; jalur disk lokal di atas tetap berjalan.
  const r2Result = await deleteR2MediaObjects(filenames, env)

  let cachePurge: CloudflarePurgeResult = { ok: true, skipped: true, purged: 0, reason: 'no_urls' }
  if (options.purge !== false) {
    const urls = collectMediaPurgeUrls(media, env)
    cachePurge = await purgeMediaCache(urls, { env, fetchImpl: options.fetchImpl })
  }

  return {
    mediaId: media.id,
    docDeleted,
    filesRemoved: residue.removed,
    filesFailed: residue.failed,
    storage,
    r2FilesDeleted: r2Result.deleted,
    r2FilesFailed: r2Result.failed,
    cachePurge,
  }
}

// ---------------------------------------------------------------------------
// Advisory lock untuk upload/hapus/urut foto (mencegah upload paralel > 3)
// ---------------------------------------------------------------------------

function hashAdvisoryKey(input: string): number {
  let hash = 2166136261
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash | 0
}

/**
 * Serialisasi operasi media per undangan memakai `pg_advisory_lock` (session-level
 * pada koneksi pool). Bila pool tidak tersedia (mis. mock/test/DB non-Postgres),
 * fungsi tetap berjalan tanpa lock — handler tetap mengecek ulang batas foto di
 * dalam critical section. Risiko bila lock tidak tersedia: dua upload paralel
 * dapat sama-sama lolos cek awal; karena itu pengecekan ulang tetap dilakukan.
 */
export async function withMediaAdvisoryLock<T>(
  payload: any,
  invitationId: string | number,
  fn: () => Promise<T>
): Promise<T> {
  const pool = payload?.db?.pool
  if (!pool || typeof pool.connect !== 'function') {
    return fn()
  }

  let client: any = null
  try {
    client = await pool.connect()
  } catch {
    client = null
  }
  if (!client || typeof client.query !== 'function') {
    try {
      client?.release?.()
    } catch {
      // abaikan
    }
    return fn()
  }

  const lockKey = hashAdvisoryKey(`kala-invitation-media:${String(invitationId)}`)
  let locked = false
  try {
    try {
      await client.query('SELECT pg_advisory_lock($1)', [lockKey])
      locked = true
    } catch {
      locked = false
    }
    return await fn()
  } finally {
    if (locked) {
      try {
        await client.query('SELECT pg_advisory_unlock($1)', [lockKey])
      } catch {
        // abaikan; lock session akan lepas saat koneksi dikembalikan
      }
    }
    try {
      client.release()
    } catch {
      // abaikan
    }
  }
}

/** Ambil daftar id foto (relasi hasMany bisa berupa objek media atau id). */
export function extractPhotoIds(photos: unknown): Array<string | number> {
  if (!Array.isArray(photos)) return []
  const out: Array<string | number> = []
  for (const item of photos) {
    if (item === null || item === undefined) continue
    if (typeof item === 'object') {
      const id = (item as any).id
      if (id !== undefined && id !== null) out.push(id)
    } else if (typeof item === 'string' || typeof item === 'number') {
      out.push(item)
    }
  }
  return out
}

/** Ambil id pemilik media (`media.invitation`), atau null bila belum punya pemilik. */
export function extractMediaInvitationId(media: any): string | number | null {
  if (!media || typeof media !== 'object') return null
  const rel = media.invitation
  if (rel === null || rel === undefined) return null
  if (typeof rel === 'object') {
    return rel.id === undefined || rel.id === null ? null : rel.id
  }
  if (typeof rel === 'string') {
    const trimmed = rel.trim()
    return trimmed === '' ? null : trimmed
  }
  if (typeof rel === 'number') return rel
  return null
}

/** True bila media tidak punya pemilik undangan (media pustaka/admin legacy). */
export function mediaHasNoInvitation(media: any): boolean {
  return extractMediaInvitationId(media) === null
}

/** True bila `media.invitation` menunjuk undangan `invitationId`. */
export function mediaBelongsToInvitation(media: any, invitationId: string | number): boolean {
  const owner = extractMediaInvitationId(media)
  return owner !== null && String(owner) === String(invitationId)
}

/**
 * Kumpulkan dokumen media milik undangan untuk purge/hapus:
 * gabungan query `media where invitation = invitationId` DAN relasi `invitation.photos`
 * (media pustaka yang dipilih admin lewat `photos` dapat belum punya `media.invitation`).
 * Diduplikasi berdasarkan id. Media yang terlanjur menunjuk undangan lain dilewati
 * agar tidak menghapus media milik undangan lain. Aman bila dokumen sudah tidak ada.
 */
export async function findInvitationMediaDocs(
  payload: any,
  invitationId: string | number,
  photos: unknown
): Promise<any[]> {
  const byId = new Map<string, any>()

  if (payload && typeof payload.find === 'function') {
    const mediaRes = await payload.find({
      collection: 'media',
      where: { invitation: { equals: invitationId } },
      limit: 1000,
      depth: 0,
      overrideAccess: true,
    })
    for (const media of mediaRes?.docs || []) {
      if (media && media.id !== undefined && media.id !== null) {
        byId.set(String(media.id), media)
      }
    }

    const photoIds = extractPhotoIds(photos)
    const missingIds = photoIds.filter((id) => !byId.has(String(id)))
    if (missingIds.length > 0) {
      try {
        const photoRes = await payload.find({
          collection: 'media',
          where: { id: { in: missingIds } },
          limit: missingIds.length,
          depth: 0,
          overrideAccess: true,
        })
        const docs: any[] = photoRes?.docs || []
        const foundIds = new Set<string>()
        for (const media of docs) {
          if (!media || media.id === undefined || media.id === null) continue
          foundIds.add(String(media.id))
          const owner = extractMediaInvitationId(media)
          if (owner !== null && String(owner) !== String(invitationId)) {
            console.warn(
              '[invitations] Media di invitation.photos milik undangan lain dilewati saat purge.'
            )
            continue
          }
          byId.set(String(media.id), media)
        }
      } catch (err: any) {
        console.error(
          '[invitations] Gagal memuat media dari invitation.photos:',
          err?.message || 'unknown error'
        )
      }
    }
  }

  return Array.from(byId.values())
}
