import React from 'react'
import { getUserRole, isInvitationManager } from '../../access/roles'
import { InvitationsPanelClient } from './InvitationsPanelClient'

interface InvitationsAdminPanelProps {
  user?: any
  req?: { user?: any }
  payload?: any
}

/**
 * Panel admin Undangan (server component) di atas daftar koleksi `invitations`.
 * Hanya dirender untuk role superadmin/operator; endpoint admin tetap mengecek role.
 */
export function InvitationsAdminPanel(props?: InvitationsAdminPanelProps) {
  const user = props?.user || props?.req?.user
  if (!isInvitationManager(user)) return null
  return <InvitationsPanelClient role={getUserRole(user) || 'operator'} />
}

export default InvitationsAdminPanel
