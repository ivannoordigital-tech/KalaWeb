/**
 * Proyeksi DTO publik CMS → view model template `kala-01`.
 * Semua teks ditampilkan via escaping Astro (tanpa `set:html`).
 */
import type { PublicInvitationDto } from './cms';
import { parseEventStartWibMs } from './countdown';
import { normalizeTemplateId } from './templates';
import {
  collapseWhitespace,
  formatEventTime,
  formatTanggalIndonesia,
  isValidCustomerSlug,
  sanitizeMapsUrl,
  titleCaseGuest,
} from './format';
import {
  attendanceLabel,
  formatRsvpDateWib,
  rsvpPurgeDeadlineText,
  type RsvpAttendance,
} from './rsvp';
import {
  DEFAULT_OG_IMAGE_PATH,
  normalizeOrigin,
  resolveAbsoluteUrl,
  resolveCtaUrl,
} from './url';

export interface InvitationViewPhoto {
  src: string;
  alt: string;
}

export interface InvitationViewRsvp {
  name: string;
  attendance: RsvpAttendance;
  attendanceLabel: string;
  message: string;
  dateText: string;
}

export interface InvitationViewModel {
  templateId: string;
  title: string;
  celebratedName: string;
  greetingLine: string;
  guestDisplay: string;
  dateText: string;
  timeText: string;
  /** Timestamp mulai acara (ISO UTC) turunan dari tanggal+jam WIB; "" bila tidak valid. */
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
  photos: InvitationViewPhoto[];
  heroPhoto: InvitationViewPhoto | null;
  fallbackPhoto: InvitationViewPhoto;
  ctaUrl: string;
  /** Path same-origin untuk hitung klik footer (Fase 5); fallback ke CTA bila slug invalid. */
  ctaClickPath: string;
  customerSlug: string;
  purgeDateText: string;
  rsvps: InvitationViewRsvp[];
}

export interface BuildInvitationViewInput {
  dto: PublicInvitationDto;
  origin: string;
  runtimeEnv?: any;
  guestDisplay?: string;
}

export const GENERAL_GREETING = 'Kepada Yth. Bapak/Ibu/Saudara/i';

export function buildInvitationViewModel(input: BuildInvitationViewInput): InvitationViewModel {
  const { dto, origin, runtimeEnv } = input;
  const baseOrigin = normalizeOrigin(origin) || 'https://kalababyspa.com';
  // Defense-in-depth: nama tamu selalu dinormalisasi ulang (hanya a-z0-9 + spasi).
  const guestDisplay = titleCaseGuest(collapseWhitespace(input.guestDisplay));

  const photos: InvitationViewPhoto[] = [];
  for (const raw of Array.isArray(dto.photos) ? dto.photos.slice(0, 6) : []) {
    if (!raw) continue;
    const src = resolveAbsoluteUrl(raw.hero_url || raw.url, baseOrigin, runtimeEnv);
    if (!src) continue;
    photos.push({
      src,
      alt: collapseWhitespace(raw.alt) || `Foto ${photos.length + 1}`,
    });
    if (photos.length >= 6) break;
  }

  const rawRsvps = Array.isArray(dto.rsvps) ? dto.rsvps.slice(0, 200) : [];
  const rsvps: InvitationViewRsvp[] = [];
  for (const raw of rawRsvps) {
    if (!raw || typeof raw !== 'object') continue;
    if (raw.attendance !== 'hadir' && raw.attendance !== 'tidak_hadir') continue;
    rsvps.push({
      name: collapseWhitespace(raw.guest_name),
      attendance: raw.attendance,
      attendanceLabel: attendanceLabel(raw.attendance),
      message: String(raw.message || '').trim(),
      dateText: formatRsvpDateWib(raw.created_at),
    });
  }

  const customerSlug = isValidCustomerSlug(dto.customer_slug) ? dto.customer_slug : '';
  const ctaUrl = resolveCtaUrl(runtimeEnv);
  const eventStartMs = parseEventStartWibMs(dto.event_date, dto.event_time);
  const eventStartIso = eventStartMs === null ? '' : new Date(eventStartMs).toISOString();

  return {
    templateId: normalizeTemplateId(dto.template_id),
    title: collapseWhitespace(dto.event_title) || 'Undangan Digital Kala',
    celebratedName: collapseWhitespace(dto.celebrated_name),
    greetingLine: guestDisplay ? `Kepada Yth. ${guestDisplay}` : GENERAL_GREETING,
    guestDisplay,
    dateText: formatTanggalIndonesia(dto.event_date),
    timeText: formatEventTime(dto.event_time),
    eventStartIso,
    locationName: collapseWhitespace(dto.location_name),
    mapsUrl: sanitizeMapsUrl(dto.maps_url),
    openingText: String(dto.opening_text || '').trim(),
    greetingText: String(dto.greeting_text || '').trim(),
    closingText: String(dto.closing_text || '').trim(),
    tagline: collapseWhitespace(dto.tagline),
    quoteText: String(dto.quote_text || '').trim(),
    quoteSource: collapseWhitespace(dto.quote_source),
    dressCode: collapseWhitespace(dto.dress_code),
    photos,
    heroPhoto: photos[0] || null,
    fallbackPhoto: {
      src: `${baseOrigin}${DEFAULT_OG_IMAGE_PATH}`,
      alt: 'Kala Moms and Baby Spa',
    },
    ctaUrl,
    ctaClickPath: customerSlug
      ? `/undangan/klik/${encodeURIComponent(customerSlug)}`
      : ctaUrl,
    customerSlug,
    purgeDateText: rsvpPurgeDeadlineText(dto.purge_at),
    rsvps,
  };
}
