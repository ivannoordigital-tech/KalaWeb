/**
 * Builder meta OG/canonical halaman publik undangan.
 * - Semua URL absolut memakai origin request.
 * - canonical & og:url TIDAK pernah memuat nama tamu.
 * - og:title/og:description tidak memuat nama tamu (tamu tidak disimpan).
 */
import type { PublicInvitationDto } from './cms';
import {
  META_DESCRIPTION_MAX_LENGTH,
  collapseWhitespace,
  formatEventTime,
  formatTanggalIndonesia,
  truncateText,
} from './format';
import { DEFAULT_OG_IMAGE_PATH, buildPublicUrl, normalizeOrigin, resolveAbsoluteUrl } from './url';

export interface InvitationMeta {
  title: string;
  description: string;
  canonical: string;
  ogImage: string;
  ogType: 'website';
}

export interface BuildInvitationMetaInput {
  origin: string;
  dto: PublicInvitationDto;
  runtimeEnv?: any;
}

export function buildInvitationDescription(dto: PublicInvitationDto): string {
  const title = collapseWhitespace(dto.event_title) || 'Undangan Digital Kala';
  const celebrated = collapseWhitespace(dto.celebrated_name);
  const dateText = formatTanggalIndonesia(dto.event_date);
  const timeText = formatEventTime(dto.event_time);
  const location = collapseWhitespace(dto.location_name);

  const head = celebrated ? `${title} — ${celebrated}` : title;
  const details = [dateText, timeText, location].filter(Boolean);
  let description = details.length ? `${head}. ${details.join(', ')}.` : `${head}.`;
  if (description.length > META_DESCRIPTION_MAX_LENGTH) {
    description = truncateText(description, META_DESCRIPTION_MAX_LENGTH);
  }
  return description;
}

export function buildInvitationMeta(input: BuildInvitationMetaInput): InvitationMeta {
  const { origin, dto, runtimeEnv } = input;
  const baseOrigin = normalizeOrigin(origin) || 'https://kalababyspa.com';
  const title = collapseWhitespace(dto.event_title) || 'Undangan Digital Kala';
  const description = buildInvitationDescription(dto);
  const canonical = buildPublicUrl(baseOrigin, dto.customer_slug);

  const firstPhoto = Array.isArray(dto.photos) ? dto.photos[0] : undefined;
  let ogImage = firstPhoto
    ? resolveAbsoluteUrl(firstPhoto.hero_url || firstPhoto.url, baseOrigin, runtimeEnv)
    : '';
  if (!ogImage) ogImage = `${baseOrigin}${DEFAULT_OG_IMAGE_PATH}`;

  return {
    title,
    description,
    canonical,
    ogImage,
    ogType: 'website',
  };
}
