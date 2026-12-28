export function hasHeroImageInput(data: unknown): boolean {
  const record = data && typeof data === 'object' ? (data as Record<string, unknown>) : null
  const upload = record?.heroImage
  const hasUpload = Boolean(
    upload && typeof upload === 'object'
      ? (upload as Record<string, unknown>).id ?? (upload as Record<string, unknown>).value
      : upload,
  )
  const fallback =
    typeof record?.heroImageUrlFallback === 'string'
      ? record.heroImageUrlFallback.trim()
      : ''
  return hasUpload || Boolean(fallback)
}

export const isHeroImageAltRequired = hasHeroImageInput

export function heroImageAltError(data: unknown): string | null {
  if (!isHeroImageAltRequired(data)) return null
  const record = data && typeof data === 'object' ? (data as Record<string, unknown>) : null
  const alt = typeof record?.heroImageAlt === 'string' ? record.heroImageAlt.trim() : ''
  if (!alt) {
    return 'Alt text wajib diisi bila Foto Sampul Utama atau URL Fallback diisi.'
  }
  return null
}
