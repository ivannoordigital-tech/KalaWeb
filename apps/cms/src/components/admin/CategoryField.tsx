'use client'

import React from 'react'
import { useField } from '@payloadcms/ui'

/**
 * Field kategori artikel: teks bebas dengan saran (datalist) kategori yang
 * sudah ada. Editor dapat mengetik kategori baru langsung di field ini
 * ("tambah kategori") tanpa mengubah konfigurasi — cukup pakai format slug
 * huruf kecil dan tanda hubung, mis. "balita" atau "pijat-laktasi".
 */
const EXISTING_CATEGORIES: Array<{ value: string; label: string }> = [
  { value: 'bayi', label: 'Bayi & Newborn' },
  { value: 'ibu-menyusui', label: 'Ibu Menyusui & Postpartum' },
  { value: 'layanan', label: 'Layanan & Paket Homecare' },
  { value: 'kehamilan', label: 'Kehamilan & Persiapan Lahir' },
]

export const CategoryField: React.FC<any> = (props) => {
  const path: string = props?.path || 'category'
  const field = useField<string>({ path })
  const value = typeof field.value === 'string' ? field.value : ''
  const description: string | undefined = props?.admin?.description
  const listId = 'article-category-suggestions'

  return (
    <div>
      <label htmlFor={path} style={{ display: 'block', marginBottom: 6 }}>
        {props?.label || 'Kategori Artikel'}
      </label>
      <input
        id={path}
        type="text"
        value={value}
        list={listId}
        placeholder="Pilih atau ketik kategori baru…"
        onChange={(e) => field.setValue(e.target.value.trim())}
        style={{ width: '100%' }}
      />
      <datalist id={listId}>
        {EXISTING_CATEGORIES.map((cat) => (
          <option key={cat.value} value={cat.value} label={cat.label} />
        ))}
      </datalist>
      {description ? <p style={{ marginTop: 6, fontSize: 12 }}>{description}</p> : null}
    </div>
  )
}
