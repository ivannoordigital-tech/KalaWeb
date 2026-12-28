/**
 * Registry 8 template orisinal Undangan Digital Kala.
 * Modul murni (tanpa DOM/Astro) agar dipakai registry render, editor,
 * dan unit test. Semua template memakai data DTO yang sama.
 */

export const DEFAULT_TEMPLATE_ID = 'kala-01'

export const TEMPLATE_IDS = [
  'kala-01',
  'kala-02',
  'kala-03',
  'kala-04',
  'kala-05',
  'kala-06',
  'kala-07',
  'kala-08',
] as const

export type InvitationTemplateId = (typeof TEMPLATE_IDS)[number]

export interface TemplateDefinition {
  id: InvitationTemplateId
  /** Nama template Kala (bukan nama pihak lain). */
  name: string
  /** Deskripsi singkat untuk kartu pemilih template di editor. */
  description: string
}

export const TEMPLATE_DEFINITIONS: ReadonlyArray<TemplateDefinition> = [
  {
    id: 'kala-01',
    name: 'Kala Lembut',
    description: 'Cream & peach hangat, tipografi lembut, klasik dan ramah.',
  },
  {
    id: 'kala-02',
    name: 'Kala Malam',
    description: 'Gelap sinematik, serif besar cream & emas, overlay lembut.',
  },
  {
    id: 'kala-03',
    name: 'Kala Klasik',
    description: 'Formal simetris, cream & olive, kartu berbingkai dan ornamen garis.',
  },
  {
    id: 'kala-04',
    name: 'Kala Editorial',
    description: 'Modern asimetris, monogram inisial, tipografi besar dan blok kontras.',
  },
  {
    id: 'kala-05',
    name: 'Kala Botanikal',
    description: 'Sage & cream, ornamen daun sederhana, lembut dan lapang.',
  },
  {
    id: 'kala-06',
    name: 'Kala Atelier',
    description: 'Beige & espresso, layout album majalah, garis tipis dan grid rapi.',
  },
  {
    id: 'kala-07',
    name: 'Kala Romantis',
    description: 'Blush & cream, serif dengan aksen script, kutipan dan ornamen lembut.',
  },
  {
    id: 'kala-08',
    name: 'Kala Sinematik',
    description: 'Maroon & cream rustic, storytelling bab bernomor, serif tegas.',
  },
]

export function isTemplateId(value: unknown): value is InvitationTemplateId {
  return typeof value === 'string' && (TEMPLATE_IDS as readonly string[]).includes(value)
}

/** Fallback aman ke kala-01 untuk ID kosong/tidak dikenal. */
export function normalizeTemplateId(value: unknown): InvitationTemplateId {
  return isTemplateId(value) ? value : DEFAULT_TEMPLATE_ID
}

export function getTemplateDefinition(value: unknown): TemplateDefinition {
  const id = normalizeTemplateId(value)
  return TEMPLATE_DEFINITIONS.find((t) => t.id === id) || TEMPLATE_DEFINITIONS[0]
}

/**
 * Inisial monogram dari nama/judul (maks 2 huruf alfanumerik, uppercase).
 * Dipakai template Editorial; aman untuk teks apa pun (tanpa HTML).
 */
export function buildInitials(value: unknown): string {
  const words = String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9\s]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (words.length === 0) return ''
  const letters = words.length === 1 ? [words[0].charAt(0)] : [words[0].charAt(0), words[words.length - 1].charAt(0)]
  return letters.join('').toUpperCase().slice(0, 2)
}
