/**
 * Klien endpoint internal CMS untuk halaman publik undangan.
 * Hanya membaca `GET /api/invitations/public/by-slug?slug=...` dengan header
 * `X-Kala-Proxy-Key` dari env runtime Worker (tidak pernah dari browser).
 */
import { readInvitationEnv } from './env';
import { DEFAULT_PAYLOAD_URL } from './url';
import { normalizePublicRsvps, type PublicRsvpDto } from './rsvp';
import { normalizeTemplateId } from './templates';

export const INVITATION_FETCH_TIMEOUT_MS = 5000;

export interface PublicInvitationPhotoDto {
  alt: string;
  url: string | null;
  thumbnail_url: string | null;
  hero_url: string | null;
  width: number | null;
  height: number | null;
}

export interface PublicInvitationDto {
  customer_slug: string;
  template_id: string;
  event_title: string;
  celebrated_name: string;
  event_date: string | null;
  event_time: string | null;
  location_name: string;
  maps_url: string | null;
  opening_text: string;
  greeting_text: string;
  closing_text: string;
  tagline: string;
  quote_text: string;
  quote_source: string;
  dress_code: string;
  photos: PublicInvitationPhotoDto[];
  rsvps: PublicRsvpDto[];
  published_at: string | null;
  purge_at: string | null;
}

export type PublicInvitationFetchResult =
  | { status: 'ok'; invitation: PublicInvitationDto }
  | { status: 'not_found' }
  | { status: 'gone' }
  | { status: 'unavailable'; reason: 'config' | 'network' | 'upstream' | 'bad_response' };

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function numOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function normalizePhoto(raw: any): PublicInvitationPhotoDto | null {
  if (!raw || typeof raw !== 'object') return null;
  return {
    alt: str(raw.alt),
    url: strOrNull(raw.url),
    thumbnail_url: strOrNull(raw.thumbnail_url),
    hero_url: strOrNull(raw.hero_url),
    width: numOrNull(raw.width),
    height: numOrNull(raw.height),
  };
}

/** Normalisasi DTO dari CMS ke bentuk aman (hanya field yang dikenal). */
export function normalizePublicInvitation(raw: any): PublicInvitationDto {
  const photos = Array.isArray(raw?.photos)
    ? raw.photos
        .map(normalizePhoto)
        .filter((p: PublicInvitationPhotoDto | null): p is PublicInvitationPhotoDto => Boolean(p))
        .slice(0, 6)
    : [];
  return {
    customer_slug: str(raw?.customer_slug),
    template_id: normalizeTemplateId(str(raw?.template_id)),
    event_title: str(raw?.event_title),
    celebrated_name: str(raw?.celebrated_name),
    event_date: strOrNull(raw?.event_date),
    event_time: strOrNull(raw?.event_time),
    location_name: str(raw?.location_name),
    maps_url: strOrNull(raw?.maps_url),
    opening_text: str(raw?.opening_text),
    greeting_text: str(raw?.greeting_text),
    closing_text: str(raw?.closing_text),
    tagline: str(raw?.tagline),
    quote_text: str(raw?.quote_text),
    quote_source: str(raw?.quote_source),
    dress_code: str(raw?.dress_code),
    photos,
    rsvps: normalizePublicRsvps(raw?.rsvps),
    published_at: strOrNull(raw?.published_at),
    purge_at: strOrNull(raw?.purge_at),
  };
}

export async function fetchPublicInvitation(
  slug: string,
  runtimeEnv?: any,
  fetchImpl?: typeof fetch
): Promise<PublicInvitationFetchResult> {
  const secret = readInvitationEnv(runtimeEnv, 'INVITATION_INTERNAL_SECRET');
  if (!secret) return { status: 'unavailable', reason: 'config' };

  const baseUrl = readInvitationEnv(runtimeEnv, 'PAYLOAD_URL', DEFAULT_PAYLOAD_URL).replace(
    /\/+$/,
    ''
  );
  const url = `${baseUrl}/api/invitations/public/by-slug?slug=${encodeURIComponent(slug)}`;

  const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch : undefined);
  if (!doFetch) return { status: 'unavailable', reason: 'network' };

  let res: Response;
  try {
    res = await doFetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'X-Kala-Proxy-Key': secret,
      },
      // Worker: jangan cache di fetch; cache HTTP respons publik diatur lewat header.
      cache: 'no-store',
      signal: AbortSignal.timeout(INVITATION_FETCH_TIMEOUT_MS),
    });
  } catch {
    return { status: 'unavailable', reason: 'network' };
  }

  if (res.status === 404) return { status: 'not_found' };
  if (res.status === 410) return { status: 'gone' };
  if (res.status !== 200) return { status: 'unavailable', reason: 'upstream' };

  let body: any;
  try {
    body = await res.json();
  } catch {
    return { status: 'unavailable', reason: 'bad_response' };
  }

  if (body?.status === 'gone') return { status: 'gone' };
  if (body?.status !== 'ok' || !body?.invitation || typeof body.invitation !== 'object') {
    return { status: 'unavailable', reason: 'bad_response' };
  }

  return { status: 'ok', invitation: normalizePublicInvitation(body.invitation) };
}
