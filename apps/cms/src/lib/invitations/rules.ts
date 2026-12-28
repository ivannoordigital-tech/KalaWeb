import { APIError } from 'payload'
import {
  DEFAULT_TEMPLATE_ID,
  INVITATION_STATUSES,
  TEMPLATE_IDS,
  type InvitationStatus,
} from './constants'
import {
  computeDraftExpiresAt,
  computePurgeAt,
  isBeforeTodayWib,
  isValidDateOnly,
} from './wib'
import { isAllowedMapsUrl } from './validators'

/**
 * Logika murni aturan undangan (mudah diuji tanpa DB).
 * Hook koleksi & endpoint memakai fungsi-fungsi ini.
 */

export interface InvitationSnapshot {
  id?: string | number
  customerSlug?: string | null
  status?: InvitationStatus | string | null
  eventDate?: string | null
  eventTitle?: string | null
  celebratedName?: string | null
  locationName?: string | null
  mapsUrl?: string | null
  publishedAt?: string | Date | null
  purgeAt?: string | Date | null
}

export function assertSlugMutable(
  originalDoc: InvitationSnapshot | null | undefined,
  nextSlug: string | null | undefined
): void {
  if (!originalDoc) return
  if (originalDoc.status !== 'published') return
  if (nextSlug === null || nextSlug === undefined) return
  if (nextSlug !== originalDoc.customerSlug) {
    throw new APIError(
      'Slug pelanggan tidak dapat diubah setelah undangan dipublikasikan.',
      400
    )
  }
}

export function assertStatusChangeAllowed(
  originalStatus: string | null | undefined,
  nextStatus: string | null | undefined,
  allowSystem: boolean
): void {
  if (!nextStatus) return
  if (!INVITATION_STATUSES.includes(nextStatus as InvitationStatus)) {
    throw new APIError('Status undangan tidak dikenal.', 400)
  }
  if (!originalStatus || originalStatus === nextStatus) return
  if (!allowSystem) {
    throw new APIError(
      'Status undangan hanya dapat diubah melalui alur publish/purge.',
      403
    )
  }
  // Tidak ada alur unpublish di Fase 1.
  if (originalStatus === 'published' && nextStatus === 'draft') {
    throw new APIError('Undangan yang sudah dipublikasikan tidak dapat dikembalikan ke draft.', 400)
  }
}

export interface DerivedSchedule {
  status: InvitationStatus
  purgeAt: string | null
  draftExpiresAt: string | null
  publishedAt: string | null
}

/**
 * Menurunkan field sistem berdasarkan status & event_date:
 * - published: purge_at = event_date + 60 hari 23:59:59 WIB; published_at diisi sekali;
 *   draft_expires_at = null.
 * - draft: purge_at = null; draft_expires_at = now + 30 hari; published_at dipertahankan jika ada.
 */
export function deriveInvitationSchedule(params: {
  status: InvitationStatus
  eventDate?: string | null
  original?: InvitationSnapshot | null
  now?: Date
}): DerivedSchedule {
  const { status, eventDate, original } = params
  const now = params.now || new Date()

  if (status === 'published') {
    if (!eventDate || !isValidDateOnly(eventDate)) {
      throw new APIError(
        'Tanggal acara wajib diisi dengan format YYYY-MM-DD untuk undangan yang dipublikasikan.',
        400
      )
    }
    const existingPublishedAt = original?.publishedAt
      ? new Date(original.publishedAt).toISOString()
      : null
    return {
      status,
      purgeAt: computePurgeAt(eventDate).toISOString(),
      draftExpiresAt: null,
      publishedAt: existingPublishedAt || now.toISOString(),
    }
  }

  return {
    status: 'draft',
    purgeAt: null,
    draftExpiresAt: computeDraftExpiresAt(now).toISOString(),
    publishedAt: original?.publishedAt ? new Date(original.publishedAt).toISOString() : null,
  }
}

export interface PublishReadiness {
  valid: boolean
  errors: string[]
}

/**
 * Validasi kelengkapan data saat publish (dipakai endpoint editor publish).
 */
export function validatePublishReadiness(
  doc: InvitationSnapshot | null | undefined,
  now: Date = new Date()
): PublishReadiness {
  const errors: string[] = []
  if (!doc) {
    return { valid: false, errors: ['Undangan tidak ditemukan.'] }
  }

  if (!doc.eventTitle || !String(doc.eventTitle).trim()) {
    errors.push('Judul acara wajib diisi sebelum publish.')
  }
  if (!doc.celebratedName || !String(doc.celebratedName).trim()) {
    errors.push('Nama yang dirayakan wajib diisi sebelum publish.')
  }
  if (!doc.eventDate || !isValidDateOnly(doc.eventDate)) {
    errors.push('Tanggal acara wajib diisi dengan format YYYY-MM-DD sebelum publish.')
  } else if (isBeforeTodayWib(doc.eventDate, now)) {
    errors.push('Tanggal acara tidak boleh tanggal yang sudah lewat (hari ini WIB).')
  }
  if (!doc.locationName || !String(doc.locationName).trim()) {
    errors.push('Nama lokasi wajib diisi sebelum publish.')
  }
  if (!doc.mapsUrl || !isAllowedMapsUrl(doc.mapsUrl)) {
    errors.push('Link Google Maps yang valid (https://) wajib diisi sebelum publish.')
  }

  return { valid: errors.length === 0, errors }
}

export interface CustomerDateChangeCheck {
  allowed: boolean
  error?: string
}

/**
 * Aturan ubah tanggal acara oleh pelanggan (endpoint editor):
 * - Draft: boleh tanpa tanggal (kosong/null), atau tanggal valid >= hari ini WIB;
 *   tanggal lampau ditolak walau masih draft (keputusan pemilik).
 * - Published: tanggal tidak boleh < hari ini WIB; jika tanggal acara saat ini sudah lewat,
 *   pelanggan tidak boleh mengubah tanggal (hubungi admin).
 * Admin lewat admin UI tidak dibatasi oleh aturan endpoint pelanggan ini.
 */
export function checkCustomerEventDateChange(params: {
  status?: string | null
  currentEventDate?: string | null
  newEventDate?: string | null
  now?: Date
}): CustomerDateChangeCheck {
  const now = params.now || new Date()
  const { status, currentEventDate, newEventDate } = params
  const normalizedNew =
    newEventDate === null || newEventDate === undefined ? '' : String(newEventDate).trim()

  if (status !== 'published') {
    if (normalizedNew && !isValidDateOnly(normalizedNew)) {
      return { allowed: false, error: 'Format tanggal acara harus YYYY-MM-DD.' }
    }
    if (normalizedNew && isBeforeTodayWib(normalizedNew, now)) {
      return {
        allowed: false,
        error: 'Tanggal acara tidak boleh tanggal yang sudah lewat (hari ini WIB).',
      }
    }
    return { allowed: true }
  }

  if (!normalizedNew || !isValidDateOnly(normalizedNew)) {
    return { allowed: false, error: 'Tanggal acara wajib diisi untuk undangan yang sudah dipublikasikan.' }
  }

  if (currentEventDate && isValidDateOnly(currentEventDate)) {
    if (currentEventDate === normalizedNew) return { allowed: true }
    if (isBeforeTodayWib(currentEventDate, now)) {
      return {
        allowed: false,
        error: 'Tanggal acara sudah lewat. Hubungi admin Kala untuk mengubah tanggal.',
      }
    }
  }

  if (isBeforeTodayWib(normalizedNew, now)) {
    return { allowed: false, error: 'Tanggal acara tidak boleh tanggal yang sudah lewat.' }
  }

  return { allowed: true }
}

export function resolveTemplateId(value: unknown): string {
  if (typeof value === 'string' && TEMPLATE_IDS.includes(value.trim() as any)) {
    return value.trim()
  }
  return DEFAULT_TEMPLATE_ID
}
