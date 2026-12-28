import { DEFAULT_PUBLIC_BASE_URL } from './constants'

/**
 * Base URL publik untuk link undangan/editor.
 * Urutan: INVITATION_PUBLIC_BASE_URL -> FRONTEND_URL -> default https://kalababyspa.com
 */
export function getInvitationPublicBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const raw = (env.INVITATION_PUBLIC_BASE_URL || env.FRONTEND_URL || DEFAULT_PUBLIC_BASE_URL).trim()
  // Pastikan hanya origin/base yang wajar; buang trailing slash.
  return raw.replace(/\/+$/, '') || DEFAULT_PUBLIC_BASE_URL
}

/**
 * Link edit pelanggan: `https://<domain>/undangan/edit#<token>`.
 * Token berada di fragmen URL (tidak dikirim ke server pada request halaman).
 */
export function buildEditUrl(token: string, baseUrl?: string): string {
  if (typeof token !== 'string' || token.length === 0) {
    throw new Error('Token edit tidak valid untuk membangun link edit.')
  }
  const base = (baseUrl || getInvitationPublicBaseUrl()).replace(/\/+$/, '')
  return `${base}/undangan/edit#${encodeURIComponent(token)}`
}

/**
 * Link publik dasar undangan (tanpa segmen nama tamu).
 */
export function buildPublicInvitationUrl(
  customerSlug: string,
  guestSegment?: string | null,
  baseUrl?: string
): string {
  const base = (baseUrl || getInvitationPublicBaseUrl()).replace(/\/+$/, '')
  const slug = encodeURIComponent(customerSlug)
  if (guestSegment && guestSegment.trim()) {
    return `${base}/undangan/${slug}/${encodeURIComponent(guestSegment.trim())}`
  }
  return `${base}/undangan/${slug}`
}
