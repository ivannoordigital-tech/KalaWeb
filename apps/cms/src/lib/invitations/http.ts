/**
 * Helper HTTP bersama untuk endpoint undangan.
 */

export const INVITATION_NO_STORE_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
}

export function invitationJson(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return Response.json(body, {
    status,
    headers: { ...INVITATION_NO_STORE_HEADERS, ...extraHeaders },
  })
}

export function getRequestHeader(req: any, name: string): string | null {
  const headers = req?.headers
  if (!headers) return null
  if (typeof headers.get === 'function') {
    try {
      return headers.get(name)
    } catch {
      return null
    }
  }
  if (typeof headers === 'object') {
    const lower = name.toLowerCase()
    for (const [key, value] of Object.entries(headers)) {
      if (key.toLowerCase() === lower) {
        if (Array.isArray(value)) return typeof value[0] === 'string' ? value[0] : null
        return typeof value === 'string' ? value : null
      }
    }
  }
  return null
}

export async function readJsonBody(req: any): Promise<any> {
  try {
    if (typeof req?.json === 'function') {
      const parsed = await req.json()
      return parsed && typeof parsed === 'object' ? parsed : {}
    }
  } catch {
    // fallthrough
  }
  if (req?.data && typeof req.data === 'object') return req.data
  if (req?.body && typeof req.body === 'object') return req.body
  return {}
}

export function getRequestUrl(req: any): URL {
  try {
    return new URL(req?.url || 'http://localhost', 'http://localhost')
  } catch {
    return new URL('http://localhost')
  }
}

export function extractBearerToken(req: any): string | null {
  const header = getRequestHeader(req, 'authorization')
  if (!header) return null
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim())
  if (!match) return null
  return match[1] || null
}
