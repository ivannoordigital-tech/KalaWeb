'use client'

import React, { useRef, useState } from 'react'
import { SelectInput, TextInput, useField } from '@payloadcms/ui'

/**
 * Field kategori artikel.
 *
 * Revisi editor: kategori lama tetap tampil sebagai pilihan berlabel, tetapi
 * editor juga bisa menambah kategori baru langsung dari sini — pilih
 * "+ Tambah kategori baru", ketik nama, dan nilainya disimpan sebagai slug.
 * Tidak perlu mengubah konfigurasi koleksi saat ada kategori baru.
 */
const EXISTING_CATEGORIES: Array<{ value: string; label: string }> = [
  { value: 'bayi', label: 'Bayi & Newborn' },
  { value: 'ibu-menyusui', label: 'Ibu Menyusui & Postpartum' },
  { value: 'layanan', label: 'Layanan & Paket Homecare' },
  { value: 'kehamilan', label: 'Kehamilan & Persiapan Lahir' },
]

const ADD_NEW_VALUE = '__add_new_category__'

const CATEGORY_OPTIONS = [
  { label: '— Pilih kategori —', value: '' },
  ...EXISTING_CATEGORIES,
  { label: '+ Tambah kategori baru…', value: ADD_NEW_VALUE },
]

/** Rapikan nama kategori menjadi slug: "Balita Sehat" -> "balita-sehat". */
function toSlug(input: string): string {
  return String(input || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

function labelFor(slug: string): string {
  const found = EXISTING_CATEGORIES.find((cat) => cat.value === slug)
  if (found) return found.label
  return String(slug || '')
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase())
}

const hintStyle: React.CSSProperties = { marginTop: 6, fontSize: 12 }
const linkStyle: React.CSSProperties = {
  background: 'none',
  border: 0,
  padding: 0,
  color: 'inherit',
  textDecoration: 'underline',
  cursor: 'pointer',
  font: 'inherit',
}

export const CategoryField: React.FC<any> = (props) => {
  const path: string = props?.path || 'category'
  const field = useField<string>({ path })
  const value = typeof field.value === 'string' ? field.value : ''
  const isKnown = EXISTING_CATEGORIES.some((cat) => cat.value === value)

  // Artikel dengan kategori non-standar langsung dibuka dalam mode ketik.
  const [adding, setAdding] = useState<boolean>(Boolean(value) && !isKnown)
  const previousValue = useRef<string>(value)

  const label = props?.label || 'Kategori Artikel'
  const required = Boolean(props?.required)
  const description: string | undefined = props?.admin?.description
  const fieldDomId = `field-${path.replace(/\./g, '__')}`

  const startAdding = () => {
    previousValue.current = value
    setAdding(true)
    field.setValue('')
    setTimeout(() => document.getElementById(fieldDomId)?.focus(), 0)
  }

  const cancelAdding = () => {
    setAdding(false)
    field.setValue(previousValue.current)
  }

  if (adding) {
    return (
      <div onBlur={() => field.setValue(toSlug(value))}>
        <TextInput
          path={path}
          label={label}
          required={required}
          value={value}
          placeholder="Contoh: Balita Sehat"
          onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
            field.setValue(event.target.value)
          }
          showError={field.showError}
          readOnly={field.disabled}
        />
        <p style={hintStyle}>
          Disimpan sebagai: <strong>{toSlug(value) || '—'}</strong>.{' '}
          <button type="button" onClick={cancelAdding} style={linkStyle}>
            Pilih dari daftar
          </button>
        </p>
        {description ? <p style={hintStyle}>{description}</p> : null}
      </div>
    )
  }

  return (
    <SelectInput
      path={path}
      name={path}
      label={label}
      required={required}
      options={CATEGORY_OPTIONS}
      value={isKnown ? value : ''}
      onChange={(selected) => {
        const next = Array.isArray(selected) ? selected[0] : selected
        const nextValue = String((next as any)?.value ?? '')
        if (nextValue === ADD_NEW_VALUE) {
          startAdding()
          return
        }
        field.setValue(nextValue)
      }}
      showError={field.showError}
      readOnly={field.disabled}
      description={
        value && !isKnown
          ? `Kategori saat ini: ${labelFor(value)}. Pilih "+ Tambah kategori baru" untuk mengubahnya.`
          : description
      }
    />
  )
}
