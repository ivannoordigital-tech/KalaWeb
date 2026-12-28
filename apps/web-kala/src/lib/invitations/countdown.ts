/**
 * Helper murni untuk countdown acara undangan `kala-01`.
 *
 * Tanggal acara berasal dari CMS sebagai `YYYY-MM-DD` dan jam sebagai `HH.mm`
 * (keduanya waktu WIB / Asia/Jakarta, UTC+7). Perhitungan dilakukan dalam UTC
 * absolut agar hasilnya sama di zona waktu perangkat tamu mana pun.
 */

import { collapseWhitespace } from './format';

export const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

export interface CountdownValue {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

export type CountdownResult =
  | { status: 'upcoming'; remainingMs: number; value: CountdownValue }
  | { status: 'past'; remainingMs: 0; value: null }
  | { status: 'invalid'; remainingMs: 0; value: null };

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^([01]\d|2[0-3])[.:]([0-5]\d)$/;

/**
 * Ubah tanggal `YYYY-MM-DD` + jam opsional `HH.mm`/`HH:mm` (WIB) menjadi
 * epoch milidetik UTC. Jam kosong dianggap 00.00 WIB. Input tidak valid → null.
 */
export function parseEventStartWibMs(dateStr: unknown, timeStr?: unknown): number | null {
  const dateRaw = collapseWhitespace(dateStr);
  const dateMatch = DATE_PATTERN.exec(dateRaw);
  if (!dateMatch) return null;

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;

  // Validasi tanggal kalender nyata (tolak 2026-02-30, bulan 13, dll).
  const calendar = new Date(Date.UTC(year, month - 1, day, 0, 0, 0));
  if (
    calendar.getUTCFullYear() !== year ||
    calendar.getUTCMonth() !== month - 1 ||
    calendar.getUTCDate() !== day
  ) {
    return null;
  }

  let hour = 0;
  let minute = 0;
  const timeRaw = collapseWhitespace(timeStr);
  if (timeRaw) {
    const timeMatch = TIME_PATTERN.exec(timeRaw);
    if (!timeMatch) return null;
    hour = Number(timeMatch[1]);
    minute = Number(timeMatch[2]);
  }

  const utcMs = Date.UTC(year, month - 1, day, hour, minute, 0) - WIB_OFFSET_MS;
  return Number.isFinite(utcMs) ? utcMs : null;
}

/** Parse ISO timestamp dari atribut `data-*`; invalid → null. */
export function parseEventStartIso(value: unknown): number | null {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Hitung sisa waktu menuju acara. Acara tepat di waktu sekarang atau sudah
 * lewat → `past` (tidak pernah menghasilkan angka negatif).
 */
export function computeCountdown(targetMs: unknown, nowMs: unknown): CountdownResult {
  const target = typeof targetMs === 'number' ? targetMs : Number.NaN;
  const now = typeof nowMs === 'number' ? nowMs : Number.NaN;
  if (!Number.isFinite(target) || !Number.isFinite(now)) {
    return { status: 'invalid', remainingMs: 0, value: null };
  }

  const remainingMs = target - now;
  if (remainingMs <= 0) {
    return { status: 'past', remainingMs: 0, value: null };
  }

  const totalSeconds = Math.floor(remainingMs / 1000);
  return {
    status: 'upcoming',
    remainingMs,
    value: {
      days: Math.floor(totalSeconds / 86400),
      hours: Math.floor((totalSeconds % 86400) / 3600),
      minutes: Math.floor((totalSeconds % 3600) / 60),
      seconds: totalSeconds % 60,
    },
  };
}

/** Format angka unit countdown menjadi minimal 2 digit (mis. 7 → "07"). */
export function padCountdownUnit(value: unknown): string {
  const num =
    typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  return String(num).padStart(2, '0');
}
