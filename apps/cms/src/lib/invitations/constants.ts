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
  guestName: 80,
  rsvpMessage: 500,
  mapsUrl: 1000,
  eventTime: 5,
  slugMin: 3,
  slugMax: 40,
} as const

export const MAX_INVITATION_PHOTOS = 3

export const DEFAULT_TEMPLATE_ID = 'kala-01'
export const TEMPLATE_IDS = [DEFAULT_TEMPLATE_ID] as const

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
