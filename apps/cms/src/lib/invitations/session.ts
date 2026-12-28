import { DEFAULT_TEMPLATE_ID, MAX_INVITATION_PHOTOS } from './constants'
import { mapPublicRsvps } from './rsvp'

/**
 * Proyeksi aman data undangan untuk endpoint internal (publik/editor).
 * Tidak pernah menyertakan edit_token_hash, token asli, atau data internal sensitif.
 */

export interface SafePhotoDto {
  id?: string | number
  alt: string
  url: string | null
  thumbnail_url: string | null
  hero_url: string | null
  width: number | null
  height: number | null
}

export function serializePhoto(media: any, includeId = true): SafePhotoDto | null {
  if (media === null || media === undefined) return null
  if (typeof media === 'number' || typeof media === 'string') {
    return {
      ...(includeId ? { id: media } : {}),
      alt: '',
      url: null,
      thumbnail_url: null,
      hero_url: null,
      width: null,
      height: null,
    }
  }
  if (typeof media !== 'object') return null
  const sizes = media.sizes || {}
  return {
    ...(includeId && media.id !== undefined ? { id: media.id } : {}),
    alt: typeof media.alt === 'string' ? media.alt : '',
    url: media.url || null,
    thumbnail_url: sizes.thumbnail?.url || media.thumbnailURL || null,
    hero_url: sizes.hero?.url || media.url || null,
    width: typeof media.width === 'number' ? media.width : null,
    height: typeof media.height === 'number' ? media.height : null,
  }
}

export function mapSafePhotos(photos: unknown, includeId = true): SafePhotoDto[] {
  if (!Array.isArray(photos)) return []
  return photos
    .map((p) => serializePhoto(p, includeId))
    .filter((p): p is SafePhotoDto => Boolean(p))
    .slice(0, MAX_INVITATION_PHOTOS)
}

/**
 * DTO publik minimal untuk endpoint `GET /api/invitations/public/by-slug`.
 * Tanpa hash, tanpa data internal, tanpa PII admin.
 */
export function toPublicInvitationDto(doc: any, rsvps: unknown = []) {
  return {
    customer_slug: doc.customerSlug,
    template_id: doc.templateId || DEFAULT_TEMPLATE_ID,
    event_title: doc.eventTitle || '',
    celebrated_name: doc.celebratedName || '',
    event_date: doc.eventDate || null,
    event_time: doc.eventTime || null,
    location_name: doc.locationName || '',
    maps_url: doc.mapsUrl || null,
    opening_text: doc.openingText || '',
    greeting_text: doc.greetingText || '',
    closing_text: doc.closingText || '',
    tagline: doc.tagline || '',
    quote_text: doc.quoteText || '',
    quote_source: doc.quoteSource || '',
    dress_code: doc.dressCode || '',
    photos: mapSafePhotos(doc.photos, false),
    rsvps: mapPublicRsvps(rsvps),
    published_at: doc.publishedAt || null,
    purge_at: doc.purgeAt || null,
  }
}

/**
 * DTO sesi editor (berdasarkan token). Tidak pernah menyertakan hash/token.
 */
export function toEditorSessionDto(
  doc: any,
  options: { today: string; rsvpCount?: number }
) {
  return {
    customer_name: doc.customerName || '',
    customer_slug: doc.customerSlug || '',
    status: doc.status || 'draft',
    template_id: doc.templateId || DEFAULT_TEMPLATE_ID,
    event_title: doc.eventTitle || '',
    celebrated_name: doc.celebratedName || '',
    event_date: doc.eventDate || null,
    event_time: doc.eventTime || null,
    location_name: doc.locationName || '',
    maps_url: doc.mapsUrl || null,
    opening_text: doc.openingText || '',
    greeting_text: doc.greetingText || '',
    closing_text: doc.closingText || '',
    tagline: doc.tagline || '',
    quote_text: doc.quoteText || '',
    quote_source: doc.quoteSource || '',
    dress_code: doc.dressCode || '',
    photos: mapSafePhotos(doc.photos, true),
    published_at: doc.publishedAt || null,
    purge_at: doc.purgeAt || null,
    draft_expires_at: doc.draftExpiresAt || null,
    rsvp_count: Number(options.rsvpCount || 0),
    today: options.today,
  }
}
