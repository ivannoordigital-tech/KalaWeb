/**
 * Klien API editor Undangan Digital Kala (same-origin `/undangan/api/editor/*`).
 *
 * - Token edit hanya dikirim lewat header `Authorization: Bearer <token>`.
 * - Tidak pernah masuk URL/query, tidak dilog, tidak disimpan permanen.
 * - `credentials: 'omit'` (tanpa cookie), `cache: 'no-store'`, `referrerPolicy: 'no-referrer'`.
 * - Pesan error generik berbahasa Indonesia.
 */
import {
  mapEditorHttpError,
  normalizeEditorSession,
  type EditorSession,
} from './editor-common'
import {
  normalizeEditorRsvpList,
  normalizeRsvpCounts,
  type EditorRsvp,
  type RsvpCounts,
} from './rsvp'

export const EDITOR_API_PREFIX = '/undangan/api/editor/'
const DEFAULT_TIMEOUT_MS = 15_000
const UPLOAD_TIMEOUT_MS = 30_000

const ALLOWED_PATHS: RegExp[] = [
  /^session$/,
  /^publish$/,
  /^media$/,
  /^photos$/,
  /^rsvps$/,
  /^media\/[A-Za-z0-9_-]{1,64}$/,
  /^rsvps\/[A-Za-z0-9_-]{1,64}$/,
]

export function isAllowedEditorApiPath(path: unknown): path is string {
  if (typeof path !== 'string') return false
  return ALLOWED_PATHS.some((pattern) => pattern.test(path))
}

export interface EditorApiError {
  ok: false
  status: number
  message: string
  errors?: string[]
}

export interface EditorSessionResult {
  ok: true
  status: number
  session: EditorSession
  media?: Record<string, unknown>
}

export type EditorRequestResult<T> =
  | { ok: true; status: number; data: T }
  | EditorApiError

export interface EditorRequestOptions {
  token: string
  path: string
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

export async function editorApiRequest<T>(
  options: EditorRequestOptions
): Promise<EditorRequestResult<T>> {
  const { token, path } = options
  if (typeof token !== 'string' || token.length === 0) {
    return { ok: false, status: 401, message: 'Link edit tidak berlaku.' }
  }
  if (!isAllowedEditorApiPath(path)) {
    return { ok: false, status: 404, message: 'Data tidak ditemukan.' }
  }

  const method = options.method || 'GET'
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
  }
  let body: string | undefined
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    try {
      body = JSON.stringify(options.body)
    } catch {
      return { ok: false, status: 400, message: 'Data yang dikirim tidak valid.' }
    }
  }

  const fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch : undefined)
  if (!fetchImpl) {
    return {
      ok: false,
      status: 0,
      message: 'Tidak dapat terhubung ke layanan. Silakan coba lagi.',
    }
  }

  const controller = new AbortController()
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)

  let res: Response
  try {
    res = await fetchImpl(`${EDITOR_API_PREFIX}${path}`, {
      method,
      headers,
      body,
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    })
  } catch {
    clearTimeout(timer)
    return {
      ok: false,
      status: 0,
      message: timedOut
        ? 'Permintaan terlalu lama. Silakan coba lagi.'
        : 'Tidak dapat terhubung ke layanan. Silakan coba lagi.',
    }
  }
  clearTimeout(timer)

  let parsed: any = null
  try {
    const text = await res.text()
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = null
  }

  if (!res.ok) {
    const serverError = typeof parsed?.error === 'string' ? parsed.error : undefined
    const errors = Array.isArray(parsed?.errors)
      ? parsed.errors.filter((item: unknown): item is string => typeof item === 'string')
      : undefined
    return {
      ok: false,
      status: res.status,
      message: mapEditorHttpError(res.status, serverError),
      ...(errors && errors.length ? { errors } : {}),
    }
  }

  if (!parsed || typeof parsed !== 'object') {
    return {
      ok: false,
      status: 502,
      message: 'Terjadi kesalahan pada layanan. Silakan coba beberapa saat lagi.',
    }
  }

  return { ok: true, status: res.status, data: parsed as T }
}

function unwrapSession(data: any, status: number): EditorSessionResult {
  if (!data || data.status !== 'ok' || !data.invitation || typeof data.invitation !== 'object') {
    return {
      ok: true,
      status,
      session: normalizeEditorSession({}),
    }
  }
  return {
    ok: true,
    status,
    session: normalizeEditorSession(data.invitation),
    ...(data.media && typeof data.media === 'object'
      ? { media: data.media as Record<string, unknown> }
      : {}),
  }
}

export async function editorGetSession(
  token: string,
  fetchImpl?: typeof fetch
): Promise<EditorSessionResult | EditorApiError> {
  const res = await editorApiRequest<any>({
    token,
    path: 'session',
    method: 'GET',
    fetchImpl,
  })
  if (!res.ok) return res
  if (res.data?.status !== 'ok' || !res.data?.invitation) {
    return {
      ok: false,
      status: 502,
      message: 'Terjadi kesalahan pada layanan. Silakan coba beberapa saat lagi.',
    }
  }
  return unwrapSession(res.data, res.status)
}

export async function editorPatchSession(
  token: string,
  body: Record<string, string>,
  fetchImpl?: typeof fetch
): Promise<EditorSessionResult | EditorApiError> {
  const res = await editorApiRequest<any>({
    token,
    path: 'session',
    method: 'PATCH',
    body,
    fetchImpl,
  })
  if (!res.ok) return res
  if (res.data?.status !== 'ok' || !res.data?.invitation) {
    return {
      ok: false,
      status: 502,
      message: 'Terjadi kesalahan pada layanan. Silakan coba beberapa saat lagi.',
    }
  }
  return unwrapSession(res.data, res.status)
}

export async function editorPublish(
  token: string,
  fetchImpl?: typeof fetch
): Promise<EditorSessionResult | EditorApiError> {
  const res = await editorApiRequest<any>({
    token,
    path: 'publish',
    method: 'POST',
    body: {},
    fetchImpl,
  })
  if (!res.ok) return res
  if (res.data?.status !== 'ok' || !res.data?.invitation) {
    return {
      ok: false,
      status: 502,
      message: 'Terjadi kesalahan pada layanan. Silakan coba beberapa saat lagi.',
    }
  }
  return unwrapSession(res.data, res.status)
}

export interface EditorUploadInput {
  filename: string
  content_type: 'image/jpeg' | 'image/png' | 'image/webp'
  data_base64: string
  alt?: string
}

export async function editorUploadMedia(
  token: string,
  input: EditorUploadInput,
  fetchImpl?: typeof fetch
): Promise<EditorSessionResult | EditorApiError> {
  const res = await editorApiRequest<any>({
    token,
    path: 'media',
    method: 'POST',
    body: input,
    timeoutMs: UPLOAD_TIMEOUT_MS,
    fetchImpl,
  })
  if (!res.ok) return res
  if (res.data?.status !== 'ok' || !res.data?.invitation) {
    return {
      ok: false,
      status: 502,
      message: 'Terjadi kesalahan pada layanan. Silakan coba beberapa saat lagi.',
    }
  }
  return unwrapSession(res.data, res.status)
}

export async function editorDeleteMedia(
  token: string,
  mediaId: string | number,
  fetchImpl?: typeof fetch
): Promise<EditorSessionResult | EditorApiError> {
  const id = String(mediaId)
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
    return { ok: false, status: 404, message: 'Data tidak ditemukan.' }
  }
  const res = await editorApiRequest<any>({
    token,
    path: `media/${id}`,
    method: 'DELETE',
    fetchImpl,
  })
  if (!res.ok) return res
  if (res.data?.status !== 'ok' || !res.data?.invitation) {
    return {
      ok: false,
      status: 502,
      message: 'Terjadi kesalahan pada layanan. Silakan coba beberapa saat lagi.',
    }
  }
  return unwrapSession(res.data, res.status)
}

export async function editorPatchPhotos(
  token: string,
  photoIds: Array<string | number>,
  fetchImpl?: typeof fetch
): Promise<EditorSessionResult | EditorApiError> {
  const res = await editorApiRequest<any>({
    token,
    path: 'photos',
    method: 'PATCH',
    body: { photo_ids: photoIds },
    fetchImpl,
  })
  if (!res.ok) return res
  if (res.data?.status !== 'ok' || !res.data?.invitation) {
    return {
      ok: false,
      status: 502,
      message: 'Terjadi kesalahan pada layanan. Silakan coba beberapa saat lagi.',
    }
  }
  return unwrapSession(res.data, res.status)
}

export interface EditorRsvpListResult {
  ok: true
  status: number
  rsvps: EditorRsvp[]
  counts: RsvpCounts
}

export async function editorGetRsvps(
  token: string,
  fetchImpl?: typeof fetch
): Promise<EditorRsvpListResult | EditorApiError> {
  const res = await editorApiRequest<any>({
    token,
    path: 'rsvps',
    method: 'GET',
    fetchImpl,
  })
  if (!res.ok) return res
  if (res.data?.status !== 'ok') {
    return {
      ok: false,
      status: 502,
      message: 'Terjadi kesalahan pada layanan. Silakan coba beberapa saat lagi.',
    }
  }
  return {
    ok: true,
    status: res.status,
    rsvps: normalizeEditorRsvpList(res.data.rsvps),
    counts: normalizeRsvpCounts(res.data.counts),
  }
}

export async function editorDeleteRsvp(
  token: string,
  rsvpId: string | number,
  fetchImpl?: typeof fetch
): Promise<{ ok: true; status: number } | EditorApiError> {
  const id = String(rsvpId)
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
    return { ok: false, status: 404, message: 'Data tidak ditemukan.' }
  }
  const res = await editorApiRequest<any>({
    token,
    path: `rsvps/${id}`,
    method: 'DELETE',
    fetchImpl,
  })
  if (!res.ok) return res
  if (res.data?.status !== 'ok' || res.data?.deleted !== true) {
    return {
      ok: false,
      status: 502,
      message: 'Terjadi kesalahan pada layanan. Silakan coba beberapa saat lagi.',
    }
  }
  return { ok: true, status: res.status }
}
