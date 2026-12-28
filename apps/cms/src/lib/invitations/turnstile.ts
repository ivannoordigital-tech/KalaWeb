/**
 * Verifikasi Cloudflare Turnstile sisi server (opsional, Fase 4).
 *
 * - Bila `TURNSTILE_SECRET_KEY` di env CMS kosong -> verifikasi dilewati
 *   (anti-bot mengandalkan honeypot + rate limit).
 * - Bila diisi -> token wajib ada & diverifikasi ke endpoint siteverify Cloudflare
 *   (`https://challenges.cloudflare.com/turnstile/v0/siteverify`, timeout 5 detik).
 * - Gagal jaringan/timeout/non-2xx dianggap gagal (fail closed).
 * - Token & secret tidak pernah dilog.
 */

export const TURNSTILE_VERIFY_URL =
  'https://challenges.cloudflare.com/turnstile/v0/siteverify'
export const TURNSTILE_VERIFY_TIMEOUT_MS = 5000
export const TURNSTILE_TOKEN_MAX_LENGTH = 2048

export interface VerifyTurnstileOptions {
  env?: Record<string, string | undefined>
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

export interface VerifyTurnstileResult {
  ok: boolean
  skipped: boolean
}

export function isTurnstileConfigured(
  env: Record<string, string | undefined> = process.env
): boolean {
  return Boolean(String(env.TURNSTILE_SECRET_KEY || '').trim())
}

export async function verifyTurnstileToken(
  token: unknown,
  options: VerifyTurnstileOptions = {}
): Promise<VerifyTurnstileResult> {
  const env = options.env || process.env
  const secret = String(env.TURNSTILE_SECRET_KEY || '').trim()
  if (!secret) {
    return { ok: true, skipped: true }
  }

  if (
    typeof token !== 'string' ||
    !token.trim() ||
    token.length > TURNSTILE_TOKEN_MAX_LENGTH
  ) {
    return { ok: false, skipped: false }
  }

  const fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch : undefined)
  if (!fetchImpl) {
    return { ok: false, skipped: false }
  }

  const controller = new AbortController()
  const timer = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? TURNSTILE_VERIFY_TIMEOUT_MS
  )
  try {
    const body = new URLSearchParams()
    body.set('secret', secret)
    body.set('response', token.trim())
    const res = await fetchImpl(TURNSTILE_VERIFY_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: body.toString(),
      signal: controller.signal,
    })
    if (!res.ok) return { ok: false, skipped: false }
    let parsed: any = null
    try {
      parsed = await res.json()
    } catch {
      parsed = null
    }
    return { ok: Boolean(parsed && parsed.success === true), skipped: false }
  } catch {
    return { ok: false, skipped: false }
  } finally {
    clearTimeout(timer)
  }
}
