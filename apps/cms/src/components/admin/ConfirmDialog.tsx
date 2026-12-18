'use client'

import React, { useRef } from 'react'
import { Dialog } from './Dialog'

export interface ConfirmDialogProps {
  open: boolean
  title: string
  description?: string
  confirmLabel: string
  cancelLabel?: string
  variant: 'danger' | 'default'
  onConfirm: () => void
  onCancel: () => void
  children?: React.ReactNode
  confirmDisabled?: boolean
}

const btnBase: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minHeight: '36px',
  padding: '6px 14px',
  borderRadius: '4px',
  fontSize: '13px',
  fontWeight: 600,
  cursor: 'pointer',
  border: '1px solid transparent',
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Batal',
  variant,
  onConfirm,
  onCancel,
  children,
  confirmDisabled = false,
}) => {
  const cancelRef = useRef<HTMLButtonElement | null>(null)
  const confirmRef = useRef<HTMLButtonElement | null>(null)

  const isDanger = variant === 'danger'

  return (
    <Dialog
      open={open}
      onClose={onCancel}
      title={title}
      description={description}
      initialFocusRef={isDanger ? cancelRef : confirmRef}
      footer={
        <>
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            style={{
              ...btnBase,
              background: 'var(--theme-elevation-50)',
              color: 'var(--theme-elevation-800)',
              borderColor: 'var(--theme-elevation-300)',
            }}
          >
            {cancelLabel}
          </button>
          <button
            ref={confirmRef}
            type="button"
            onClick={onConfirm}
            disabled={confirmDisabled}
            style={{
              ...btnBase,
              background: isDanger ? 'var(--kala-danger-text)' : 'var(--kala-info-text)',
              color: 'var(--theme-elevation-0)',
              borderColor: isDanger ? 'var(--kala-danger-text)' : 'var(--kala-info-text)',
              opacity: confirmDisabled ? 0.55 : 1,
              cursor: confirmDisabled ? 'default' : 'pointer',
            }}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      {children}
    </Dialog>
  )
}
