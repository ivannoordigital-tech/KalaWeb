'use client'

import React, { useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useFocusTrap } from './useFocusTrap'

export interface DialogProps {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  children?: React.ReactNode
  footer?: React.ReactNode
  initialFocusRef?: React.RefObject<HTMLElement | null>
  closeOnBackdrop?: boolean
  className?: string
}

export const Dialog: React.FC<DialogProps> = ({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  initialFocusRef,
  closeOnBackdrop = false,
  className,
}) => {
  const panelRef = useRef<HTMLDivElement | null>(null)
  const titleId = useId()
  const descId = useId()

  useFocusTrap(panelRef, open)

  useEffect(() => {
    if (!open) return
    if (initialFocusRef?.current) {
      initialFocusRef.current.focus()
    }
  }, [open, initialFocusRef])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open || typeof document === 'undefined') return null

  const onBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!closeOnBackdrop) return
    if (e.target === e.currentTarget) onClose()
  }

  return createPortal(
    <div
      role="presentation"
      onMouseDown={onBackdropClick}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        background: 'rgba(17, 24, 39, 0.45)',
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        className={className}
        style={{
          width: 'min(560px, 100%)',
          maxHeight: 'calc(100vh - 32px)',
          overflow: 'auto',
          background: 'var(--theme-elevation-0)',
          borderRadius: '8px',
          boxShadow: '0 20px 48px rgba(0,0,0,0.28)',
          color: 'var(--theme-text)',
          fontFamily: '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
        }}
      >
        <div style={{ padding: '20px 20px 0' }}>
          <h2 id={titleId} style={{ margin: 0, fontSize: '18px', lineHeight: 1.4, fontWeight: 600 }}>
            {title}
          </h2>
          {description ? (
            <p id={descId} style={{ margin: '10px 0 0', fontSize: '14px', lineHeight: 1.6, color: 'var(--theme-elevation-600)' }}>
              {description}
            </p>
          ) : null}
        </div>
        {children ? <div style={{ padding: '16px 20px 0' }}>{children}</div> : null}
        {footer ? (
          <div
            style={{
              padding: '20px',
              display: 'flex',
              gap: '8px',
              justifyContent: 'flex-end',
              flexWrap: 'wrap',
            }}
          >
            {footer}
          </div>
        ) : null}
        {!footer ? <div style={{ height: '20px' }} /> : null}
      </div>
    </div>,
    document.body,
  )
}
