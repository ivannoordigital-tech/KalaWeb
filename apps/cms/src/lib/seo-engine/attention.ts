export interface SeoAttentionInput {
  score: number | null | undefined
  issues?: Array<unknown> | null
}

/**
 * Aturan tunggal "Perlu perhatian SEO" (dipakai dashboard + endpoint list artikel).
 * issues > 0 ATAU score ada tapi < 80.
 */
export function hasSeoAttention({ score, issues }: SeoAttentionInput): boolean {
  const issueCount = Array.isArray(issues) ? issues.length : 0
  if (issueCount > 0) return true
  return typeof score === 'number' && score < 80
}
