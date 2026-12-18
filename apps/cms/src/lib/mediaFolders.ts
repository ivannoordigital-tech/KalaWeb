export const MEDIA_FOLDER_OPTIONS = [
  { label: '👶 Foto Bayi & Newborn', value: 'baby-newborn' },
  { label: '🤰 Bunda & Laktasi', value: 'moms-lactation' },
  { label: '👩‍⚕️ Tim Bidan & Klinik', value: 'midwives-clinic' },
  { label: '📄 Dokumen & Brosur (PDF)', value: 'documents' },
  { label: '🏷️ Banner & Promosi', value: 'banners-promo' },
  { label: '📁 Umum / Lainnya', value: 'general' },
] as const

export type MediaFolderValue = (typeof MEDIA_FOLDER_OPTIONS)[number]['value']
