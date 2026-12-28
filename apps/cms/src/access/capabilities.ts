/**
 * Client-safe capability map (no Payload imports).
 * Sumber tunggal untuk gating UI/admin; server access wrappers tetap di roles.ts.
 */
export type UserRole =
  | 'superadmin'
  | 'operator'
  | 'author'
  | 'seo'
  | 'midwife_coordinator'
  | 'marketing'
  | 'automation'

export type Capability =
  | 'manageArticles'
  | 'managePages'
  | 'manageSites'
  | 'retryDeploy'
  | 'rollback'
  | 'manageSiteSettings'
  | 'manageRedirects'
  | 'manageServices'
  | 'manageAreas'
  | 'manageMidwives'
  | 'manageTestimonials'
  | 'manageFAQ'

export const CAPABILITY_ROLES: Record<Capability, readonly UserRole[]> = {
  manageArticles: ['superadmin', 'author', 'seo', 'operator', 'automation'],
  managePages: ['superadmin', 'operator', 'marketing', 'seo'],
  manageSites: ['superadmin', 'operator'],
  retryDeploy: ['superadmin', 'operator'],
  rollback: ['superadmin', 'operator'],
  manageSiteSettings: ['superadmin', 'operator', 'marketing'],
  manageRedirects: ['superadmin', 'operator', 'marketing'],
  manageServices: ['superadmin', 'operator', 'seo'],
  manageAreas: ['superadmin', 'operator', 'seo'],
  manageMidwives: ['superadmin', 'operator', 'midwife_coordinator', 'seo'],
  manageTestimonials: ['superadmin', 'operator', 'midwife_coordinator', 'seo'],
  manageFAQ: ['superadmin', 'operator', 'seo'],
}

export function getUserRole(user?: unknown): UserRole | null {
  if (!user || typeof user !== 'object') return null
  const role = (user as { role?: unknown }).role
  return typeof role === 'string' ? (role as UserRole) : null
}

export function roleHasCapability(userOrRole: unknown, capability: Capability): boolean {
  const role =
    typeof userOrRole === 'string'
      ? (userOrRole as UserRole)
      : getUserRole(userOrRole)
  if (!role) return false
  return CAPABILITY_ROLES[capability].includes(role)
}

export function canUploadMedia(userOrRole: unknown): boolean {
  const role =
    typeof userOrRole === 'string'
      ? (userOrRole as UserRole)
      : getUserRole(userOrRole)
  return role !== null
}
