/**
 * Konstanta bersama untuk fitur Undangan Digital Kala (Fase 1).
 * Batas panjang & aturan produk mengikuti PRD v1.1 / Rencana Implementasi §3.
 */

export const INVITATION_LIMITS = {
  customerName: 80,
  eventTitle: 120,
  celebratedName: 80,
  locationName: 120,
  openingText: 1000,
  greetingText: 1000,
  closingText: 1000,
  tagline: 100,
  quoteText: 300,
  quoteSource: 80,
  dressCode: 120,
  guestName: 80,
  rsvpMessage: 500,
  mapsUrl: 1000,
  eventTime: 5,
  slugMin: 3,
  slugMax: 40,
} as const

export const MAX_INVITATION_PHOTOS = 6

export const DEFAULT_TEMPLATE_ID = 'kala-01'

/** 8 template orisinal Kala (bukan salinan aset/desain pihak lain). */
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

export const TEMPLATE_OPTIONS: ReadonlyArray<{ value: InvitationTemplateId; label: string }> = [
  { value: 'kala-01', label: 'Kala Lembut' },
  { value: 'kala-02', label: 'Kala Malam' },
  { value: 'kala-03', label: 'Kala Klasik' },
  { value: 'kala-04', label: 'Kala Editorial' },
  { value: 'kala-05', label: 'Kala Botanikal' },
  { value: 'kala-06', label: 'Kala Atelier' },
  { value: 'kala-07', label: 'Kala Romantis' },
  { value: 'kala-08', label: 'Kala Sinematik' },
]

export const INVITATION_STATUSES = ['draft', 'published'] as const
export type InvitationStatus = (typeof INVITATION_STATUSES)[number]

export const RSVP_ATTENDANCE_VALUES = ['hadir', 'tidak_hadir'] as const
export type RsvpAttendance = (typeof RSVP_ATTENDANCE_VALUES)[number]

export const TOMBSTONE_REASONS = ['expired', 'deleted_admin'] as const
export type TombstoneReason = (typeof TOMBSTONE_REASONS)[number]

export const AUDIT_ACTOR_TYPES = ['admin', 'customer', 'system'] as const
export type AuditActorType = (typeof AUDIT_ACTOR_TYPES)[number]

export const INVITATION_DRAFT_TTL_DAYS = 30
export const INVITATION_PURGE_OFFSET_DAYS = 60

export const EDIT_TOKEN_BYTES = 32
export const EDIT_TOKEN_LENGTH = 43 // base64url dari 32 byte
export const TOKEN_PEPPER_MIN_LENGTH = 32

export const DEFAULT_PUBLIC_BASE_URL = 'https://kalababyspa.com'

export const INVITATION_COLLECTION_SLUG = 'invitations'
export const INVITATIONS_COLLECTION = INVITATION_COLLECTION_SLUG
export const INVITATION_RSVPS_COLLECTION = 'invitation-rsvps'
export const INVITATION_TOMBSTONES_COLLECTION = 'invitation-tombstones'
export const INVITATION_AUDIT_LOGS_COLLECTION = 'invitation-audit-logs'
