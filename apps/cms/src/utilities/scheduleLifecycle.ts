export type ScheduleCancelReason = 'entered-trash' | 'status-transition'

export type ScheduleCancelDecision = {
  cancel: boolean
  reason: ScheduleCancelReason | null
}

type DocLike = {
  deletedAt?: unknown
  _status?: unknown
}

type ReqLike = {
  payloadAPI?: unknown
  query?: {
    draft?: unknown
  }
}

function isTruthyDate(value: unknown): boolean {
  if (value === null || value === undefined || value === false) return false
  if (typeof value === 'string') return value.trim().length > 0
  return true
}

/**
 * Menentukan apakah jadwal terbit/batal-terbit tertunda harus dibatalkan
 * saat dokumen berubah.
 *
 * Aturan (sesuai plan Fase 1):
 * - Dokumen masuk Sampah (deletedAt terisi, sebelumnya kosong) -> batalkan,
 *   untuk API apa pun (REST/local). Alasan: entered-trash.
 * - Restore dari Sampah (deletedAt kosong, sebelumnya terisi) -> jangan batalkan.
 * - Selain itu, hanya untuk request REST (bukan autosave draft) saat terjadi
 *   transisi status publish<->draft nyata -> batalkan. Alasan: status-transition.
 */
export function shouldCancelScheduleOnChange(args: {
  doc?: DocLike | null
  previousDoc?: DocLike | null
  req?: ReqLike | null
}): ScheduleCancelDecision {
  const { doc, previousDoc, req } = args

  const enteredTrash = isTruthyDate(doc?.deletedAt) && !isTruthyDate(previousDoc?.deletedAt)
  if (enteredTrash) {
    return { cancel: true, reason: 'entered-trash' }
  }

  // Restore dari Sampah: jangan batalkan jadwal lama (memang tidak dipulihkan).
  const restoredFromTrash = !isTruthyDate(doc?.deletedAt) && isTruthyDate(previousDoc?.deletedAt)
  if (restoredFromTrash) {
    return { cancel: false, reason: null }
  }

  const isDraftAutosave = Boolean(req?.query?.draft) && doc?._status !== 'published'
  const becamePublished = doc?._status === 'published' && previousDoc?._status !== 'published'
  const becameDraft = doc?._status !== 'published' && previousDoc?._status === 'published'

  if ((req as any)?.payloadAPI === 'REST' && !isDraftAutosave && (becamePublished || becameDraft)) {
    return { cancel: true, reason: 'status-transition' }
  }

  return { cancel: false, reason: null }
}
