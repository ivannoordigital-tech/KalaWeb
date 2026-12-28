'use client'

import React, { useCallback } from 'react'
import {
  FormSubmit,
  useConfig,
  useDocumentInfo,
  useForm,
  useFormFields,
  useFormModified,
  useLocale,
} from '@payloadcms/ui'
import { formatAdminURL } from 'payload/shared'
import { isFuturePublishDate } from '../../lib/articleSchedule'

/**
 * Tombol utama artikel yang mengikuti Tanggal Terbit:
 * - Tanggal di masa depan  -> "Jadwalkan Terbit/Perubahan" (simpan draf + job jadwal).
 * - Tanggal sekarang/lampau -> "Terbitkan/Terbitkan Perubahan" (terbit langsung).
 *
 * Menggantikan PublishButton bawaan Payload agar dropdown "Jadwalkan Publikasi"
 * tidak diperlukan lagi.
 */
export const ArticlePublishButton: React.FC = () => {
  const {
    id,
    hasPublishedDoc,
    hasPublishPermission,
    setHasPublishedDoc,
    setMostRecentVersionIsAutosaved,
    setUnpublishedVersionCount,
    unpublishedVersionCount,
    uploadStatus,
  } = useDocumentInfo()
  const {
    config: {
      routes: { api },
    },
  } = useConfig()
  const { submit } = useForm()
  const modified = useFormModified()
  const locale = useLocale()
  const pubDate = useFormFields(([fields]) => fields?.pubDate?.value) as string | undefined

  const future = isFuturePublishDate(pubDate)
  const hasNewerVersions = (unpublishedVersionCount || 0) > 0
  const canPublish =
    Boolean(hasPublishPermission) &&
    Boolean(modified || hasNewerVersions || !hasPublishedDoc) &&
    uploadStatus !== 'uploading'

  const label = future
    ? hasPublishedDoc
      ? 'Jadwalkan Perubahan'
      : 'Jadwalkan Terbit'
    : hasPublishedDoc
      ? 'Terbitkan Perubahan'
      : 'Terbitkan'

  const onClick = useCallback(async () => {
    if (uploadStatus === 'uploading') return
    const params = new URLSearchParams({ depth: '0' })
    if (locale?.code) params.set('locale', locale.code)
    if (future) params.set('draft', 'true')

    const action = formatAdminURL({
      apiRoute: api,
      path: `/articles${id ? `/${id}` : ''}?${params.toString()}`,
    })

    const result = await submit({
      action,
      method: id ? 'PATCH' : 'POST',
      overrides: {
        _status: future ? 'draft' : 'published',
      },
    })

    if (result && !future) {
      setUnpublishedVersionCount?.(0)
      setMostRecentVersionIsAutosaved?.(false)
      setHasPublishedDoc?.(true)
    }
  }, [
    api,
    future,
    id,
    locale?.code,
    setHasPublishedDoc,
    setMostRecentVersionIsAutosaved,
    setUnpublishedVersionCount,
    submit,
    uploadStatus,
  ])

  if (!hasPublishPermission) return null

  return (
    <FormSubmit
      buttonId="action-save"
      disabled={!canPublish}
      onClick={onClick}
      size="medium"
      type="button"
    >
      {label}
    </FormSubmit>
  )
}

export default ArticlePublishButton
