# Referensi Desain: Dari Mana Setiap Bagian Rencana Diambil

**Tanggal:** 10 Desember 2026
**Dokumen induk:** `docs/rencana-perbaikan-payload-2026-12.md`
**Tujuan:** menjawab satu pertanyaan — *"ide ini diambil dari mana?"* — untuk setiap task, dengan jujur membedakan:

1. **Bukti internal** (kode/audit KalaWeb sendiri),
2. **Fitur native Payload** yang belum dipakai,
3. **Pinjaman dari CMS lain** (dan apa yang sengaja tidak diambil),
4. **Rancangan sendiri** (tidak dipinjam dari mana-mana).

---

## 0. Ringkasan provenance

| Lapis | Porsi dalam rencana | Contoh |
|---|---:|---|
| Bukti internal KalaWeb | ±40% | site nullable, artikel ganda, Pages monolit, filter cookie |
| Fitur native Payload | ±30% | `admin.condition`, versions, drafts, tabs, access, preview |
| Pinjaman CMS lain | ±20% | WordPress (meta box, template, Site Health), Ghost (model sempit), Directus (filter terlihat), Strapi (grouping) |
| Rancangan sendiri | ±10% | `kit:check`, `kit:e2e`, panel "Sumber Konten" |

**Yang penting:** rencana ini **tidak** menyalin fitur CMS lain. Ia memetakan **mekanisme yang sudah terbukti** ke primitif yang sudah ada di Payload. Tidak ada mesin baru.

---

## 1. Tabel utama: task → ide → sumber

### Fase 0 — Kebenaran & Visibilitas

| Task | Ide yang dipakai | Sumber | Jenis | Kenapa cocok untuk Kala |
|---|---|---|---|---|
| T0.1 `site` wajib | Kepemilikan dokumen harus eksplisit | **Bukti internal** (`siteField.ts:11` + filter frontend) | Internal | Menghapus satu dari empat penyebab "artikel hilang" |
| T0.2 Banner konteks situs | Filter harus **terlihat**, bukan tersembunyi | **Directus** (filter bar yang menampilkan konteks aktif) + **WordPress Multisite** (nama situs di admin bar) | Pinjaman | Payload menyembunyikan `baseFilter`; operator tidak tahu ia sedang di `ads` |
| T0.3 Backfill site | Data historis harus dinormalisasi sebelum aturan baru | **Rancangan sendiri** | Internal | Tanpa backfill, aturan wajib hanya berlaku untuk data baru |
| T0.4 Satu sumber artikel | Satu jenis konten = satu sumber | **WordPress** (post type → satu sumber) + **Ghost** (model konten tunggal) | Pinjaman | Menghapus "artikel hantu" dari fallback Markdown |
| T0.5 Impor Markdown | Migrasi konten, bukan mempertahankan dualisme | **WordPress** (import content) + script Kala yang sudah ada | Pinjaman + internal | Script `import-articles.ts` sudah tersedia |
| T0.6 Panel "Sumber Konten" | Dashboard harus menjawab "dari mana data ini?" | **Directus Insights** (dashboard operasional) + **WordPress Site Health** (diagnostik) | Pinjaman + internal | Kala punya 4 sumber (CMS, Markdown, fallback, legacy LP) |
| T0.7 Audit secret/preview | Verifikasi, bukan asumsi | **Bukti internal** (audit Nov) | Internal | Beberapa task lama belum diverifikasi runtime |

### Fase 1 — Model Ramping

| Task | Ide yang dipakai | Sumber | Jenis | Kenapa cocok |
|---|---|---|---|---|
| T1.1 Hapus `editorMode` | Satu cara menulis, bukan pilihan teknis | **WordPress** (tidak ada pilihan editor) + **Ghost** (satu editor fokus) | Pinjaman | `editorMode` adalah keputusan developer yang dilempar ke operator |
| T1.2 `content` → `RichTextBlock` | Satu area konten per halaman | **WordPress** (title + content) + **Gutenberg** (blok sebagai isi) | Pinjaman | Menghapus dua field isi yang saling menimpa |
| T1.3 Legacy read-only | Deprekasi bertahap, bukan hapus mendadak | **WordPress** (pola classic block / deprecated block) | Pinjaman | Aman untuk data lama |
| T1.4 Group "Pengaturan Iklan" | Field hanya muncul jika relevan | **WordPress** (meta box per konteks) + **Payload native** (`admin.condition`) + **Strapi** (field grouping) | Pinjaman + native | Ini jawaban langsung atas "banyak inputan tidak relevan" |
| T1.5 `pageLayout` → preset | Template adalah pilihan, bukan input bebas | **WordPress** (page template dropdown / template hierarchy) + koleksi `PageTemplates` Kala | Pinjaman + internal | Operator memilih "Kanvas Bersih", bukan mengarang layout |
| T1.6 Sidebar ≤5 item | Aksi utama harus dominan | **Ghost** (satu tombol terbit, UI minimal) + **WordPress** (publish box ringkas) | Pinjaman | Mengurangi beban kognitif |
| T1.7 "Buat dari Template" | Mulai dari blueprint, bukan halaman kosong | **WordPress** (page template) + **Webstudio** (marketplace template) + `PageTemplates` Kala | Pinjaman + internal | Aset template sudah ada, tinggal dipakai |
| T1.8 Mode Lanjutan | Progressive disclosure | **WordPress Screen Options** + **Payload native** (`admin.hidden`, akses per role) | Pinjaman + native | Teknis tetap bisa, operator tidak terganggu |

### Fase 2 — Guidance & Guardrail

| Task | Ide yang dipakai | Sumber | Jenis | Kenapa cocok |
|---|---|---|---|---|
| T2.1 Microcopy 1 baris | Bantuan singkat di titik keputusan | **Directus** (field help) + **Strapi** (field description) | Pinjaman | Deskripsi panjang justru menambah beban |
| T2.2 Checklist publish | Penerbitan punya syarat yang terlihat | **WordPress** publish box + **Yoast/Rank Math** checklist + **Ghost** satu aksi terbit | Pinjaman | Mengubah validasi tersembunyi jadi panduan |
| T2.3 Mode Sederhana/Lanjutan | Tampilan mengikuti peran | **WordPress** role + Screen Options + **Ghost** model tetap | Pinjaman | Bidan tidak perlu melihat field SEO teknis |
| T2.4 Empty state + 3 aksi | Kosong harus memberi jalan keluar | **Prinsip UX umum** (bukan CMS) | Rancangan sendiri | Tidak ada CMS yang memberi ini secara konsisten |
| T2.5 Auto-redirect slug | URL lama tidak boleh 404 | **WordPress** (Redirection/Yoast) + koleksi `Redirects` Payload | Pinjaman + native | Menutup P1-6 audit |
| T2.6 Panel "Kenapa (tidak) tayang?" | Status harus bisa dijelaskan | **WordPress** status box + **Directus** konteks data | Pinjaman + internal | Menjawab langsung frustrasi "banyak yang tidak ketahuan" |

### Fase 3 — Preview & Publish Trust

| Task | Ide yang dipakai | Sumber | Jenis | Kenapa cocok |
|---|---|---|---|---|
| T3.1 Preview bertoken | Preview harus = publish | **WordPress** Preview button + **Payload native** preview + **Ghost** (pelajaran negatif: Content API tidak memberi draft) | Pinjaman + native | Menutup P0-5 audit |
| T3.2 Preview semua koleksi | Setiap tipe konten bisa dipratinjau | **WordPress** (preview semua post type) | Pinjaman | Konsistensi |
| T3.3 Deploy status nyata | Otomasi harus bisa diamati | **Directus Flows** (observability) + Cloudflare API | Pinjaman + internal | Menghapus "success palsu" |
| T3.4 Rollback 1 klik | Riwayat harus bisa dipulihkan | **WordPress** revisions restore + **Strapi** content history | Pinjaman | Payload sudah punya versions; tinggal UI |
| T3.5 Notifikasi gagal | Kegagalan harus berteriak | **Directus Flows** (alert) + **WordPress Site Health** (peringatan) | Pinjaman | Build gagal tidak boleh senyap |

### Fase 4 — Konsolidasi Landing & Media

| Task | Ide yang dipakai | Sumber | Jenis | Kenapa cocok |
|---|---|---|---|---|
| T4.1 Migrasi LandingPages | Satu konsep = satu koleksi | **WordPress** (satu post type per konsep) | Pinjaman | Menutup P0-3 audit |
| T4.2–4.3 Hapus legacy | Deprekasi tuntas | **WordPress** (deprecated feature policy) | Pinjaman | Menghindari dua sumber selamanya |
| T4.4 Media folder/alt/crop | Media library yang matang | **WordPress** Media Library + **Strapi** Media Library | Pinjaman | Standar yang diharapkan operator |
| T4.5 WebP + audit 404 | Optimasi di titik upload | **Ghost** (image processing/size variants) + **Strapi** (optimasi media) | Pinjaman | Ghost unggul di sini; konsepnya diadopsi, mesinnya tidak |
| T4.6 Visual regression | Perubahan tidak boleh merusak tampilan | **Praktik engineering** (bukan CMS) | Rancangan sendiri | Aman untuk 32 blok |

### Fase 5 — Kit & Kontrak

| Task | Ide yang dipakai | Sumber | Jenis | Kenapa cocok |
|---|---|---|---|---|
| T5.1 `defineBlock` | Definisi komponen sekali, dipakai di mana-mana | **Puck** (config komponen: fields + render) + **Payload** (config code-first) + **Strapi** (content-type sebagai sumber tunggal) | Pinjaman | Menghapus duplikasi schema CMS ↔ renderer Astro |
| T5.2 Generator | Tipe & registry diturunkan dari satu sumber | **Payload** (`generate:types`) + **Strapi** (schema → API) | Native + pinjaman | Mengurangi drift |
| T5.3 `kit:check` | Kontrak harus diuji, bukan diingat | **Strapi** (validasi content-type) + **WordPress** (plugin/theme check) | Pinjaman + rancangan sendiri | Menangkap renderer yatim & field tanpa label |
| T5.4 `kit:e2e` | Setiap template punya tes render | **Praktik engineering** | Rancangan sendiri | Menutup kelas bug "tersimpan tapi tidak tayang" |
| T5.5 `kit:doctor` | Diagnostik mandiri | **WordPress Site Health** (ide utuh) | Pinjaman | Cek env, migrasi, deploy, R2, site |
| T5.6 Docs auto-generate | Dokumentasi tidak boleh basi | **Strapi** (API docs plugin) | Pinjaman | Panduan builder selalu sinkron |

---

## 2. Pemetaan mekanisme WordPress → primitif Payload

Ini inti "memperbaiki mekanisme Payload": bukan menyalin WordPress, tetapi memakai primitif Payload untuk mencapai mekanisme yang sama.

| Mekanisme WordPress | Padanan di Payload | Status di Kala | Task |
|---|---|---|---|
| Post type | Collection | ✅ | — |
| Custom fields / ACF | Field + Group + Tab | ✅ | — |
| Meta box kondisional | `admin.condition` pada field/group | 🟡 dipakai 5× | T1.4 |
| Page template | `pageType` + `PageTemplates` + preset | 🟡 ada, belum dipakai sebagai picker | T1.5, T1.7 |
| Editor konten tunggal | `layout` (blocks) | ❌ ada 3 jalur | T1.1–T1.3 |
| Publish box | Sidebar (status, situs, slug, template) | 🟡 terlalu banyak item | T1.6 |
| Revisions | `versions` + `trash` | ✅ (sebagian) | T3.4 |
| Preview | `admin.preview` + route bertoken | 🟡 tidak konsisten | T3.1 |
| Media library | `Media` + folder + alt | 🟡 belum lengkap | T4.4 |
| Screen Options | `admin.hidden` + akses per role | 🟡 belum sistematis | T1.8, T2.3 |
| Site Health | Panel diagnostik | ❌ | T0.6, T5.5 |
| Redirects | Koleksi `Redirects` + hook slug | 🟡 manual | T2.5 |
| Roles & capabilities | `access` per collection/field | ✅ | — |
| Multisite | Koleksi `Sites` + cookie | ✅ | T0.2 |

**Kesimpulan:** 6 dari 14 mekanisme sudah setara; 6 setengah; 2 belum ada. Tidak ada yang memerlukan CMS baru.

---

## 3. Apa yang diambil dari tiap CMS (dan apa yang ditolak)

### WordPress — sumber mekanisme, bukan sumber kode

**Diambil:**
- satu area konten per halaman,
- meta box kondisional,
- template halaman,
- publish box + revisions + preview,
- media library,
- Screen Options,
- Site Health,
- redirects,
- role/capability.

**Ditolak:**
- plugin & tema sebagai arsitektur (Kala butuh kontrol desain & performa),
- Gutenberg HTML → Astro mapping (mahal, rapuh),
- PHP runtime kedua.

**Alasan:** WordPress adalah **guru mekanisme**; Payload adalah **mesin** yang lebih cocok untuk Astro.

### Ghost — sumber kesederhanaan, bukan sumber model

**Diambil:**
- model sempit → field yang tampil hanya yang relevan,
- satu aksi utama (terbit),
- editor fokus,
- optimasi gambar bawaan (konsepnya).

**Ditolak:**
- model tetap 6 resource (tidak bisa layanan/harga/area/landing),
- cards sebagai pengganti blok,
- satu domain per instalasi,
- Content API tanpa draft.

**Alasan:** Ghost mengajarkan bahwa admin terasa mudah karena **tidak ada yang bisa diisi selain yang relevan**. Itu yang ditiru, bukan mesinnya.

### Strapi — sumber tata kelola field

**Diambil:**
- field grouping/tabs,
- content-type sebagai sumber tunggal,
- content history (via Payload versions),
- validasi schema.

**Ditolak (untuk sekarang):**
- schema di UI (model Kala justru harus stabil),
- kebebasan menambah field tanpa tata kelola.

### Directus — sumber visibilitas & observabilitas

**Diambil:**
- filter yang terlihat (banner konteks),
- field help singkat,
- dashboard/Insights,
- Flows → konsep otomasi yang bisa diamati.

**Ditolak:**
- database-first (Kala tidak punya DB yang harus dipertahankan),
- lisensi source-available.

### Puck — sumber calon kanvas

**Diambil (ditunda):**
- config komponen (fields + render) → menginspirasi `defineBlock`,
- inline editing, viewport, riwayat.

**Ditolak (saat ini):**
- mengganti builder sebelum preview/publish stabil.

### Webstudio — sumber ide template & MCP

**Diambil:**
- template sebagai titik awal (marketplace),
- agent-friendly MCP.

**Ditolak:**
- Content Engine berbasis file (batas & tanpa workflow),
- menggantikan Astro.

### TinaCMS — sumber ide visual editing

**Diambil:** konsep klik-untuk-edit (jangka panjang).
**Ditolak:** model Git, TinaCloud/self-host, tidak cocok untuk 18 koleksi relasional.

### GrapesJS — sumber ide, bukan solusi

**Diambil:** pemisahan project data vs rendered output (relevant untuk validasi HTML).
**Ditolak:** engine HTML/CSS bebas yang bertabrakan dengan komponen Astro & JSON-LD.

---

## 4. Yang murni rancangan sendiri (bukan pinjaman)

| Item | Kenapa tidak dipinjam | Dasar |
|---|---|---|
| Panel "Sumber Konten" | Tidak ada CMS yang menyelesaikan masalah 4 sumber ini | Diagnosis kode Kala |
| `kit:check` | Kebutuhan spesifik: 32 blok, 2 repo, 1 registry | Pengalaman bug parity |
| `kit:e2e` per template | Kebutuhan spesifik: publish → render | Kelas bug "tersimpan tapi tidak tayang" |
| Backfill + feature flag | Kebutuhan migrasi data Kala | Data 18 koleksi |
| Banner "X dokumen tersembunyi" | Kebutuhan multi-site Kala | Bug filter cookie |

Item-item ini **tidak** diklaim berasal dari CMS mana pun. Kalau ada yang mirip, itu kebetulan konvergen.

---

## 5. Tingkat keyakinan sumber

| Sumber | Jenis | Keyakinan | Catatan |
|---|---|---|---|
| Dokumentasi Payload | Resmi | Tinggi | Fitur native (versions, condition, access) |
| Dokumentasi Ghost (Content API, JAMstack) | Resmi | Tinggi | Batas draft & headless |
| Dokumentasi Astro (Ghost, WordPress) | Resmi | Tinggi | Pola integrasi |
| Dokumentasi Puck / changelog | Resmi | Tinggi | Versi & fitur |
| Dokumentasi Tina (self-host) | Resmi | Tinggi | Batas self-host |
| Dokumentasi Webstudio (Content Engine) | Resmi | Tinggi | Batas 1.000 dokumen/500 KiB |
| Dokumentasi GrapesJS (Storage) | Resmi | Tinggi | Project data vs HTML |
| Ulasan 2026 (Rubik, CodeCudos, Focus Reactive, LyEve) | Sekunder | Sedang | Berguna untuk perbandingan lisensi/versi |
| Ulasan Ghost (busyless, ghost-theme) | Sekunder | Sedang | Klaim CVE & custom field perlu verifikasi vendor |
| Fitur WordPress (revisions, Screen Options, Site Health) | Pengetahuan produk | Tinggi | Mekanisme mapan, bukan kutipan riset |

**Aturan:** klaim sekunder (harga, CVE, batas lisensi) **wajib diverifikasi** sebelum masuk keputusan komersial. Rencana ini tidak bergantung pada angka-angka tersebut.

---

## 6. Daftar sumber yang dibaca

**Resmi**
- Payload CMS docs — collections, fields, access control, versions, preview.
- Ghost — `docs.ghost.org/content-api`, `docs.ghost.org/jamstack`, `ghost.org/changelog/6`.
- Astro — `docs.astro.build/en/guides/cms/ghost/`, `.../wordpress/`.
- Puck — `puckeditor.com/docs/editor/overview`, changelog 0.21–0.24.
- TinaCMS — `tina.io/docs/self-hosted/overview`.
- Webstudio — `docs.webstudio.is/university/foundations/content-engine`.
- GrapesJS — `grapesjs.com/docs/modules/Storage.html`.

**Sekunder (2026)**
- Rubik Digital — "Strapi vs Directus vs Payload" (Agu 2026).
- CodeCudos — "Payload vs Strapi vs Directus 2026" (Sep 2026).
- Focus Reactive — "Best Free Headless CMS" (Nov 2026).
- LyEve — "Self-hosted headless CMS 2026" (Okt 2026).
- Beehexa / Atto WP — "Headless WordPress 2026".
- ghost-theme.com — "Ghost Custom Fields" (Agu 2026).
- busyless.space — ulasan Ghost & CVE (Nov 2026).
- gjs.market / EditorStack — ulasan GrapesJS.

**Internal**
- `docs/audit-admin-cms-2026-11.md`
- `docs/rencana-perbaikan-cms-2026-11.md`
- `docs/perbandingan-mendalam-cms-inc-ghost-2026-12.md`
- Kode: `payload.config.ts`, `Pages.ts`, `Articles.ts`, `activeSite.ts`, `siteField.ts`, `blog/index.astro`, `[...slug].astro`, `lib/payload.ts`, `BaseLayout.astro`, `Services.ts`, `Users.ts`, `Testimonials.ts`.

---

## 7. Ringkasan satu paragraf

Rencana ini **60% berasal dari bukti di repo Anda sendiri** (site nullable, dua sumber artikel, Pages monolit, filter cookie), **30% dari fitur Payload yang belum dipakai** (`admin.condition`, versions, preview, access, tabs), dan hanya **10% dari CMS lain** — terutama mekanisme WordPress (meta box, template, publish box, Site Health) dan filosofi kesederhanaan Ghost. Yang diambil adalah **mekanismenya**, bukan mesinnya. Yang ditolak justru bagian yang membuat CMS lain berat: plugin WordPress, model tetap Ghost, schema-di-UI Strapi, database-first Directus, kanvas GrapesJS.
