export type RollbackRequest =
  | { mode: 'preview' }
  | { mode: 'execute'; versionId: number | string }
  | { mode: 'invalid'; reason: string }

function isPositiveNumericVersionId(value: unknown): value is number | string {
  if (typeof value === 'number') return Number.isInteger(value) && value > 0
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!/^\d+$/.test(trimmed)) return false
    return Number(trimmed) > 0
  }
  return false
}

export function validateRollbackRequest(body: unknown): RollbackRequest {
  const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>

  if (data.preview === true) {
    return { mode: 'preview' }
  }

  if (!isPositiveNumericVersionId(data.versionId)) {
    return { mode: 'invalid', reason: 'versionId wajib berupa angka/string numerik > 0 untuk eksekusi rollback.' }
  }

  if (data.confirm !== true) {
    return { mode: 'invalid', reason: 'Konfirmasi rollback wajib disetujui sebelum eksekusi.' }
  }

  const versionId = typeof data.versionId === 'string' ? data.versionId.trim() : data.versionId
  return { mode: 'execute', versionId }
}
