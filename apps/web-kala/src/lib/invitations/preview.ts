/**
 * Helper murni untuk Pratinjau Langsung (live preview) editor undangan.
 *
 * Dipakai bersama oleh:
 * - editor (`undangan-editor.ts`) untuk menyusun payload tampilan yang aman
 *   (tanpa token/customer_name/hash/data internal),
 * - iframe pratinjau (`undangan-preview.ts`) untuk memvalidasi pesan
 *   `postMessage` dan menurunkan nilai tampilan,
 * - route SSR `/undangan/edit/pratinjau` untuk view model default,
 * - unit test.
 *
 * Semua fungsi murni (tanpa DOM/fetch). Tidak ada penyimpanan/network.
 */
import {
  EDITOR_LIMITS,
  resolveEditorPhotoUrl,
  type EditorFormValues,
  type EditorPhoto,
} from './editor-common';
import {
  collapseWhitespace,
  formatEventTime,
  formatTanggalIndonesia,
  sanitizeMapsUrl,
  titleCaseGuest,
} from './format';
import { parseEventStartWibMs } from './countdown';
import {
  buildInitials,
  normalizeTemplateId,
  type InvitationTemplateId,
} from './templates';
import type { InvitationViewModel } from './view';

export const PREVIEW_MESSAGE_TYPE = 'kala-preview:update';
export const PREVIEW_FRAME_PATH = '/undangan/edit/pratinjau/';
export const PREVIEW_GENERAL_GREETING = 'Bapak/Ibu/Saudara/i';

export interface PreviewPhoto {
  id: string | number;
  alt: string;
  url: string;
  thumbnail_url: string;
  hero_url: string;
}

export interface PreviewPayload {
  template_id: string;
  event_title: string;
  celebrated_name: string;
  event_date: string;
  event_time: string;
  location_name: string;
  maps_url: string;
  opening_text: string;
  greeting_text: string;
  closing_text: string;
  tagline: string;
  quote_text: string;
  quote_source: string;
  dress_code: string;
  photos: PreviewPhoto[];
  guest_display: string;
}

export interface BuildPreviewPayloadInput {
  values: EditorFormValues;
  photos?: EditorPhoto[];
  guestName?: string;
  mediaBase?: string;
}

/**
 * Validasi URL foto untuk iframe pratinjau: hanya `http(s)://` (https, atau
 * http localhost untuk dev) dan path internal same-origin (`/...`, bukan `//`).
 * Skema lain (`javascript:`, `data:`, dll.) ditolak.
 */
export function sanitizePreviewUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const value = raw.trim();
  if (!value || value.length > 2000) return '';
  if (/[\u0000-\u001f\u007f]/.test(value)) return '';
  if (/^https?:\/\//i.test(value)) {
    try {
      const parsed = new URL(value);
      if (parsed.protocol === 'https:') return parsed.href;
      const host = parsed.hostname.toLowerCase();
      if (parsed.protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1')) {
        return parsed.href;
      }
    } catch {
      return '';
    }
    return '';
  }
  if (value.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(value)) return '';
  if (!value.startsWith('/')) return '';
  if (value.includes('..') || value.includes('\\')) return '';
  return value;
}

function limitText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

function limitLine(value: unknown, max: number): string {
  return collapseWhitespace(String(value ?? '')).slice(0, max);
}

/**
 * Susun payload pratinjau dari isian form + foto sesi + nama tamu.
 * Hanya memuat field tampilan; tidak pernah menyertakan token, customer_name,
 * customer_slug, hash, atau data internal lain.
 */
export function buildPreviewPayload(input: BuildPreviewPayloadInput): PreviewPayload {
  const values = input.values;
  const mediaBase = typeof input.mediaBase === 'string' ? input.mediaBase : '';
  const photos = Array.isArray(input.photos) ? input.photos.slice(0, EDITOR_LIMITS.maxPhotos) : [];
  return {
    template_id: normalizeTemplateId(values.template_id),
    event_title: limitText(values.event_title, EDITOR_LIMITS.eventTitle),
    celebrated_name: limitText(values.celebrated_name, EDITOR_LIMITS.celebratedName),
    event_date: limitText(values.event_date, 10),
    event_time: limitText(values.event_time, 8),
    location_name: limitText(values.location_name, EDITOR_LIMITS.locationName),
    maps_url: limitText(values.maps_url, EDITOR_LIMITS.mapsUrl),
    opening_text: limitText(values.opening_text, EDITOR_LIMITS.openingText),
    greeting_text: limitText(values.greeting_text, EDITOR_LIMITS.greetingText),
    closing_text: limitText(values.closing_text, EDITOR_LIMITS.closingText),
    tagline: limitText(values.tagline, EDITOR_LIMITS.tagline),
    quote_text: limitText(values.quote_text, EDITOR_LIMITS.quoteText),
    quote_source: limitText(values.quote_source, EDITOR_LIMITS.quoteSource),
    dress_code: limitText(values.dress_code, EDITOR_LIMITS.dressCode),
    photos: photos.map((photo) => ({
      id: typeof photo.id === 'string' || typeof photo.id === 'number' ? photo.id : '',
      alt: limitLine(photo.alt, 120),
      url: resolveEditorPhotoUrl(photo.url, mediaBase),
      thumbnail_url: resolveEditorPhotoUrl(photo.thumbnail_url, mediaBase),
      hero_url: resolveEditorPhotoUrl(photo.hero_url, mediaBase),
    })),
    guest_display: titleCaseGuest(limitText(input.guestName, EDITOR_LIMITS.guestName)),
  };
}

/**
 * Validasi & normalisasi payload yang diterima iframe via `postMessage`.
 * Bentuk tidak dikenal → null (pesan diabaikan).
 */
export function parsePreviewPayload(raw: unknown): PreviewPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.template_id !== 'string' || obj.template_id.length > 64) return null;

  const rawPhotos = Array.isArray(obj.photos) ? obj.photos.slice(0, EDITOR_LIMITS.maxPhotos) : [];
  const photos: PreviewPhoto[] = [];
  for (const item of rawPhotos) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const p = item as Record<string, unknown>;
    const id =
      typeof p.id === 'string'
        ? p.id.slice(0, 64)
        : typeof p.id === 'number' && Number.isFinite(p.id)
          ? p.id
          : '';
    const alt = typeof p.alt === 'string' ? collapseWhitespace(p.alt).slice(0, 120) : '';
    const photo: PreviewPhoto = {
      id,
      alt,
      url: sanitizePreviewUrl(p.url),
      thumbnail_url: sanitizePreviewUrl(p.thumbnail_url),
      hero_url: sanitizePreviewUrl(p.hero_url),
    };
    if (!photo.url && !photo.thumbnail_url && !photo.hero_url) continue;
    photos.push(photo);
  }

  return {
    template_id: normalizeTemplateId(obj.template_id),
    event_title: limitText(obj.event_title, EDITOR_LIMITS.eventTitle),
    celebrated_name: limitText(obj.celebrated_name, EDITOR_LIMITS.celebratedName),
    event_date: limitText(obj.event_date, 10),
    event_time: limitText(obj.event_time, 8),
    location_name: limitText(obj.location_name, EDITOR_LIMITS.locationName),
    maps_url: limitText(obj.maps_url, EDITOR_LIMITS.mapsUrl),
    opening_text: limitText(obj.opening_text, EDITOR_LIMITS.openingText),
    greeting_text: limitText(obj.greeting_text, EDITOR_LIMITS.greetingText),
    closing_text: limitText(obj.closing_text, EDITOR_LIMITS.closingText),
    tagline: limitText(obj.tagline, EDITOR_LIMITS.tagline),
    quote_text: limitText(obj.quote_text, EDITOR_LIMITS.quoteText),
    quote_source: limitText(obj.quote_source, EDITOR_LIMITS.quoteSource),
    dress_code: limitText(obj.dress_code, EDITOR_LIMITS.dressCode),
    photos,
    guest_display: titleCaseGuest(limitText(obj.guest_display, EDITOR_LIMITS.guestName)),
  };
}

export interface PreviewDisplayPhoto {
  src: string;
  alt: string;
}

export interface PreviewDisplay {
  templateId: InvitationTemplateId;
  title: string;
  celebratedName: string;
  dateText: string;
  timeText: string;
  eventStartIso: string;
  locationName: string;
  mapsUrl: string;
  openingText: string;
  greetingText: string;
  closingText: string;
  tagline: string;
  quoteText: string;
  quoteSource: string;
  dressCode: string;
  photos: PreviewDisplayPhoto[];
  guestDisplay: string;
  initials: string;
}

/** Turunkan nilai tampilan (format tanggal/jam WIB, maps, foto) dari payload. */
export function derivePreviewDisplay(payload: PreviewPayload): PreviewDisplay {
  const photos: PreviewDisplayPhoto[] = [];
  for (const photo of payload.photos.slice(0, EDITOR_LIMITS.maxPhotos)) {
    const src =
      sanitizePreviewUrl(photo.hero_url) ||
      sanitizePreviewUrl(photo.url) ||
      sanitizePreviewUrl(photo.thumbnail_url);
    if (!src) continue;
    photos.push({
      src,
      alt: collapseWhitespace(photo.alt) || `Foto ${photos.length + 1}`,
    });
  }

  const eventStartMs = parseEventStartWibMs(payload.event_date, payload.event_time);
  const eventStartIso = eventStartMs === null ? '' : new Date(eventStartMs).toISOString();
  const title = collapseWhitespace(payload.event_title) || 'Undangan Digital Kala';
  const celebratedName = collapseWhitespace(payload.celebrated_name);

  return {
    templateId: normalizeTemplateId(payload.template_id),
    title,
    celebratedName,
    dateText: formatTanggalIndonesia(payload.event_date),
    timeText: formatEventTime(payload.event_time),
    eventStartIso,
    locationName: collapseWhitespace(payload.location_name),
    mapsUrl: sanitizeMapsUrl(payload.maps_url),
    openingText: String(payload.opening_text || '').trim(),
    greetingText: String(payload.greeting_text || '').trim(),
    closingText: String(payload.closing_text || '').trim(),
    tagline: collapseWhitespace(payload.tagline),
    quoteText: String(payload.quote_text || '').trim(),
    quoteSource: collapseWhitespace(payload.quote_source),
    dressCode: collapseWhitespace(payload.dress_code),
    photos,
    guestDisplay: titleCaseGuest(collapseWhitespace(payload.guest_display)),
    initials: buildInitials(celebratedName || title),
  };
}

export interface PreviewViewModelOptions {
  origin?: string;
  fallbackPhotoSrc?: string;
}

/**
 * View model untuk render SSR route pratinjau (data default/placeholder,
 * bukan data CMS). `customerSlug` kosong sehingga tidak ada RSVP aktif.
 */
export function buildPreviewViewModel(
  payload: PreviewPayload,
  options: PreviewViewModelOptions = {}
): InvitationViewModel {
  const display = derivePreviewDisplay(payload);
  let fallbackSrc = options.fallbackPhotoSrc || '';
  if (!fallbackSrc) {
    let origin = 'https://kalababyspa.com';
    try {
      const parsed = new URL(String(options.origin || origin));
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') origin = parsed.origin;
    } catch {
      // pakai fallback default
    }
    fallbackSrc = `${origin}/images/og-kala-homecare.png`;
  }
  const fallbackPhoto = { src: fallbackSrc, alt: 'Kala Moms and Baby Spa' };
  const photos = display.photos;
  return {
    templateId: display.templateId,
    title: display.title,
    celebratedName: display.celebratedName,
    greetingLine: display.guestDisplay
      ? `Kepada Yth. ${display.guestDisplay}`
      : `Kepada Yth. ${PREVIEW_GENERAL_GREETING}`,
    guestDisplay: display.guestDisplay,
    dateText: display.dateText,
    timeText: display.timeText,
    eventStartIso: display.eventStartIso,
    locationName: display.locationName,
    mapsUrl: display.mapsUrl,
    openingText: display.openingText,
    greetingText: display.greetingText,
    closingText: display.closingText,
    tagline: display.tagline,
    quoteText: display.quoteText,
    quoteSource: display.quoteSource,
    dressCode: display.dressCode,
    photos,
    heroPhoto: photos[0] || null,
    fallbackPhoto,
    ctaUrl: '#',
    ctaClickPath: '#',
    customerSlug: '',
    purgeDateText: '',
    rsvps: [],
  };
}

/** Data placeholder awal route pratinjau (semua section tampil sebelum update). */
export const DEFAULT_PREVIEW_PAYLOAD: PreviewPayload = {
  template_id: 'kala-01',
  event_title: 'Undangan Digital Kala',
  celebrated_name: 'Nama yang Dirayakan',
  event_date: '2027-12-31',
  event_time: '10.00',
  location_name: 'Nama Lokasi Acara',
  maps_url: 'https://maps.google.com/?q=Kala+Moms+and+Baby+Spa',
  opening_text: 'Teks pembuka undangan akan tampil di sini.',
  greeting_text: 'Teks ucapan dan doa akan tampil di sini.',
  closing_text: 'Teks penutup undangan akan tampil di sini.',
  tagline: 'Undangan Digital',
  quote_text: 'Kutipan pembuka undangan akan tampil di sini.',
  quote_source: 'Sumber kutipan',
  dress_code: 'Dress code acara',
  photos: [],
  guest_display: '',
};
