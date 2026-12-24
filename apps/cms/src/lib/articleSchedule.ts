/**
 * Helper murni (client-safe) untuk aturan "Tanggal Terbit = jadwal terbit".
 * Artikel dengan Tanggal Terbit di masa depan otomatis dijadwalkan terbit.
 */
export function parsePublishDate(value: unknown): Date | null {
  if (!value) return null
  const d = value instanceof Date ? value : new Date(String(value))
  return Number.isFinite(d.getTime()) ? d : null
}

export function isFuturePublishDate(value: unknown, now: number = Date.now()): boolean {
  const d = parsePublishDate(value)
  return Boolean(d && d.getTime() > now)
}

export function toDateTimeLocalValue(value: unknown): string {
  const d = parsePublishDate(value)
  if (!d) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
