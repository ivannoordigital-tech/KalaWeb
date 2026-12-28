import {
  INVITATION_DRAFT_TTL_DAYS,
  INVITATION_PURGE_OFFSET_DAYS,
} from './constants'

/**
 * Util waktu Undangan Digital Kala.
 *
 * Zona waktu acuan: WIB (Asia/Jakarta, UTC+7, tanpa DST).
 * Semua perhitungan tanggal tidak boleh bergantung pada timezone server.
 * `event_date` selalu berupa string tanggal `YYYY-MM-DD` (tanpa komponen jam).
 */

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/
const WIB_TIME_ZONE = 'Asia/Jakarta'

export function isValidDateOnly(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_ONLY_RE.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(year, month - 1, day))
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  )
}

/**
 * Tanggal hari ini menurut WIB dalam format `YYYY-MM-DD`.
 */
export function todayWib(now: Date = new Date()): string {
  // Intl 'en-CA' menghasilkan format YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: WIB_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

/**
 * Menambahkan (atau mengurangi) sejumlah hari kalender pada tanggal `YYYY-MM-DD`.
 * Murni aritmetika kalender UTC; tidak terpengaruh timezone server.
 */
export function addDaysWib(dateStr: string, days: number): string {
  if (!isValidDateOnly(dateStr)) {
    throw new Error(`Tanggal tidak valid (format YYYY-MM-DD): ${String(dateStr)}`)
  }
  const [year, month, day] = dateStr.split('-').map(Number)
  const dt = new Date(Date.UTC(year, month - 1, day + Math.trunc(days)))
  const yy = String(dt.getUTCFullYear()).padStart(4, '0')
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(dt.getUTCDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

/**
 * Instant akhir hari WIB (23:59:59.999 WIB) untuk tanggal `YYYY-MM-DD`.
 * Karena WIB = UTC+7, 23:59:59.999 WIB = 16:59:59.999 UTC pada tanggal yang sama.
 */
export function endOfDayWib(dateStr: string): Date {
  if (!isValidDateOnly(dateStr)) {
    throw new Error(`Tanggal tidak valid (format YYYY-MM-DD): ${String(dateStr)}`)
  }
  const [year, month, day] = dateStr.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day, 16, 59, 59, 999))
}

/**
 * `purge_at = event_date + 60 hari pukul 23:59:59 WIB (akhir hari ke-60)`.
 */
export function computePurgeAt(eventDate: string): Date {
  return endOfDayWib(addDaysWib(eventDate, INVITATION_PURGE_OFFSET_DAYS))
}

/**
 * `draft_expires_at = updated_at + 30 hari`.
 */
export function computeDraftExpiresAt(from: Date = new Date()): Date {
  return new Date(from.getTime() + INVITATION_DRAFT_TTL_DAYS * 24 * 60 * 60 * 1000)
}

/**
 * Apakah tanggal acara (YYYY-MM-DD) sudah lewat dibanding hari ini WIB.
 */
export function isBeforeTodayWib(dateStr: string, now: Date = new Date()): boolean {
  if (!isValidDateOnly(dateStr)) return false
  return dateStr < todayWib(now)
}

export function isOnOrAfterTodayWib(dateStr: string, now: Date = new Date()): boolean {
  if (!isValidDateOnly(dateStr)) return false
  return dateStr >= todayWib(now)
}
