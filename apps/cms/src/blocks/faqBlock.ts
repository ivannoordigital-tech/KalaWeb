import type { Block } from 'payload'

/**
 * Blok FAQ untuk editor Lexical artikel.
 *
 * Blok ini otomatis muncul di slash menu (`/`) Payload Lexical lewat
 * BlocksFeature. Field `title` dirender frontend sebagai sub-heading (H2)
 * artikel — bukan sekadar nama blok — dan pasangan tanya–jawabnya
 * diterbitkan sebagai JSON-LD FAQPage.
 *
 * Label baris item menampilkan pertanyaan itu sendiri (bukan "Item 01").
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
      name: 'title',
      type: 'text',
      label: 'Judul FAQ (Sub-heading Artikel)',
      defaultValue: 'Pertanyaan yang Sering Diajukan',
      admin: {
        description:
          'Tampil sebagai sub-heading (H2) di halaman artikel mengikuti isi. Ubah sesuai topik, mis. "FAQ Seputar Pijat Oksitosin".',
      },
    },
    {
      name: 'items',
      type: 'array',
      label: 'Daftar Pertanyaan & Jawaban',
      required: true,
      minRows: 1,
      admin: {
        components: {
          RowLabel: '/blocks/FaqItemRowLabel#FaqItemRowLabel',
        },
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
