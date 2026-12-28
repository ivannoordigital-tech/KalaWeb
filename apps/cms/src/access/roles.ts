import type { Access, AccessArgs } from 'payload'
import {
  CAPABILITY_ROLES,
  canUploadMedia,
  getUserRole as getUserRoleFromCapabilities,
  roleHasCapability,
  type Capability,
  type UserRole,
} from './capabilities'

/**
 * AUT-013 & FIX-002: Matriks Peran Pengguna (Role-Based Access Control)
 * Mengimplementasikan prinsip Least Privilege untuk melindungi data operasional dan klinis.
 * Sumber kebenaran role/capability: capabilities.ts (client-safe).
 */
export type { Capability, UserRole }
export { CAPABILITY_ROLES, canUploadMedia, roleHasCapability }

export interface UserDoc {
  id: string;
  email: string;
  role: UserRole;
  name?: string;
}

export function getUserRole(user?: any): UserRole | null {
  return getUserRoleFromCapabilities(user)
}

/**
 * Peran yang boleh melihat fitur teknis di CMS (HTML kustom, canonical, no-index).
 * Peran lain (marketing, author, midwife_coordinator) memakai tampilan sederhana.
 */
export const TECHNICAL_ROLES: UserRole[] = ['superadmin', 'operator', 'seo', 'automation'];

export function isTechnicalRole(userOrRole?: any): boolean {
  const role =
    typeof userOrRole === 'string' ? (userOrRole as UserRole) : getUserRole(userOrRole);
  return role ? TECHNICAL_ROLES.includes(role) : false;
}

export const isSuperAdmin: Access = ({ req: { user } }: AccessArgs) => {
  return getUserRole(user) === 'superadmin';
};

export const canManagePagesAndLPs: Access = ({ req: { user } }: AccessArgs) => {
  return roleHasCapability(user, 'managePages')
};

export const canManageArticles: Access = ({ req: { user } }: AccessArgs) => {
  return roleHasCapability(user, 'manageArticles')
};

export const canManageServices: Access = ({ req: { user } }: AccessArgs) => {
  return roleHasCapability(user, 'manageServices')
};

export const canManageAreas: Access = ({ req: { user } }: AccessArgs) => {
  return roleHasCapability(user, 'manageAreas')
};

export const canManageMidwives: Access = ({ req: { user } }: AccessArgs) => {
  return roleHasCapability(user, 'manageMidwives')
};

export const canManageTestimonials: Access = ({ req: { user } }: AccessArgs) => {
  return roleHasCapability(user, 'manageTestimonials')
};

export const canManageFAQ: Access = ({ req: { user } }: AccessArgs) => {
  return roleHasCapability(user, 'manageFAQ')
};

// Nuansa signature existing dipertahankan (bukan Payload Access type).
export const canManageSiteSettings = ({ req: { user } }: { req: { user?: any } }) => {
  return roleHasCapability(user, 'manageSiteSettings')
};

/**
 * Undangan Digital Kala: hanya role `superadmin` dan `operator` yang boleh
 * mengelola undangan & data terkaitnya.
 */
export function isInvitationManager(userOrRole?: any): boolean {
  const role =
    typeof userOrRole === 'string' ? (userOrRole as UserRole) : getUserRole(userOrRole);
  return role === 'superadmin' || role === 'operator';
}

export const canManageInvitations: Access = ({ req: { user } }: AccessArgs) => {
  return isInvitationManager(user);
};
