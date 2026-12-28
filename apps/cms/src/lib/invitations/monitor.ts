import type { PurgeExpiredSummary } from './purge'

/**
 * Notifikasi ringkas job purge (Fase 5). Opsional & best-effort:
 * - Hanya aktif bila `TELEGRAM_BOT_TOKEN` dan `TELEGRAM_ADMIN_CHAT_ID` tersedia.
 * - Isi hanya ringkasan angka (tanpa PII/token/isi RSVP).
 * - Kegagalan Telegram TIDAK pernah menggagalkan job purge.
 */
export interface NotifyPurgeOptions {
  env?: Record<string, string | undefined>
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

export interface NotifyPurgeResult {
  sent: boolean
  skipped: boolean
  reason?: string
}

export function buildPurgeNotificationText(summary: PurgeExpiredSummary): string {
  const lines = [
    `[Kala Undangan] Purge harian ${summary.dryRun ? '(DRY RUN)' : ''}`.trim(),
    `Draft: ${summary.draftsPurged}/${summary.draftDue} dihapus`,
    `Published: ${summary.publishedPurged}/${summary.publishedDue} dihapus`,
    `Orphan media: ${summary.orphanMediaDeleted}/${summary.orphanMediaDue} dihapus`,
    `Audit log >90 hari: ${summary.auditDeleted}/${summary.auditDue} dihapus`,
    `Gagal: ${summary.failures.length}`,
  ]
  if (summary.failures.length > 0) {
    const types = summary.failures
      .slice(0, 5)
      .map((f) => `${f.type}${f.id !== undefined && f.id !== null ? `#${f.id}` : ''}`)
    lines.push(`Item gagal: ${types.join(', ')}${summary.failures.length > 5 ? ', ...' : ''}`)
  }
  return lines.join('\n')
}

export async function notifyInvitationPurge(
  summary: PurgeExpiredSummary,
  options: NotifyPurgeOptions = {}
): Promise<NotifyPurgeResult> {
  const env = options.env || process.env
  const token = String(env.TELEGRAM_BOT_TOKEN || '').trim()
  const chatId = String(env.TELEGRAM_ADMIN_CHAT_ID || '').trim()
  if (!token || !chatId) return { sent: false, skipped: true, reason: 'config_missing' }
  if (summary.busy) return { sent: false, skipped: true, reason: 'busy' }

  const fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch : undefined)
  if (!fetchImpl) return { sent: false, skipped: true, reason: 'fetch_unavailable' }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 6000)
  try {
    const res = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: buildPurgeNotificationText(summary),
        disable_web_page_preview: true,
      }),
      signal: controller.signal,
    })
    if (!res.ok) {
      console.error(`[invitations-purge] Notifikasi Telegram gagal (status HTTP ${res.status}).`)
      return { sent: false, skipped: false, reason: 'http_error' }
    }
    return { sent: true, skipped: false }
  } catch (err: any) {
    console.error(
      '[invitations-purge] Notifikasi Telegram gagal:',
      err?.name === 'AbortError' ? 'timeout' : 'network_error'
    )
    return { sent: false, skipped: false, reason: 'network_error' }
  } finally {
    clearTimeout(timer)
  }
}
