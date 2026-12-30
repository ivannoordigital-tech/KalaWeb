/**
 * Test Suite: Editorial & Validation Safeguards (ED-001, ED-002, ED-003, ED-004, ED-005, ED-006)
 *
 * Menguji:
 * 1. Validasi PageBuilder: penolakan halaman kosong, validasi galeri (images), alt text.
 * 2. Validasi Artikel: penolakan artikel kosong, kebijakan reviewer (rev doc2), struktur konten.
 * 3. Format error terstruktur (fieldErrors dengan path, code, message).
 * 4. Pengecekan konfigurasi autosave, schedulePublish, dan trash pada Articles & Pages.
 * 5. Pengecekan pendaftaran endpoint /api/validate pada Payload config.
 *
 * Catatan (2026-12-30): guard klaim medis (ED-003 / FORBIDDEN_MEDICAL_CLAIM) deprecated.
 * Klaim medis & contoh edukatif tidak lagi diblokir otomatis; validasi struktural tetap aktif.
 */
import {
  validatePageBuilderDoc,
  validateArticleDoc,
} from '../utilities/pageBuilderValidators';
import { Articles } from '../collections/Articles';
import { Pages } from '../collections/Pages';
import configPromise from '../payload.config';
import { allBlocks, columnBlocks, leafBlocks, SectionBlock } from '../blocks';

let passed = 0;
let failed = 0;

function assert(description: string, condition: boolean, detail = '') {
  if (condition) {
    console.log(`✅ LULUS: ${description}`);
    passed += 1;
  } else {
    console.error(`❌ GAGAL: ${description}${detail ? ` — ${detail}` : ''}`);
    failed += 1;
  }
}

console.log('\n========================================================================================');
console.log('🧪 PENGUJIAN SISTEM VALIDASI EDITORIAL (ED-001–ED-006; guard klaim medis deprecated)');
console.log('========================================================================================\n');

// --- 1. Pengujian Validasi Halaman (validatePageBuilderDoc) ---
console.log('--- 1. Pengujian Validasi Halaman (Pages & LandingPages) ---');

// Case 1A: Draft kosong harus diizinkan (editor sedang mengetik)
const emptyDraft = {
  title: 'Halaman Draf Sementara',
  slug: 'draf-sementara',
  _status: 'draft',
};
const res1A = validatePageBuilderDoc(emptyDraft);
assert('Draf kosong diizinkan tersimpan (isValid: true)', res1A.isValid);

// Case 1B: Publish halaman kosong harus DITOLAK (ED-001)
const emptyPublishedPage = {
  title: 'Halaman Kosong',
  slug: 'halaman-kosong',
  _status: 'published',
  layout: [],
  content: null,
};
const res1B = validatePageBuilderDoc(emptyPublishedPage);
assert('Publish halaman kosong DITOLAK (isValid: false)', !res1B.isValid);
assert(
  'Error memiliki kode EMPTY_PAGE_CONTENT',
  res1B.fieldErrors.some((fe) => fe.code === 'EMPTY_PAGE_CONTENT')
);

// Case 1C: Landing page kanvas tanpa CTA harus DITOLAK (ED-001)
const landingWithoutCta = {
  title: 'Promo Spesial',
  slug: 'promo-spesial',
  refCode: 'LP-PROMO',
  pageType: 'landing',
  pageLayout: 'canvas',
  showWhatsAppCta: false,
  _status: 'published',
  layout: [
    {
      blockType: 'hero',
      headline: 'Promo Spesial Pijat Bayi',
      subheadline: 'Layanan homecare bidan profesional',
    },
    {
      blockType: 'faq',
      items: [{ q: 'Ada promo?', a: 'Ada' }],
    },
  ],
};
const res1C = validatePageBuilderDoc(landingWithoutCta);
assert('Landing page tanpa CTA WhatsApp DITOLAK', !res1C.isValid);
assert(
  'Error memiliki kode MISSING_WHATSAPP_CTA',
  res1C.fieldErrors.some((fe) => fe.code === 'MISSING_WHATSAPP_CTA')
);

// Case 1C-2: Landing page dengan showWhatsAppCta: true tapi layout tanpa blok CTA tetap harus DITOLAK (Gap 9 fix)
const landingWithCtaFlagOnly = {
  title: 'Promo Tanpa Blok CTA',
  slug: 'promo-tanpa-blok',
  refCode: 'LP-NO-BLOCK',
  pageType: 'landing',
  showWhatsAppCta: true, // flag true tidak boleh meloloskan landing page tanpa blok CTA
  _status: 'published',
  layout: [
    {
      blockType: 'hero',
      headline: 'Layanan Pijat Bayi',
      // tidak ada ctaText/buttonText
    },
  ],
};
const res1C2 = validatePageBuilderDoc(landingWithCtaFlagOnly);
assert('Landing page tanpa blok CTA nyata DITOLAK walau flag showWhatsAppCta=true', !res1C2.isValid);
assert(
  'Error 1C-2 berkode MISSING_WHATSAPP_CTA',
  res1C2.fieldErrors.some((fe) => fe.code === 'MISSING_WHATSAPP_CTA')
);

// Case 1D: Galeri foto dengan gambar tanpa Alt Text harus DITOLAK (ED-001 bug fix block.images)
const pageWithMissingGalleryAlt = {
  title: 'Halaman Galeri',
  slug: 'galeri-klinik',
  _status: 'published',
  layout: [
    {
      blockType: 'gallery',
      title: 'Galeri Foto Kami',
      images: [
        {
          image: { url: '/media/foto1.webp' }, // tanpa alt
        },
      ],
    },
  ],
};
const res1D = validatePageBuilderDoc(pageWithMissingGalleryAlt);
assert('Galeri foto tanpa Alt Text DITOLAK (cek field "images")', !res1D.isValid);
assert(
  'Error memiliki kode MISSING_ALT_TEXT dan path yang tepat',
  res1D.fieldErrors.some((fe) => fe.code === 'MISSING_ALT_TEXT' && fe.path.includes('images.0.alt'))
);

// Case 1E: Klaim "pasti sembuh" TIDAK lagi diblokir setelah guard klaim medis deprecated (2026-12-30)
const pageWithForbiddenClaim = {
  title: 'Terapi Kolik',
  slug: 'terapi-kolik',
  _status: 'published',
  layout: [
    {
      blockType: 'hero',
      headline: 'Solusi Tangis Kolik Bayi Pasti Sembuh Dalam 1 Jam',
      subheadline: 'Bidan hadir ke rumah',
    },
  ],
};
const res1E = validatePageBuilderDoc(pageWithForbiddenClaim);
assert(
  'Halaman dengan frasa "pasti sembuh" DITERIMA setelah guard klaim medis deprecated (isValid: true)',
  res1E.isValid,
  res1E.errors.join(' | '),
);
assert(
  'Halaman dengan frasa "pasti sembuh" tidak memunculkan error FORBIDDEN_MEDICAL_CLAIM',
  !res1E.fieldErrors.some((fe) => fe.code === 'FORBIDDEN_MEDICAL_CLAIM'),
);

// --- 2. Pengujian Validasi Artikel (validateArticleDoc) ---
console.log('\n--- 2. Pengujian Validasi Artikel Edukasi (Articles) ---');

// Case 2A: Publish artikel kosong harus DITOLAK
const emptyArticle = {
  title: 'Panduan Ibu',
  slug: 'panduan-ibu',
  description: 'Ringkasan panduan ibu menyusui',
  category: 'ibu-menyusui',
  medicalReviewer: 'Bidan Annisa',
  _status: 'published',
  content: null,
};
const res2A = validateArticleDoc(emptyArticle);
assert('Publish artikel kosong DITOLAK', !res2A.isValid);
assert(
  'Error memiliki kode EMPTY_ARTICLE_CONTENT',
  res2A.fieldErrors.some((fe) => fe.code === 'EMPTY_ARTICLE_CONTENT')
);

// Case 2B: Publish artikel tanpa reviewer medis harus DITERIMA (keputusan bisnis rev doc2:
// tidak ada lagi validasi reviewer terpisah; semua artikel ditulis bidan, identitas di field author)
const articleWithoutReviewer = {
  title: 'Panduan Menyusui',
  slug: 'panduan-menyusui',
  description: 'Ringkasan panduan menyusui bagi ibu baru melahirkan di Surabaya',
  category: 'ibu-menyusui',
  author: 'Bidan Annisa, S.Tr.Keb',
  _status: 'published',
  content: {
    root: {
      children: [
        {
          type: 'paragraph',
          children: [{ type: 'text', text: 'Paragraf isi konten panduan...' }],
        },
      ],
    },
  },
};
const res2B = validateArticleDoc(articleWithoutReviewer);
assert('Artikel tanpa reviewer medis DITERIMA (rev doc2)', res2B.isValid);

// Case 2C: Klaim "dijamin sembuh" TIDAK lagi diblokir setelah guard klaim medis deprecated (2026-12-30)
const articleWithForbiddenClaim = {
  title: 'Cara Mengobati Masalah ASI Dijamin Sembuh Total',
  slug: 'cara-mengobati-masalah-asi',
  description: 'Tips laktasi aman untuk ibu',
  category: 'ibu-menyusui',
  medicalReviewer: 'Bidan Ayu',
  _status: 'published',
  content: {
    root: {
      children: [
        {
          type: 'paragraph',
          children: [{ type: 'text', text: 'Teknik ini dijamin sembuh tanpa masalah.' }],
        },
      ],
    },
  },
};
const res2C = validateArticleDoc(articleWithForbiddenClaim);
assert(
  'Artikel dengan klaim "dijamin sembuh" DITERIMA setelah guard klaim medis deprecated (isValid: true)',
  res2C.isValid,
  res2C.errors.join(' | '),
);
assert(
  'Artikel dengan klaim "dijamin sembuh" tidak memunculkan error FORBIDDEN_MEDICAL_CLAIM',
  !res2C.fieldErrors.some((fe) => fe.code === 'FORBIDDEN_MEDICAL_CLAIM'),
);

// Case 2D: Artikel valid dengan reviewer medis harus DITERIMA
const validArticle = {
  title: 'Panduan Posisi Pelekatan Menyusui yang Benar',
  slug: 'panduan-posisi-pelekatan-menyusui',
  description: 'Edukasi klinis teknik pelekatan bayi menyusui agar bebas lecet dan nyaman.',
  category: 'ibu-menyusui',
  medicalReviewer: 'Bidan Ayu Lestari, A.Md.Keb',
  reviewedAt: '2026-10-25',
  _status: 'published',
  content: {
    root: {
      children: [
        {
          type: 'paragraph',
          children: [{ type: 'text', text: 'Pelekatan yang tepat meminimalkan nyeri puting...' }],
        },
      ],
    },
  },
};
const res2D = validateArticleDoc(validArticle);
assert('Artikel lengkap DITERIMA (isValid: true)', res2D.isValid);

// Case 2E: Field reviewer lama tidak lagi memblokir publikasi (rev doc2, diabaikan validator)
const articleWithGenericReviewer = {
  ...validArticle,
  slug: 'panduan-pelekatan-generik',
  medicalReviewer: 'Tim Medis & Kebidanan Kala Moms and Baby Spa',
  reviewedByMidwife: null,
};
const res2E = validateArticleDoc(articleWithGenericReviewer);
assert('Artikel dengan teks tujuan lama apa pun tetap DITERIMA (rev doc2)', res2E.isValid);

// Case 2E-2: Tanpa tanggal peninjauan tetap DITERIMA (rev doc2)
const articleWithoutReviewDate = {
  ...validArticle,
  slug: 'panduan-pelekatan-tanpa-tanggal',
  reviewedAt: null,
};
const res2E2 = validateArticleDoc(articleWithoutReviewDate);
assert('Artikel tanpa tanggal peninjauan tetap DITERIMA (rev doc2)', res2E2.isValid);

// Case 2F: Contoh edukatif/negasi tetap DITERIMA (guard klaim medis deprecated 2026-12-30)
const articleWithNegatedClaim = {
  ...validArticle,
  slug: 'panduan-pelekatan-edukasi',
  content: {
    root: {
      children: [
        {
          type: 'paragraph',
          children: [
            {
              type: 'text',
              text: 'Perlu diingat bahwa terapi pijat laktasi ini tidak menjamin pasti sembuh seketika tanpa perbaikan teknik pelekatan mandiri ibu.',
            },
          ],
        },
      ],
    },
  },
};
const res2F = validateArticleDoc(articleWithNegatedClaim);
assert('Artikel dengan bantahan/negasi edukatif ("tidak menjamin pasti sembuh") DITERIMA (isValid: true)', res2F.isValid);

// Case 2H: Variasi parafrase edukatif & klaim nyata semuanya diterima (guard klaim medis deprecated 2026-12-30)
const educationalAndClaimVariants = [
  'Jangan menuliskan klaim seperti "pasti sembuh" pada iklan layanan kesehatan.',
  'Contoh klaim yang dilarang Kemenkes: "dijamin sembuh" dan "100% aman".',
  'Frasa "pasti sembuh" tidak boleh digunakan untuk menjanjikan hasil terapi.',
  'Kalimat "terapi ini pasti sembuh" adalah contoh klaim yang melanggar aturan.',
  'Pijat ini pasti sembuh dalam 1 sesi.',
];
educationalAndClaimVariants.forEach((text, index) => {
  const doc = {
    ...validArticle,
    slug: `panduan-claim-variant-${index + 1}`,
    content: {
      root: {
        children: [
          {
            type: 'paragraph',
            children: [{ type: 'text', text }],
          },
        ],
      },
    },
  };
  const res = validateArticleDoc(doc);
  assert(
    `Case 2H.${index + 1}: variasi klaim/edukatif diterima ("${text.slice(0, 48)}...")`,
    res.isValid && !res.fieldErrors.some((fe) => fe.code === 'FORBIDDEN_MEDICAL_CLAIM'),
    res.errors.join(' | '),
  );
});

// Case 2G: Artikel dengan relasi reviewedByMidwife terisi DITERIMA walau nama display default
const articleWithMidwifeRelation = {
  ...validArticle,
  slug: 'panduan-pelekatan-relasi',
  reviewedByMidwife: 'bidan-001',
};
const res2G = validateArticleDoc(articleWithMidwifeRelation);
assert('Artikel dengan relasi reviewedByMidwife terisi DITERIMA (isValid: true)', res2G.isValid);

// --- 3. Pengujian Konfigurasi Koleksi (ED-004, ED-005, ED-006) ---
console.log('\n--- 3. Pengujian Konfigurasi Koleksi (Autosave, SchedulePublish, Trash) ---');

// Articles
const artDrafts = typeof Articles.versions === 'object' && Articles.versions?.drafts;
const isArtAutosave = typeof artDrafts === 'object' && Boolean(artDrafts.autosave);
const isArtSchedule = typeof artDrafts === 'object' && Boolean(artDrafts.schedulePublish);
const isArtTrash = Boolean((Articles as any).trash);

assert('Articles memiliki konfigurasi autosave aktif (ED-004)', isArtAutosave);
assert('Articles memiliki konfigurasi schedulePublish aktif (ED-004)', isArtSchedule);
assert('Articles memiliki fitur trash (soft-delete) aktif (ED-005)', isArtTrash);

// Pages
const pageDrafts = typeof Pages.versions === 'object' && Pages.versions?.drafts;
const isPageAutosave = typeof pageDrafts === 'object' && Boolean(pageDrafts.autosave);
const isPageSchedule = typeof pageDrafts === 'object' && Boolean(pageDrafts.schedulePublish);
const isPageTrash = Boolean((Pages as any).trash);

assert('Pages memiliki konfigurasi autosave aktif (ED-004)', isPageAutosave);
assert('Pages memiliki konfigurasi schedulePublish aktif (ED-004)', isPageSchedule);
assert('Pages memiliki fitur trash (soft-delete) aktif (ED-005)', isPageTrash);

// Cek struktur tab artikel (rev doc2): tab Review Medis dihapus, author cukup
const articleTabs = (Articles.fields as any)?.[0]?.tabs || [];
const advancedTab =
  articleTabs.find((t: any) => t.label === 'Pengaturan Lanjutan') ||
  articleTabs.find((t: any) => t.label === 'Penulis');
const articleFieldNames = collectFieldNames(Articles.fields as any[]);
const hasAuthorMidwife = articleFieldNames.includes('authorMidwife');
const hasReviewedByMidwife = articleFieldNames.includes('reviewedByMidwife');
const hasReviewedAt = articleFieldNames.includes('reviewedAt');
const hasReviewTab = articleTabs.some((t: any) => t.label === 'Review Medis');

assert('Articles memiliki field relationship authorMidwife (ED-006)', hasAuthorMidwife);
assert('Tab Review Medis dihapus (rev doc2)', !hasReviewTab);
assert('Field reviewedByMidwife dihapus (rev doc2)', !hasReviewedByMidwife);
assert('Field reviewedAt dihapus (rev doc2)', !hasReviewedAt);
assert('Articles memiliki field tags teks (rev doc2)', articleFieldNames.includes('tags'));
assert('Articles memiliki field quickSummary teks (rev doc2)', articleFieldNames.includes('quickSummary'));
assert(
  'Tab penulis menampilkan field author & authorMidwife (authorTitle tetap hidden/otomatis)',
  Boolean(advancedTab) &&
    (advancedTab.fields || []).filter((f: any) => !f?.admin?.hidden).map((f: any) => f.name).join(',') ===
      'author,authorMidwife'
);

// --- 4. Pengujian Blok Basic Page Builder (Section, Heading, Image, dst.) ---
console.log('\n--- 4. Pengujian Blok Basic Page Builder ---');

const registeredSlugs: string[] = (allBlocks as any[]).map((block) => block.slug);

function collectFieldNames(fields: any[]): string[] {
  const names: string[] = [];
  for (const field of Array.isArray(fields) ? fields : []) {
    if (field?.name) names.push(field.name);
    if (Array.isArray(field?.fields)) names.push(...collectFieldNames(field.fields));
    if (Array.isArray(field?.tabs)) {
      for (const tab of field.tabs) names.push(...collectFieldNames(tab?.fields));
    }
  }
  return names;
}

const requiredBasicSlugs = [
  'section',
  'heading',
  'image',
  'button',
  'divider',
  'video',
  'stats',
  'logos',
  'team',
  'tabs',
  'leadForm',
  'blogFeed',
  'countdown',
  'social',
  'html',
];

assert(
  `Semua ${requiredBasicSlugs.length} blok basic baru terdaftar di allBlocks`,
  requiredBasicSlugs.every((slug) => registeredSlugs.includes(slug)),
  `Terdaftar: ${registeredSlugs.join(', ')}`,
);
assert(
  'allBlocks berisi 32 blok (29 builder + 3 homepage blocks)',
  registeredSlugs.length === 32,
  `Jumlah aktual: ${registeredSlugs.length}`,
);
assert(
  'Blok Section tidak boleh muncul di columnBlocks (mencegah nesting rekursif)',
  !columnBlocks.some((block: any) => block.slug === 'section'),
);
assert(
  'Blok Hero tidak boleh muncul di columnBlocks (mencegah dua H1)',
  !columnBlocks.some((block: any) => block.slug === 'hero'),
);
assert(
  'Semua blok baru memiliki pengaturan anchorId & visibility',
  [...leafBlocks, SectionBlock].every((block: any) => {
    const names = collectFieldNames(block.fields);
    return names.includes('anchorId') && names.includes('visibility');
  }),
);
assert(
  'Semua 13 blok lama juga memiliki pengaturan anchorId & visibility',
  (allBlocks as any[])
    .filter((block) => !requiredBasicSlugs.includes(block.slug) && block.slug !== 'templateRef')
    .every((block: any) => {
      const names = collectFieldNames(block.fields);
      return names.includes('anchorId') && names.includes('visibility');
    }),
);

// Section dengan CTA di dalam kolom harus dihitung sebagai CTA nyata.
const landingWithSectionCta = {
  title: 'Promo dengan Section',
  slug: 'promo-section-cta',
  refCode: 'LP-SECTION-CTA',
  pageType: 'landing',
  _status: 'published',
  layout: [
    {
      blockType: 'section',
      background: 'cream',
      columns: [
        {
          width: 'half',
          content: [
            { blockType: 'heading', text: 'Promo Spesial' },
            { blockType: 'cta', headline: 'Chat Bidan Kala', buttonText: 'Reservasi' },
          ],
        },
        {
          width: 'half',
          content: [{ blockType: 'leadForm', heading: 'Reservasi Cepat' }],
        },
      ],
    },
  ],
};
const res4A = validatePageBuilderDoc(landingWithSectionCta);
assert(
  'Landing page dengan CTA di dalam Section DITERIMA',
  res4A.isValid,
  res4A.errors.join(' | '),
);

// Gambar Tunggal tanpa alt text harus ditolak.
const pageWithImageNoAlt = {
  title: 'Halaman Gambar',
  slug: 'halaman-gambar',
  _status: 'published',
  layout: [
    {
      blockType: 'image',
      image: { url: '/media/foto.webp' },
    },
  ],
};
const res4B = validatePageBuilderDoc(pageWithImageNoAlt);
assert('Gambar Tunggal tanpa Alt Text DITOLAK', !res4B.isValid);
assert(
  'Error Gambar Tunggal berkode MISSING_ALT_TEXT',
  res4B.fieldErrors.some((fe) => fe.code === 'MISSING_ALT_TEXT'),
);

// Klaim medis di dalam kolom Section juga tidak lagi diblokir (guard klaim medis deprecated 2026-12-30).
const pageWithNestedForbiddenClaim = {
  title: 'Halaman Section Klaim',
  slug: 'halaman-section-klaim',
  _status: 'published',
  layout: [
    {
      blockType: 'section',
      columns: [
        {
          width: 'full',
          content: [
            { blockType: 'heading', text: 'Terapi Ajaib Pasti Sembuh' },
            { blockType: 'cta', headline: 'Hubungi kami', buttonText: 'Chat' },
          ],
        },
      ],
    },
  ],
};
const res4C = validatePageBuilderDoc(pageWithNestedForbiddenClaim);
assert(
  'Klaim medis di dalam kolom Section DITERIMA setelah guard deprecated (isValid: true)',
  res4C.isValid,
  res4C.errors.join(' | '),
);
assert(
  'Klaim medis di dalam kolom Section tidak memunculkan FORBIDDEN_MEDICAL_CLAIM',
  !res4C.fieldErrors.some((fe) => fe.code === 'FORBIDDEN_MEDICAL_CLAIM'),
);

// Section kosong hanya memunculkan peringatan, bukan blokir publikasi.
const pageWithEmptySection = {
  title: 'Halaman Section Kosong',
  slug: 'halaman-section-kosong',
  _status: 'published',
  layout: [
    {
      blockType: 'section',
      columns: [{ width: 'full', content: [] }],
    },
  ],
};
const res4D = validatePageBuilderDoc(pageWithEmptySection);
assert(
  'Section tanpa isi memberi peringatan (tidak memblokir)',
  res4D.isValid && res4D.warnings.some((warning) => warning.includes('Seksi & Kolom')),
);

// HTML Kustom: script/event handler harus DIBLOKIR saat publikasi.
const pageWithUnsafeHtml = {
  title: 'Halaman HTML Tidak Aman',
  slug: 'halaman-html-tidak-aman',
  _status: 'published',
  layout: [
    {
      blockType: 'html',
      html: '<div onclick="alert(1)">Halo</div><script>alert("xss")</script>',
    },
  ],
};
const res4E = validatePageBuilderDoc(pageWithUnsafeHtml);
assert(
  'HTML Kustom dengan script/event handler DITOLAK',
  !res4E.isValid && res4E.fieldErrors.some((fe) => fe.code === 'UNSAFE_HTML'),
);

// HTML Kustom dengan mode sandbox: script diizinkan tetapi diberi peringatan.
const pageWithSandboxedHtml = {
  title: 'Halaman HTML Sandbox',
  slug: 'halaman-html-sandbox',
  _status: 'published',
  layout: [
    {
      blockType: 'html',
      allowScripts: true,
      html: '<div id="anim">Animasi</div><script>document.getElementById("anim").style.opacity = "0.5";</script>',
    },
  ],
};
const res4E2 = validatePageBuilderDoc(pageWithSandboxedHtml);
assert('HTML Kustom mode sandbox dengan script DITERIMA', res4E2.isValid, res4E2.errors.join(' | '));
assert(
  'HTML Kustom mode sandbox memberi peringatan keamanan',
  res4E2.warnings.some((warning) => warning.includes('iframe sandbox')),
);

// HTML Kustom yang aman diterima.
const pageWithSafeHtml = {
  title: 'Halaman HTML Aman',
  slug: 'halaman-html-aman',
  _status: 'published',
  layout: [
    {
      blockType: 'html',
      html: '<div class="kala-card" style="padding: 16px;">Konten HTML aman</div>',
    },
  ],
};
const res4F = validatePageBuilderDoc(pageWithSafeHtml);
assert('HTML Kustom yang aman DITERIMA', res4F.isValid, res4F.errors.join(' | '));

// HTML Kustom kosong ditolak.
const pageWithEmptyHtml = {
  title: 'Halaman HTML Kosong',
  slug: 'halaman-html-kosong',
  _status: 'published',
  layout: [{ blockType: 'html', html: '   ' }],
};
const res4G = validatePageBuilderDoc(pageWithEmptyHtml);
assert(
  'HTML Kustom kosong DITOLAK',
  !res4G.isValid && res4G.fieldErrors.some((fe) => fe.code === 'EMPTY_HTML_BLOCK'),
);

// --- 5. Pengujian Endpoint /api/validate (ED-002) ---
console.log('\n--- 5. Pengujian Endpoint /api/validate (ED-002) ---');

async function testEndpoint() {
  const config = await configPromise;
  const jobsCfg: any = (config as any).jobs
  assert(
    'Jobs runner autoRun aktif untuk queue default (ED-004)',
    Array.isArray(jobsCfg?.autoRun) &&
      jobsCfg.autoRun.some((c: any) => c?.queue === 'default' && Boolean(c?.cron)),
  )
  assert(
    'Task schedulePublish terdaftar di collections Articles & Pages',
    Boolean((config as any).collections?.find((c: any) => c.slug === 'articles')?.versions?.drafts?.schedulePublish) &&
      Boolean((config as any).collections?.find((c: any) => c.slug === 'pages')?.versions?.drafts?.schedulePublish),
  )
  assert(
    "admin.timezones.defaultTimezone = 'Asia/Jakarta'",
    (config as any).admin?.timezones?.defaultTimezone === 'Asia/Jakarta',
  )
  const validateEndpoint = config.endpoints?.find((e) => e.path === '/validate');
  assert('Endpoint /validate terdaftar pada payload.config (ED-002)', Boolean(validateEndpoint));
  assert('Endpoint /validate menggunakan metode HTTP POST', validateEndpoint?.method === 'post');

  if (validateEndpoint && typeof validateEndpoint.handler === 'function') {
    // Simulasikan request dry-run validasi
    const mockReq = {
      json: async () => ({
        collection: 'articles',
        data: emptyArticle,
      }),
    };
    const response: any = await (validateEndpoint.handler as any)(mockReq);
    const body = await response.json();
    assert('Endpoint mengembalikan status validasi: valid = false', body.valid === false);
    assert(
      'Endpoint mengembalikan fieldErrors terstruktur',
      Array.isArray(body.fieldErrors) && body.fieldErrors.length > 0
    );
  }
}

testEndpoint().then(() => {
  console.log('\n========================================================================================');
  if (failed === 0) {
    console.log(`🎉 SEMUA ${passed} PENGUJIAN VALIDASI EDITORIAL LULUS (0 GAGAL)! (guard klaim medis deprecated)`);
    console.log('========================================================================================\n');
    process.exit(0);
  } else {
    console.error(`❌ TERDAPAT ${failed} PENGUJIAN GAGAL DARI TOTAL ${passed + failed}!`);
    console.log('========================================================================================\n');
    process.exit(1);
  }
});
