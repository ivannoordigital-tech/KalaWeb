import type { Block } from 'payload'

/**
 * Blok FAQ untuk editor Lexical artikel.
 *
 * Blok ini otomatis muncul di slash menu (`/`) Payload Lexical lewat
 * BlocksFeature. Isinya pasangan tanya–jawab yang di-render frontend
 * (apps/web-kala) sebagai accordion <details>/<summary> dan diterbitkan
 * sebagai JSON-LD FAQPage.
 */
export const faqBlock: Block = {
  slug: 'faq',
  labels: {
    singular: 'Blok FAQ',
    plural: 'Blok FAQ',
  },
  interfaceName: 'FaqLexicalBlock',
  fields: [
    {
      name: 'items',
      type: 'array',
      label: 'Daftar Pertanyaan & Jawaban',
      required: true,
      minRows: 1,
      admin: {
        description: 'Tambahkan pasangan pertanyaan dan jawaban. Jawaban singkat 1–3 kalimat.',
      },
      fields: [
        {
          name: 'question',
          type: 'text',
          label: 'Pertanyaan',
          required: true,
        },
        {
          name: 'answer',
          type: 'textarea',
          label: 'Jawaban',
          required: true,
        },
      ],
    },
  ],
}
