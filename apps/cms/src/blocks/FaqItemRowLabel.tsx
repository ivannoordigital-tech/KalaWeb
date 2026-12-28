'use client'

import React from 'react'
import { useRowLabel } from '@payloadcms/ui'

/**
 * Label baris item FAQ: tampilkan pertanyaan itu sendiri (bukan "Item 01").
 * Bila pertanyaan masih kosong, tampilkan penanda netral.
 */
export const FaqItemRowLabel: React.FC = () => {
  const { data } = useRowLabel<{ question?: string }>()
  const question = String(data?.question || '').trim()
  return <span>{question || 'Pertanyaan baru'}</span>
}
