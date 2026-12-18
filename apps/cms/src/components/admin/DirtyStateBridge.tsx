'use client'

import { useEffect } from 'react'
import { useFormModified } from '@payloadcms/ui'
import { setFormDirty } from '../../lib/formDirtyStore'

export const DirtyStateBridge: React.FC = () => {
  const modified = useFormModified()

  useEffect(() => {
    setFormDirty(Boolean(modified))
    return () => {
      setFormDirty(false)
    }
  }, [modified])

  return null
}

export default DirtyStateBridge
