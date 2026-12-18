# Audit UI/UX Admin CMS KalaWeb — 18 Desember 2026

**Tanggal audit:** 18 Desember 2026
**Objek:** `apps/cms` — Payload 3.91.0 + Next.js 15.4.11 + React 19 (`apps/cms/package.json:55-66`), admin produksi `https://admin.kalababyspa.com` (`apps/cms/src/payload.config.ts:68-76`)
**HEAD repo saat audit:** `a8dfda7380af2c18649b5f0b763f24ae42df9b6f` (`docs: catat keputusan overdue scheduled post (pilihan B)`)
**Mode audit:** statis-kode + test unit existing (test:uiux, test:schedule, typecheck). **Bukan** audit runtime login: tidak ada login ke produksi, tidak ada kredensial yang dipakai atau dicetak, tidak ada data yang diubah. Semua isu yang membutuhkan bukti runtime (render group di browser, kontras terukur, keyboard, responsif aktual, login/akun, perilaku 7 role di layar nyata) dilabeli **belum terverifikasi runtime** dan tidak diberi skor final selain catatan risiko.
**Sifat:** read-only. Satu-satunya file yang dibuat oleh audit ini adalah dokumen ini. Tidak ada edit kode, tidak ada commit/push/deploy, tidak ada panggilan endpoint mutasi (publish/schedule-cancel/rollback/retry/delete), tidak ada hapus/trash data apa pun.
**AGENTS.md:** tidak ada di root repo pada awal audit (dicek di Fase 0). Bila nanti ditambahkan, audit berikutnya wajib membacanya.

---

## 0. Ringkasan Eksekutif

### 0.1 Verdict

CMS ini **sudah jauh lebih baik daripada audit November 2026** pada hal-hal yang bisa dibuktikan dari kode: crash builder media kosong sudah diperbaiki di akarnya, skor SEO di daftar tidak lagi menampilkan 0 palsu untuk dokumen yang belum diaudit, navigasi dan judul dashboard sudah memakai token tema, tanggal/harga/boolean sudah dilokalisasi, builder sudah menjadi dialog semantik dengan focus trap dan onboarding, dan scheduled post sudah memiliki runner, label jadwal, endpoint status/batal, serta 44 test logika yang lulus. Fondasi produknya kuat dan niat desainnya jelas.

Namun ada **satu temuan P0 baru yang terbukti dari kode** dan harus diperbaiki sebelum daftar Artikel dipakai sebagai jalur utama: tombol **"Trash" di daftar Artikel kustom sebenarnya menghapus permanen** (memakai `DELETE`), padahal teks konfirmasinya menjanjikan artikel "dapat dipulihkan dari Sampah" (lihat F-ART-01). Info UI yang salah pada aksi destruktif adalah risiko hilang data — ini bukan soal kosmetik.

Di luar itu, pola berulang yang paling dominan adalah **UI menampilkan aksi atau angka yang tidak terhubung ke kontrak di belakangnya**:

1. Tautan SEO dashboard mengirim filter yang tidak dibaca halaman tujuan (F-DASH-01). Kartu draf menghitung semua koleksi, tetapi tautannya hanya ke artikel (F-DASH-02).
2. Aksi sensitif tampil untuk semua role di UI, baru ditolak server setelah diklik: tambah situs, retry deploy, rollback satu-klik (F-ROLE-01, F-OPS-01).
3. Status jadwal tidak konsisten antarlayar: daftar Artikel dan panel "Kenapa tayang" menampilkannya, daftar Halaman bawaan dan header Builder tidak (F-PAGE-01).
4. Warna komponen kustom masih didominasi literal terang hardcoded, token tema yang sudah disiapkan (`kala-dashboard.scss`) tidak dipakai dashboard, dan satu modal (checklist publish) tidak punya focus trap/Escape (F-DESIGN-01, F-A11Y-01).
5. Konfirmasi destruktif masih campur: sebagian `window.confirm` native, rollback satu-klik justru tanpa konfirmasi sama sekali (F-CONFIRM-01, F-OPS-01).

**Kesimpulan praktis:** CMS ini **layak dipakai dengan pendampingan** untuk tugas harian biasa (tulis artikel, edit halaman lewat builder, unggah media dengan alt, kelola layanan), tetapi **belum layak untuk operasi mandiri tanpa pengawasan** pada tiga hal: (a) aksi Trash di daftar Artikel, (b) pengelolaan jadwal terbit/turun termasuk trash dari UI bawaan Payload, dan (c) rollback/deploy. Skor numerik di laporan ini hanya menghitung temuan yang terverifikasi statis; butir runtime yang belum terverifikasi (terutama P0-01 lama soal render group) tidak diberi skor, sehingga angka keseluruhan **tidak boleh dibaca sebagai jaminan kesiapan produksi**.

### 0.2 Skor dimensi (rubrik plan, hanya temuan terverifikasi statis)

Rumus: `skor = max(0, 10 - (3×P0 + 1×P1 + 0,3×P2))` per dimensi, 1 desimal. Keseluruhan = rata-rata 14 dimensi yang dinilai. Detail di Bab 5 dan Bab 8.

| Dimensi | Skor | Isi utama |
|---|---:|---|
| IA & navigasi | 9,4 | 2×P2 |
| Discoverability | 8,4 | 1×P1, 2×P2 |
| Alur tugas inti | 9,0 | 1×P1 |
| Konsistensi pola/design system | 8,0 | 2×P1 |
| Form/validasi/error | 8,7 | 1×P1, 1×P2 |
| Status visibility & feedback | 8,1 | 1×P1, 3×P2 |
| Daftar/tabel | 9,7 | 1×P2 |
| Dashboard | 7,4 | 2×P1, 2×P2 |
| Aksesibilitas | 7,7 | 2×P1, 1×P2 |
| Responsivitas | 9,0 | 1×P1 |
| Konsistensi bahasa | 9,7 | 1×P2 |
| UX berbasis peran | 8,7 | 1×P1, 1×P2 |
| Pencegahan & pemulihan error | 4,7 | 1×P0, 2×P1, 1×P2 |
| Bantuan/SOP in-product | 9,7 | 1×P2 |
| **Keseluruhan (statis saja)** | **8,4** | 31 temuan: 1×P0, 14×P1, 16×P2 |

Dimensi **tidak dinilai secara runtime**: tidak ada dimensi yang dinyatakan "tidak dinilai" pada mode statis ini karena setiap dimensi memiliki bukti kode, tetapi skor runtime bisa jauh lebih rendah — terutama bila P0-01 lama (group field tidak ter-render di browser) masih terjadi di produksi. Lihat Bab 10.

### 0.3 Lima temuan teratas

| Peringkat | ID | Temuan | Severity |
|---|---|---|---:|
| 1 | F-ART-01 | "Trash" daftar Artikel memakai DELETE = hapus permanen, teksnya menjanjikan bisa dipulihkan | **P0** |
| 2 | F-SCHED-01 | Trash dari UI bawaan Payload (PATCH deletedAt) tidak memicu pembatalan jadwal secara eksplisit | P1 |
| 3 | F-ROLE-01 | Aksi tambah situs / retry deploy / rollback tampil untuk role yang tidak berhak, ditolak setelah klik | P1 |
| 4 | F-DASH-01 + F-DASH-02 | Tautan SEO dan kartu draf dashboard tidak membuka daftar yang dijanjikan labelnya | P1 |
| 5 | F-OPS-01 | Rollback satu-klik tanpa konfirmasi dan tanpa ringkasan versi yang akan dipulihkan | P1 |

### 0.4 Batasan audit ini

- Tanpa login produksi: perilaku login, lupa password, akun, reset, daftar per-role, dan render aktual di browser **belum terverifikasi runtime**.
- State server live scheduled post (job 1–6, cron VPS) **tidak diverifikasi ulang** pada audit ini; hanya commit dan dokumen keputusan di repo yang diverifikasi (Bab 7, D-01).
- Kontras warna, urutan fokus keyboard, dan perilaku responsif pada viewport nyata tidak diukur; yang dinilai adalah struktur kode (literal warna, ada/tidaknya focus trap, media query, lebar tetap).
- Isi data produksi (jumlah dokumen per koleksi, skor SEO tersimpan) tidak diambil karena tanpa sesi login yang sah.

---

## 1. Metode, Cakupan, dan Baseline

### 1.1 Metode

1. **Fase 0 baseline:** verifikasi HEAD, status git awal, keberadaan AGENTS.md, menjalankan test existing tanpa menyentuh DB (`test:uiux`, `test:schedule`) dan `npx tsc --noEmit`.
2. **Fase A inventarisasi & delta:** enumerasi koleksi/global/endpoint/komponen dari `payload.config.ts`, folder `collections/`, `globals/`, `endpoints/`, dan `importMap.js`; matriks role dari `access/roles.ts` dicocokkan dengan `hidden` per koleksi dan gate aksi di dashboard/switcher. Dokumen lama dibaca penuh sebagai klaim untuk diverifikasi ulang: `docs/audit-uiux-admin-cms-2026-11-05.md`, `docs/rencana-perbaikan-uiux-cms-2026-11.md`, `docs/progress-perbaikan-uiux-cms-2026-11.md`.
3. **Fase B audit per area B-01 s.d. B-08:** pembacaan kode komponen dan konfigurasi tiap area, termasuk telusur kode Payload di `node_modules/payload` dan `node_modules/@payloadcms/ui` untuk jalur trash/delete (read-only, tanpa menjalankan mutasi).
4. **Fase C lintas dimensi:** inventaris literal warna, pola modal/fokus, media query, glosarium status, matriks peran, pola error/loading/empty, dan konsistensi dokumen bantuan.
5. **Fase D scheduled post pasca-live:** verifikasi commit, pembacaan helper/endpoint/hook, analisis statis jalur trash, dan hasil `test:schedule`.
6. **Fase E sintesis:** normalisasi temuan per akar masalah (satu akar = satu temuan), scoring rubrik, penulisan laporan ini, lalu validasi file (heading, placeholder, hitungan bukti path:baris, git status akhir).

Setiap temuan wajib memiliki bukti `path:baris` dari pembacaan sesi ini. Klaim planner di prompt delegasi diperlakukan sebagai hipotesis awal dan diverifikasi/ditolak satu per satu; Bab 7 mencatat hasilnya. Hipotesis yang belum bisa dibuktikan diberi label HIPOTESIS, dan isu runtime masuk Bab 10 tanpa skor.

### 1.2 Baseline Fase 0 (output asli, ringkas)

Perintah dijalankan dari root repo (test) dan dari `apps/cms` (typecheck):

| Pemeriksaan | Hasil |
|---|---|
| `git rev-parse HEAD` | `a8dfda7380af2c18649b5f0b763f24ae42df9b6f` |
| `git log -1 --oneline` | `a8dfda7 docs: catat keputusan overdue scheduled post (pilihan B)` |
| `git status --short` awal | kosong (bersih) |
| AGENTS.md | tidak ada |
| `npm run test:uiux --workspace=cms-kala` | **exit 0 — 26 lulus, 0 gagal** (media utils, SEO display, regresi sumber, config group) |
| `npm run test:schedule --workspace=cms-kala` | **exit 0 — 44 pengujian lulus, 0 gagal** (format WIB, 6 kombinasi derive, upcoming/pending/cancel dengan payload tiruan) |
| `npx tsc --noEmit` (apps/cms) | **exit 0**, tanpa output error |

Commit scheduled post terverifikasi dari git: `d9c64d5 feat(cms): aktifkan scheduled post job runner dan UI terjadwal` (17 file, termasuk `endpoints/schedule.ts`, `utilities/scheduledPublish.ts`, `lib/scheduleDisplay.ts`, `scripts/test-schedule.ts`) dan `a8dfda7` (keputusan overdue pilihan B di `docs/runbook-teknis.md`).

### 1.3 Cakupan per area

| Area | Objek yang dibaca |
|---|---|
| B-01 Shell/login/akun/navigasi | `payload.config.ts` blok admin, `app/(payload)/layout.tsx`, `custom.scss`, `SiteSwitcher.tsx`, `SiteContextBanner.tsx` |
| B-02 Dashboard | `CustomDashboard.tsx` penuh (2.000+ baris, dibaca per blok kartu/query) |
| B-03 Artikel | `ArticleListView.tsx`, `collections/Articles.ts`, `fields/seoFields.ts`, `fields/seoAuditFields.ts`, `SeoPanelField.tsx`, `SeoScoreCell.tsx`, `QuickSummaryField.tsx`, `CategoryField.tsx`, `PublishChecklistPanel.tsx`, `WhyLivePanel.tsx`, `OneClickRollbackButton.tsx`, `lib/seo-engine/display.ts`, `endpoints/schedule.ts` |
| B-04 Pages & Builder | `collections/Pages.ts`, `builder/BuilderField.tsx`, `SectionTree.tsx`, `SectionSettings.tsx` (bagian pola), `AddSectionMenu.tsx`, `MediaPickerModal.tsx`, `PreviewFrame.tsx`, `SortableSection.tsx`, `BuilderErrorBoundary.tsx`, `media-utils.ts`, `useFocusTrap.ts` (dipakai semua dialog builder) |
| B-05 Media & picker | `collections/Media.ts`, `MediaPickerModal.tsx` |
| B-06 Layanan & Klinik | `Services.ts`, `Midwives.ts`, `ServiceAreas.ts`, `Testimonials.ts`, `FAQ.ts`, `PriceCell.tsx`, `utilities/validators.ts` |
| B-07 Beranda/template/legacy | `SiteHomeSettings.ts`, `collections/Sites.ts`, `globals/SiteSettings.ts`, `PageTemplates.ts`, `BlockTemplates.ts`, `LandingPages.ts`, `fields/siteSettingsFields.ts` (struktur group) |
| B-08 Operasional & akses | `Sites.ts`, `Deployments.ts`, `DeployRetryButton.tsx`, `Redirects.ts`, `HelpCenter.ts`, `NewsletterSubscribers.ts`, `Users.ts`, `access/roles.ts`, `endpoints/operations.ts`, `endpoints/preview.ts`, `endpoints/schedule.ts` |

---

## 2. Inventarisasi dan Matriks Peran

### 2.1 Koleksi, global, endpoint, komponen (terkonfirmasi ulang)

Konfigurasi utama ada di `apps/cms/src/payload.config.ts:322-351` (daftar koleksi per grup sidebar), blok admin di `:102-123`, endpoint inline di `:156-279`, dan `jobs.autoRun` di `:283-291`.

**Koleksi: 17 terdaftar default + 1 legacy kondisional = 18 definisi.**

| Grup sidebar | Koleksi (slug) | Label UI | Catatan hidden |
|---|---|---|---|
| Konten & Blog | Artikel Edukasi (`articles`) | `Articles.ts:19` | hidden untuk `midwife_coordinator` (`Articles.ts:35-38`); **daftar kustom** `ArticleListView` |
| Konten & Blog | Pustaka Media (`media`) | `Media.ts:18` | tidak ada `hidden` per role; akses baca semua user login |
| Halaman Website | Semua Halaman (`pages`) | `Pages.ts:37` | hidden untuk `author`, `midwife_coordinator` (`Pages.ts:47-50`) |
| Halaman Website | Konten Beranda (`site-home-settings`) | `SiteHomeSettings.ts:17-18` | hidden untuk `author`, `midwife_coordinator`, `seo` (`SiteHomeSettings.ts:30-33`) |
| Halaman Website | Landing Page Iklan (`landing-pages`) | `LandingPages.ts:17` | **hanya terdaftar bila `LANDING_PAGES_LEGACY=true`** (`payload.config.ts:330-332`); `hidden: () => true` (`LandingPages.ts:28`) |
| Halaman Website | Template Halaman (`page-templates`) | `PageTemplates.ts:9` | hidden untuk `author`, `midwife_coordinator` |
| Halaman Website | Template Blok (`block-templates`) | `BlockTemplates.ts:9` | hidden untuk `author`, `midwife_coordinator` |
| Layanan & Klinik | Layanan (`services`) | `Services.ts:13` | hidden untuk `author`, `midwife_coordinator` |
| Layanan & Klinik | Bidan & Tenaga Medis (`midwives`) | `Midwives.ts:12` | hidden untuk `author` |
| Layanan & Klinik | Wilayah Layanan (`service-areas`) | `ServiceAreas.ts:11` | hidden untuk `author`, `midwife_coordinator` |
| Layanan & Klinik | Testimoni Bunda (`testimonials`) | `Testimonials.ts:11` | hidden untuk `author` |
| Layanan & Klinik | Tanya Jawab / FAQ (`faq`) | `FAQ.ts:11` | hidden untuk `author`, `midwife_coordinator` |
| Pengaturan & Bantuan | Pengaturan Situs (`sites`) | `Sites.ts:26-27` | **tidak ada `hidden` per role** — terlihat semua role (`Sites.ts:29-35`) |
| Pengaturan & Bantuan | Riwayat Deploy Website (`deployments`) | `Deployments.ts:13-14` | tidak ada `hidden` per role; baca semua user login |
| Pengaturan & Bantuan | Peralihan URL / Redirect (`redirects`) | `Redirects.ts:10` | hidden untuk `author`, `midwife_coordinator` |
| Pengaturan & Bantuan | Panduan SOP (`help-center`) | `HelpCenter.ts:7` | baca publik (`read: () => true`) |
| Pengaturan & Bantuan | Subscriber Newsletter (`newsletter-subscribers`) | `NewsletterSubscribers.ts:15` | hidden kecuali superadmin (`:24`); akses superadmin |
| Pengaturan & Bantuan | Pengguna & Tim (`users`) | `Users.ts:7` | hidden kecuali superadmin (`:14`) |

**Global: 1.** `site-settings` — label "Konten Beranda (Legacy Global)", `hidden: () => true` (`globals/SiteSettings.ts:14-19`), dipertahankan untuk kompatibilitas endpoint build web lama (`:7-10`). Ini penyebab tiga konsep pengaturan situs yang berdekatan namanya (F-HOME-01): koleksi `sites` "Pengaturan Situs", koleksi `site-home-settings` "Konten Beranda", dan global legacy "Konten Beranda (Legacy Global)" yang tersembunyi.

**Endpoint kustom dan pemicu UI-nya:**

| Endpoint | Definisi | Pemicu UI | Gate role |
|---|---|---|---|
| `GET /api/preview?collection&slug&token` | `payload.config.ts:203-265` | tombol Preview Payload (whitelist koleksi di `:229-235`) | login atau token preview |
| `GET /api/preview-token`, `/preview-redirect`, `/preview-draft` | `endpoints/preview.ts:116,135,153` | Preview daftar Artikel (`ArticleListView.tsx:578`), preview Builder, field `preview` koleksi | role whitelist `:6` (superadmin, operator, marketing, seo, author) |
| `POST /api/deploy-retry` | `endpoints/operations.ts:23-60` | `DeployRetryButton.tsx:16-21` di daftar Deployments | superadmin/operator (`operations.ts:31-35`) |
| `POST /api/rollback-version` | `endpoints/operations.ts:66-152` | `OneClickRollbackButton.tsx:22-27` di sidebar Artikel/Halaman | superadmin/operator (`operations.ts:77-81`) |
| `GET /api/schedule-status` | `endpoints/schedule.ts:34-106` | (API status; konsumsi utama internal) | per koleksi: artikel (`:12`) / halaman (`:13`) |
| `POST /api/schedule-cancel` | `endpoints/schedule.ts:109-174` | "Batalkan Jadwal" daftar Artikel (`ArticleListView.tsx:359-362`) | per koleksi (`:128-134`) + scoping situs aktif (`:137-161`) |
| `GET /api/articles-admin-list` | `endpoints/schedule.ts:177-289` | `ArticleListView.tsx:150` (daftar Artikel kustom) | role artikel (`:185-191`) |
| `POST /api/validate` | `payload.config.ts:162-200` | dry-run validasi (tanpa UI langsung; untuk agent/UI) | handler internal |
| `GET /api/deploy-status` | `payload.config.ts:267-279` | dashboard (`CustomDashboard.tsx:418` memanggil helper yang sama) | wajib login (`:270-275`) |

**Komponen kustom:** folder `components/admin/` berisi 32 file (15 komponen top-level + 17 file di `builder/` termasuk hook/util). Yang terdaftar di `importMap.js:72-86` dan config: `SiteSwitcher` (beforeNavLinks, `payload.config.ts:117`), `CustomDashboard` (view dashboard, `:119-121`), `SiteContextBanner` (beforeList banyak koleksi), `SiteContextResetButton`, `ArticleListView` (view list Artikel, `Articles.ts:29-31`), `SeoPanelField`, `SeoScoreCell`, `QuickSummaryField`, `CategoryField`, `PublishChecklistPanel`, `WhyLivePanel`, `OneClickRollbackButton`, `TemplatePickerField`, `PriceCell`, `DeployRetryButton`, `BuilderField` + subkomponen builder (`SectionTree`, `SectionSettings`, `AddSectionMenu`, `MediaPickerModal`, `PreviewFrame`, `SortableSection`, `BuilderValidationBanner`, `BuilderErrorBoundary`, hook `useFocusTrap`/`useBuilderHistory`/`useBuilderLayout`/`useBuilderSave`), dan `FaqItemRowLabel` (`importMap.js:50`). **Tidak ada view kustom** login/lupa-password/akun/reset — semuanya bawaan Payload; hanya dashboard dan daftar Artikel yang diganti.

### 2.2 Matriks peran × modul (dari kode, bukan runtime)

Sumber kebenaran akses: `access/roles.ts:7-14` (7 role), `:32` (role teknis: superadmin, operator, seo, automation), `:40-82` (fungsi akses per modul), `hidden` per koleksi di atas, dan gate khusus (`Articles.ts:92-108` untuk automation). Tanda: ✓ = boleh buat/ubah sesuai fungsi akses; baca = boleh lihat di sidebar/API tetapi tidak boleh buat/ubah; — = tersembunyi/tidak berhak. **Seluruh matriks ini belum teruji runtime per role** — kolom ini adalah kontrak kode, bukan bukti layar.

| Modul | superadmin | operator | author | seo | midwife_coordinator | marketing | automation |
|---|---|---|---|---|---|---|---|
| Artikel | ✓ | ✓ | ✓ | ✓ | — (hidden) | baca, tanpa buat | ✓ draf saja* |
| Halaman + Template | ✓ | ✓ | — | ✓ | — | ✓ | — |
| Media (buat/unggah) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ (semua user login, `Media.ts:31`) |
| Media (hapus permanen) | ✓ | ✓ | — | — | — | — | — (`Media.ts:33-36`) |
| Layanan / Area / FAQ | ✓ | ✓ | — | ✓ | — | — | — (`roles.ts:54-77`) |
| Bidan / Testimoni | ✓ | ✓ | — | ✓ | ✓ | — | — (`roles.ts:64-72`) |
| Konten Beranda (`site-home-settings`) | ✓ | ✓ | — | — (hidden) | — | ✓ (`roles.ts:79-82`) | — |
| Pengaturan Situs (`sites`) kelola | ✓ | ✓ | — | — | — | — | — (`Sites.ts:18-21,40-42`) |
| Redirects buat/ubah | ✓ | ✓ | — | **— padahal label role menjanjikan** | — | ✓ (`roles.ts:79-82`) | — |
| Deploy retry / rollback | ✓ | ✓ | — (tapi tombol tampil) | — | — | — | — (`operations.ts:31,77`) |
| Pengguna & Newsletter | ✓ | — (hidden) | — | — | — | — | — |
| Jadwal artikel (`schedule-cancel`) | ✓ | ✓ | ✓ | ✓ | — | — | ✓ (`schedule.ts:12,128-134`) |

\* Automation dibatasi di lapisan hook: hanya boleh draf, tidak boleh publish langsung atau mengedit artikel terbit secara live, dan penjadwalan oleh bot ikut gagal fail-closed (`Articles.ts:94-108`, `beforeDelete` menolak hapus di `:189-195`).

Catatan ketidaksesuaian yang dibawa ke temuan:

- Label opsi role di `Users.ts:68` menyebut seo mengurus "Redirects", tetapi fungsi akses Redirects memakai `canManageSiteSettings` (superadmin/operator/marketing, `roles.ts:79-82`) — seo melihat menu Redirects (tidak di-hidden khusus seo) tetapi tidak bisa membuat/mengubah. Masuk F-ROLE-01 sebagai gejala tambahan.
- Gate dashboard menyimpang dari fungsi akses aktual: dashboard tidak mengizinkan automation membuat artikel (`CustomDashboard.tsx:51`) padahal `canManageArticles` mengizinkan (`roles.ts:49-52`), dan dashboard tidak mengizinkan seo mengelola bidan (`:53`) padahal `canManageMidwives` mengizinkan seo (`roles.ts:64-67`). Masuk F-DASH-04.
- `Sites` tidak punya `hidden` per role, sehingga semua role melihat "Pengaturan Situs" di sidebar walaupun hanya superadmin/operator yang boleh mengubah (`Sites.ts:29-43`); baca bersifat publik untuk build (`:39`). Masuk F-ROLE-01/F-HOME-01.

---

## 3. Peta Navigasi dan Alur Tugas Inti

```
Sidebar (Payload, grup dari konfigurasi koleksi)
├── Konten & Blog
│   ├── Artikel Edukasi ── daftar KUSTOM (ArticleListView: search judul, filter status,
│   │                     quick edit, bulk, aksi baris, batalkan jadwal, terbitkan sekarang)
│   └── Pustaka Media
├── Halaman Website
│   ├── Semua Halaman ── daftar bawaan Payload + SiteContextBanner; edit: Builder visual
│   │                     (selalu aktif) + form blok klasik (khusus teknis) + arsip rich text
│   ├── Konten Beranda (per situs)
│   ├── Template Halaman / Template Blok
│   └── (arsip tersembunyi: landing-pages legacy kondisional, global site-settings)
├── Layanan & Klinik: Services, Midwives, ServiceAreas, Testimonials, FAQ
└── Pengaturan & Bantuan: Sites ("Pengaturan Situs"), Deployments, Redirects,
                          HelpCenter, NewsletterSubscribers (superadmin), Users (superadmin)
Header/samping: SiteSwitcher (pilih situs aktif → reload halaman, cookie 1 tahun)
Dasbor: hanya lewat route /admin bawaan (tidak ada item sidebar khusus;
        beforeNavLinks hanya berisi SiteSwitcher — payload.config.ts:116-123)
```

Alur tugas inti yang dinilai pada audit ini:

1. **Tulis & terbitkan artikel** — daftar kustom → buat/edit → tab Konten/SEO/Penulis → sidebar (slug, kategori, checklist, panel kenapa-tayang, rollback) → terbitkan/jadwalkan. Terhambat oleh: alt heroImage wajib tanpa gambar (F-ART-06), modal checklist tanpa focus trap (F-A11Y-01), dan label status campur bahasa (F-LANG-01).
2. **Jadwalkan terbit/turun** — dari drawer jadwal Payload di edit dokumen, atau pantau dari daftar Artikel/dashboard/sidebar WhyLive. Terhambat oleh: label jadwal tidak ada di daftar Pages dan header Builder (F-PAGE-01), trash bawaan tidak membatalkan jadwal secara eksplisit (F-SCHED-01), cancel yang gagal hanya tercatat di log (F-SCHED-04).
3. **Susun halaman visual** — BuilderField (dialog fullscreen, katalog seksi, media picker, preview iframe, undo/redo, onboarding). Relatif kuat; terhambat font kecil panel pengaturan (F-BUILD-01) dan header status yang buta jadwal (F-PAGE-01).
4. **Kelola pustaka media** — daftar Media bawaan + picker di builder. Picker hanya mencari lewat `alt` dan hanya saat Enter (F-MEDIA-01).
5. **Triage harian dari dashboard** — kartu draf, isu SEO, jadwal mendatang, status deploy, sumber konten. Terhambat tautan yang tidak sesuai janji label (F-DASH-01, F-DASH-02) dan hitungan berbasis sampel 50 dokumen per koleksi (F-DASH-03).
6. **Operasi situs** — ganti situs aktif, retry deploy, rollback versi. Terhambat reload tanpa peringatan simpan (F-SHELL-01) dan aksi tanpa gate role di UI (F-ROLE-01, F-OPS-01).

---

## 4. Temuan per Area

Konvensi kartu temuan (satu akar masalah = satu temuan; gejala turunan ditulis sebagai dampak):

`[ID | Judul | Area/Dimensi utama | Severity | Status bukti | Bukti path:baris | Dampak admin | Akar masalah | Rekomendasi berbasis akar (state/flow/komponen/kontrak) | Cara verifikasi ulang]`

Status bukti: **Statis-terbukti** = dibaca langsung dari kode sesi ini; **Belum-runtime** = butuh browser/login untuk memastikan, tidak masuk skor temuan final selain yang ditandai.

### B-01 Shell, login/akun, navigasi, SiteSwitcher, SiteContextBanner

**Yang sudah baik (bukti):** label switcher memakai `htmlFor` yang benar (`SiteSwitcher.tsx:99-114`), pilihan situs memakai cookie dengan fallback aman bila situs hilang (`:50-55`), sidebar grup memakai token tema (`custom.scss:13,44,75,82,96`), daftar bawaan Payload dibungkus scroll horizontal lewat `.table-wrap` (`custom.scss:110-113`), dan teks kosong/noLabel sudah dilokalisasi (`payload.config.ts:358-364`).

**F-SHELL-01 | Ganti situs langsung reload tanpa peringatan perubahan belum disimpan | B-01 / Pencegahan error | P1 | Statis-terbukti**
Bukti: `SiteSwitcher.tsx:66-81` — memilih situs menulis cookie lalu `window.location.reload()` (juga untuk "Semua situs" di `:72-75` dan tambah website di `:68-69`); tidak ada pengecekan status form kotor. Dampak: editor yang sedang mengisi form lama di tab yang sama kehilangan isian tanpa peringatan, terutama karena switcher menempel di sidebar semua layar admin. Mitigasi bawaan Payload (autosave 1.500 ms di Artikel/Halaman, `Articles.ts:57-60`) mengurangi tetapi tidak menghilangkan risiko untuk form tanpa autosave dan perubahan yang belum sempat tersimpan. Akar: aksi konteks-situs diperlakukan sebagai navigasi biasa, bukan transisi state yang berpotensi destruktif. Rekomendasi: sebelum reload, periksa indikator kotor dari form Payload (atau dengarkan event perubahan) dan tampilkan konfirmasi modal yang menjelaskan isian belum tersimpan akan hilang; atau tunda pergantian situs sampai navigasi Berikutnya yang sadar-state. Verifikasi ulang: isi form koleksi non-autosave, ganti situs, pastikan ada konfirmasi dan tidak ada reload sebelum konfirmasi.

**F-IA-01 | Tidak ada item Dasbor di sidebar dan tidak ada pencarian global | B-01 / IA & navigasi | P2 | Statis-terbukti (ketidakhadiran di config)**
Bukti: blok admin hanya mendaftarkan `beforeNavLinks: [SiteSwitcher]` dan view dashboard (`payload.config.ts:116-123`); tidak ada komponen nav-link dasbor maupun pencarian global di `importMap.js:72-86`. Dampak: pengguna yang sedang berada di koleksi tertentu harus mengandalkan logo/ikon header bawaan untuk pulang ke dasbor dan harus membuka koleksi satu per satu untuk mencari dokumen. Ini kelanjutan temuan lama P1-12 yang belum dikerjakan ("Belum" di progress November). Akar: jalur pulang dan penemuan lintas-koleksi tidak dirancang sebagai komponen nav tersendiri. Rekomendasi: tambahkan item "Dasbor" sebagai nav-link pertama di atas grup, dan pertimbangkan command-palette pencarian judul lintas artikel/halaman (kontrak: query judul + tipe + status, bukan pencarian global bebas). Verifikasi ulang: dari halaman edit mana pun, satu klik/kontras keyboard mencapai dasbor; pencarian menemukan artikel dan halaman dari satu input.

**F-HOME-01 | Tiga konsep "pengaturan situs/beranda" dengan nama berdekatan | B-01+B-07 / IA & navigasi | P2 | Statis-terbukti**
Bukti: `Sites.ts:26-27` (plural "Pengaturan Situs"), `SiteHomeSettings.ts:17-18,28-29` ("Konten Beranda" per situs, dengan deskripsi pembeda), `globals/SiteSettings.ts:14,19` ("Konten Beranda (Legacy Global)", tersembunyi), tautan switcher "Pengaturan Situs" ke `/admin/collections/sites` (`SiteSwitcher.tsx:163-171`). Dampak: operator baru mudah salah kamar antara domain/pixel/deploy (ada di Sites) dan isi beranda (ada di SiteHomeSettings); global legacy yang tersembunyi memperburuk bila muncul di dokumentasi lama. Deskripsi di `SiteHomeSettings.ts:29` sudah menjelaskan pembagian ini dengan baik — masalahnya discoverability, bukan ketiadaan penjelasan. Akar: migrasi global → per-situs menyisakan dua nama mirip tanpa penanda visual "pakai yang ini" di tingkat menu. Rekomendasi: samakan penamaan tampil (mis. menu koleksi tetap, tetapi judul halaman Sites beri subjudul "Domain, pixel & deploy" dan SiteHomeSettings "Isi beranda situs aktif" secara konsisten di judul dan deskripsi), dan pastikan tidak ada tautan dokumentasi yang mengarah ke global legacy. Verifikasi ulang: uji 5 detik ke operator baru — tunjukkan tugas "ganti nomor WA beranda" dan "ganti GTM", catat jalur yang dipilih.

**F-STATE-01 | Empty/error state masih ambigu di dua titik: daftar Artikel kustom dan kegagalan muat switcher | B-01+B-03 / Form/validasi/error | P2 | Statis-terbukti**
Bukti: daftar Artikel menampilkan satu teks yang sama untuk "tidak ada artikel" dan "hasil saring kosong" (`ArticleListView.tsx:515-516`: "Tidak ada artikel yang cocok."), tanpa tombol reset saring; SiteSwitcher menelan error fetch (`SiteSwitcher.tsx:57` `.catch(() => {})`) sehingga kegagalan API tampil sebagai daftar situs kosong tanpa pesan. Dampak: pengguna tidak tahu apakah harus membuat data baru, mereset filter, atau melapor error. Akar: komponen daftar/switcher tidak membedakan tiga state (kosong mutlak, kosong karena filter, gagal muat). Rekomendasi: daftar Artikel bedakan teks + aksi (reset pencarian/filter bila filter aktif; buat artikel bila mutlak kosong), dan switcher tampilkan pesan gagal-muat dengan tombol coba lagi. Verifikasi ulang: kosongkan hasil dengan kata kunci tak cocok → harus ada aksi reset; matikan API situs → switcher harus menampilkan error, bukan daftar kosong diam-diam.

### B-02 Dashboard

**Yang sudah baik (bukti):** akar `<main>` dengan warna tema (`CustomDashboard.tsx:518-525`), H1 memakai token dan hierarki menuju H2/H3 (`:542-552`, `:1197,1249`), badge role untuk 7 role termasuk automation (`:39-48`), status deploy jujur bila API Cloudflare tidak terkonfigurasi — "status deploy belum terverifikasi" (`:1018`) dan cabang tanpa API di `:660`, progress SEO hanya dari dokumen ber-metrik valid (`:347-379`), serta kartu jadwal sudah memakai `getPendingScheduledEvents` per situs dengan lookup judul terfilter situs (`:185-244`).

**F-DASH-01 | Tautan "Lihat semua isu SEO" mengirim filter yang tidak dibaca halaman tujuan | B-02 / Dashboard | P1 | Statis-terbukti**
Bukti: link di `CustomDashboard.tsx:1304` menuju `/admin/collections/articles?where[seoScore][less_than]=80`; daftar Artikel kustom hanya membaca parameter `status` (`ArticleListView.tsx:172-179`) dan memanggil `/api/articles-admin-list` yang hanya menerima `status`, `q`, `page`, `limit` (`endpoints/schedule.ts:193-204`, pencarian judul di `:208`). Filter `where[seoScore]` tidak pernah diteruskan ke mana pun. Dampak: pengguna mengklik janji "semua isu SEO" dan mendarat di daftar artikel tanpa saringan (atau saringan status terakhir), sehingga triage SEO dari dashboard tidak berfungsi. Akar: kontrak URL dashboard ↔ daftar tidak pernah disepakati; dashboard berbicara bahasa query Payload bawaan, daftar kustom berbicara bahasa parameternya sendiri (`status`/`q`). Rekomendasi berbasis kontrak: pilih satu sisi sebagai sumber kebenaran — idealnya endpoint `articles-admin-list` menerima juga predikat skor (mis. `seoMax`) dan daftar membacanya dari URL seperti `status`, lengkap dengan chip filter yang bisa dibersihkan; atau dashboard menaut ke daftar bawaan Payload yang memang memahami `where`. Cara verifikasi: klik tautan dari dashboard untuk dokumen berskor campuran, daftar tujuan harus hanya berisi skor < 80 dan menampilkan chip filternya.

**F-DASH-02 | Kartu draf menghitung semua koleksi, tautan hanya membuka draf artikel | B-02 / Dashboard | P1 | Statis-terbukti**
Bukti: hitungan kartu memakai `draftItems` lintas koleksi (`CustomDashboard.tsx:313-318`; teks kartu `:950-951` "N dokumen draf"), sedangkan tautan menuju `/admin/collections/articles?status=draft` (`:957`) dengan teks yang sudah diperjelas menjadi draf artikel (`:968`). Perbaikan label di link mengurangi kebingungan dibanding audit November, tetapi draf halaman (dan arsip legacy bila terdaftar) tetap tidak dapat dicapai dari kartu ini — pengguna harus menebak koleksi lain. Akar: kartu agregat lintas koleksi tidak memiliki halaman tujuan terpadu; penulis memilih tautan termudah (artikel) untuk angka yang lebih besar dari cakupannya. Rekomendasi: sediakan satu tujuan "semua draf" (daftar gabungan artikel+halaman dengan filter jenis, atau minimal dua tautan terpisah per jenis dengan hitungannya masing-masing), dan samakan angka kartu dengan isi tujuan. Verifikasi ulang: angka kartu = jumlah baris pada filter tujuan, untuk tiap jenis.

**F-DASH-03 | Angka dashboard dihitung dari sampel maks. 50 dokumen per koleksi | B-02 / Dashboard | P2 | Statis-terbukti**
Bukti: query dashboard membatasi `limit: 50` untuk artikel, halaman, dan landing legacy (`CustomDashboard.tsx:106,114,123`), lalu hitungan draf/terbit/rata-rata SEO dihitung dari hasil sampel itu (`:313-325`). Dampak: saat koleksi melewati 50 dokumen terbaru, angka kartu (terutama kategori MVP) bisa lebih kecil dari keadaan sebenarnya tanpa penanda "sampel". Akar: agregasi UI dilakukan di lapisan tampilan dari halaman pertama hasil, bukan agregat hitung di server. Rekomendasi: gunakan `count`/agregat terpisah per status untuk angka kartu, dan batasi daftar "perlu perhatian" sebagai sampel yang dilabeli. Verifikasi ulang: buat >50 draf tiruan di staging, bandingkan angka kartu dengan total filter daftar.

**F-DASH-04 | Gate aksi dashboard menyimpang dari hak akses aktual role | B-02 / UX berbasis peran | P2 | Statis-terbukti**
Bukti: `CustomDashboard.tsx:51-53` — `canCreateArticles` tanpa automation, `canManageMidwives` tanpa seo; berbanding `roles.ts:49-52` (automation boleh kelola artikel dalam batas draf) dan `roles.ts:64-67` (seo boleh kelola bidan). Dampak: pengguna berhak justru tidak melihat jalan pintasnya di dashboard (automation adalah akun mesin sehingga dampaknya kecil; seo kehilangan jalan pintas bidan), dan sebaliknya pola copy-paste gate semacam ini rawan meleset lagi. Akar: dashboard menduplikasi matriks role secara manual alih-alih memakai fungsi akses yang sama dengan koleksi. Rekomendasi: impor konstanta/fungsi role dari `access/roles.ts` untuk gate dashboard, satu sumber kebenaran. Verifikasi ulang: login seo di staging → kartu/tindakan bidan tampil; akun automation → perilaku dashboard sesuai kontrak drafnya.

### B-03 Artikel: daftar, edit, SEO, jadwal, versi/trash

**Yang sudah baik (bukti):** daftar kustom memiliki pencarian, filter status termasuk terjadwal, pagination server-side, pilihan massal, quick edit dengan label `htmlFor` dan `aria-label` pada checkbox/pencarian/filter (`ArticleListView.tsx:464-493,522,558,624-705`), aksi baris muncul saat fokus (`:432-434`), optimistic lock `_expectedUpdatedAt` diteruskan saat simpan (`:241,339,390`), duplikasi menghindari tabrakan slug secara eksplisit (`:282-296`), dan panel SEO live menampilkan skor `—` saat belum dinilai (`SeoPanelField.tsx:328-336`). Di form edit, kategori kini struktur pilihan + tambah baru (`CategoryField`), ringkasan cepat field teks biasa dengan AI dimatikan secara eksplisit (`QuickSummaryField.tsx:14` `AI_SUMMARY_ENABLED = false`), dan sidebar Artikel menumpuk checklist + panel kenapa-tayang + rollback di satu titik (`Articles.ts:468-472`) — padat, tetapi mudah ditemukan.

**F-ART-01 | Tombol "Trash" daftar Artikel menghapus PERMANEN, teks konfirmasi menjanjikan bisa dipulihkan | B-03 / Pencegahan & pemulihan error | P0 | Statis-terbukti (rantai kode Payload lengkap)**
Bukti berantai:
1. Teks konfirmasi: `ArticleListView.tsx:260` — "Pindahkan … ke Sampah? Artikel dapat dipulihkan dari Sampah selama belum dihapus permanen."; notifikasi sukses `:269` "dipindahkan ke Sampah"; bulk di `:314,322` sama. Label aksi baris `:574-575` "Trash".
2. Implementasi: `trashDoc` memakai `DELETE /api/articles/{id}` (`:263`), bulk juga `DELETE` per id (`:318`).
3. Semantik Payload: UI bawaan membedakan trash dan hapus permanen — trash memakai `PATCH {deletedAt}` sedangkan permanen memakai `records.delete` (`node_modules/@payloadcms/ui/dist/elements/DeleteDocument/index.js:86-93`); handler `DELETE` REST memanggil `deleteByIDOperation` (`node_modules/payload/dist/collections/endpoints/deleteByID.js:8-17`) yang memanggil `db.deleteOne` (`deleteByID.js:127`) dan adapter Postgres/Drizzle mengeksekusinya sebagai `deleteWhere` fisik (`node_modules/@payloadcms/drizzle/dist/deleteOne.js:58`).
4. Konsekuensi jadwalnya ironis: jalur DELETE ini justru membersihkan job terjadwal lewat inti Payload (`deleteByID.js:112` `deleteScheduledPublishJobs`) plus hook `afterDelete` kustom — jadwal dibersihkan, tetapi dokumennya hilang permanen.
Dampak: admin yang percaya pada teks "dapat dipulihkan" kehilangan artikel secara permanen dari satu klik di daftar — risiko hilang data dengan info UI yang salah, definisi P0 menurut rubrik. Akar masalah: komponen kustom menulis ulang aksi sampah dari nol dengan metode REST yang salah untuk niat trash. Rekomendasi berbasis kontrak: jadikan trash = `PATCH {deletedAt: now}` persis seperti UI bawaan, dan pindahkan `DELETE` permanen ke aksi terpisah yang hanya muncul di tampilan Sampah dengan konfirmasi permanen; teks konfirmasi harus menyebut metode yang benar-benar terjadi. Perbaikan ini sekaligus menyambung ke F-SCHED-01 — setelah PATCH dipakai, pembatalan jadwal harus ditangani eksplisit (lihat rekomendasi F-SCHED-01). Verifikasi ulang (staging, bukan produksi): trash artikel dari daftar → artikel hilang dari daftar utama, muncul di Sampah, dapat dipulihkan; tidak ada baris DB yang terhapus fisik.

**F-ART-06 | Alt gambar sampul wajib meski gambar sampul kosong | B-03 / Form/validasi/error | P1 | Statis-terbukti**
Bukti: `heroImage` opsional (upload tanpa `required`) di `Articles.ts:350-359`, tetapi `heroImageAlt` `required: true` di `:361-370`; panel checklist publish juga mengharuskan alt untuk artikel (`PublishChecklistPanel.tsx:70-74`). Dampak: penulis diminta mengisi teks alternatif untuk gambar yang tidak ada — kebingungan klasik yang sudah dicatat November (M-16) dan masih terbuka; pengguna cenderung mengisi teks asal agar form lolos, merusak tujuan aksesibilitas alt itu sendiri. Akar: aturan wajib ditempel statis pada field, bukan kondisional terhadap kehadiran gambar. Rekomendasi: jadikan `heroImageAlt` wajib kondisional (`admin.condition`/validasi yang hanya aktif bila `heroImage` atau fallback URL terisi), dan selaraskan checklist dengan aturan yang sama dari satu helper. Verifikasi ulang: buat artikel tanpa heroImage → simpan draf harus lolos tanpa alt; isi heroImage → simpan tanpa alt harus ditolak dengan pesan yang menunjuk field alt.

**F-SEO-01 | Tiga sumber skor SEO masih hidup berdampingan tanpa label "live vs tersimpan"; default 0 belum dicabut | B-03 / Status visibility & feedback | P2 | Statis-terbukti (mitigasi Parsial sudah ada)**
Bukti: field skor masih `defaultValue: 0` (`fields/seoAuditFields.ts:7`) dan default audit/metrik 0 (`:42,101-109`); lapisan tampil sudah menambal dengan benar — `resolveSeoScore` mengembalikan null untuk skor 0 tanpa metrik/timestamp (`lib/seo-engine/display.ts:60-77`) dan `SeoScoreCell` menampilkan `—` + `aria-label` (`SeoScoreCell.tsx:19-38`). Namun panel SEO menghitung skor live dari state form (`SeoPanelField.tsx:27`) tanpa label "saat ini (belum disimpan)" versus skor tersimpan di daftar/dashboard (header di `:328-336` hanya angka + "N dari M pemeriksaan lolos"). Dashboard sendiri mencampur keduanya: memakai skor tersimpan bila ada, menghitung ulang bila tidak (`CustomDashboard.tsx:272-311`). Dampak: saat mengedit, angka panel bisa berbeda dari daftar/dashboard dan pengguna tidak diberi tahu mana yang belum tersimpan. Akar: belum ada kontrak tampilan tunggal "satu skor + label asal-usulnya". Rekomendasi: cabut default 0 di sumber (null sampai audit pertama), dan di panel tampilkan dua label eksplisit — skor tersimpan terakhir dan skor form saat ini — dengan penanda "belum disimpan" bila berbeda. Verifikasi ulang: dokumen belum pernah diaudit menampilkan `—` di semua layar; dokumen diedit tanpa simpan menampilkan perbedaan berlabel, bukan angka tunggal yang berubah diam-diam.

**F-ART-04 | Pencarian daftar Artikel hanya mencocokkan judul | B-03 / Discoverability | P2 | Statis-terbukti**
Bukti: endpoint daftar menyaring `{ title: { contains: q } }` (`endpoints/schedule.ts:208`); placeholder UI jujur soal ini (`ArticleListView.tsx:469` "Cari judul artikel…"). Dampak: artikel tidak ditemukan lewat slug, kategori, tag, atau nama penulis — padahal quick edit dan kolom daftar menampilkan atribut-atribut itu. Akar: predikat pencarian ditulis sempit, bukan karena keterbatasan data. Rekomendasi: perluas predikat ke slug/kategori/tag/author dengan `or` di endpoint yang sama, dan perbarui placeholder menjadi cakupannya yang nyata. Verifikasi ulang: cari dengan potongan slug dan nama penulis harus menemukan artikelnya.

**F-ART-07 | Sidebar edit Artikel panjang dan tiga panel bertumpuk di satu titik | B-03 / Discoverability | P2 | Statis-terbukti (struktur field)**
Bukti: field sidebar beruntun di `Articles.ts:444-566` (site, slug, kategori + tiga panel sesudahnya di `:468-472`, pubDate, updatedDate, sticky, empat field loyalty, seoScore, group audit tersembunyi), ditambah tab Konten/SEO/Penulis di badan utama (`:267-442`). Dampak: panel yang paling sering dibutuhkan saat publish (checklist, kenapa-tayang, rollback) berada jauh di bawah lipatan setelah field kategori, dan field loyalty yang kondisional menambah panjang visual. Ini temuan struktur statis; panjang piksel aktual butuh runtime. Akar: sidebar dipakai sekaligus untuk identitas dokumen, panel keputusan, dan fitur khusus. Rekomendasi: pisahkan panel keputusan publish ke puncak sidebar (sticky), dan gulung field loyalty di collapsible "Khusus loyalty" yang tertutup default. Verifikasi ulang: dari tab mana pun, checklist publish terlihat tanpa scroll; field loyalty tidak mendorong panel publish.

### B-04 Pages & Builder

**Yang sudah baik (bukti):** dual-authoring lama sudah dirapikan — builder selalu aktif (`Pages.ts:313-323`), rich text lama menjadi arsip read-only khusus superadmin (`:299-311`), form blok klasik hanya untuk role teknis (`:326-336`); builder adalah dialog semantik dengan focus trap di semua sub-dialog (`BuilderField.tsx:86-93,336-338,663-665,749-751,809-811,880-883`), tombol ikon ber-`aria-label` (`SortableSection.tsx:71,102,114,124,138`), katalog seksi bisa dicari (`AddSectionMenu.tsx:272`), error boundary per area pemulihan berbahasa Indonesia, onboarding satu kali + panduan (`BuilderField.tsx:33,99-115,659-676,799-826`), dan peringatan layar sempit + tab editor/pratinjau mobile (`:356-358,495-509`). Crash media null (P0-02 lama) sudah difix di akar: helper null-safe terpusat (`builder/media-utils.ts:12-28`) dipakai SectionSettings (`SectionSettings.tsx:45,682-684`) dan diuji `test:uiux` (26/26 lulus sesi ini).

**F-PAGE-01 | Status jadwal Halaman tidak terlihat di daftar Pages maupun header Builder | B-04 / Status visibility & feedback | P1 | Statis-terbukti**
Bukti: daftar Pages adalah daftar bawaan Payload tanpa komponen jadwal (hanya `SiteContextBanner` di `Pages.ts:43-45`; SOP sendiri mengakui ketiadaan ini, `docs/sop-operasional.md:44`); header builder hanya membaca `_status` form (`BuilderField.tsx:121`) dan menampilkan Terbit/Draf (`:374-382`) tanpa memanggil `getPendingScheduledEvents`/`deriveScheduleDisplay` sama sekali di file itu. Padahal panel sidebar WhyLive sudah menampilkan jadwal dengan benar untuk dokumen yang sama (`WhyLivePanel.tsx:26-39,115`). Dampak: halaman yang terjadwal terbit/turun tampil sebagai "Draf" di dua layar yang paling sering dilihat editor halaman — risiko keputusan salah (mis. menerbitkan manual padahal sudah terjadwal, atau sebaliknya). Akar: status jadwal hanya dijahit ke komponen daftar Artikel kustom dan panel sidebar, bukan ke kontrak tampilan bersama Halaman. Rekomendasi: komponen sel status bersama (badge dari `deriveScheduleDisplay` + event pending) dipakai di daftar Pages (cell kustom pada kolom status) dan di header Builder (baca event yang sama), sehingga satu dokumen punya satu label di semua layar. Verifikasi ulang: jadwalkan halaman dari drawer Payload → badge list, header builder, dan panel sidebar menampilkan label+jam yang sama.

**F-BUILD-01 | Tipografi panel Builder didominasi 10–11px | B-04 / Aksesibilitas | P1 | Statis-terbukti (sebaran kelas); ukuran terukur butuh runtime**
Bukti: pola berulang `text-[10px]`/`text-[11px]` di `SectionSettings.tsx` (mis. `:607,620,698-699,803,811,823,855,871,906,913,948,969,1007,1045,1098,1134,1151`) dan di header builder (`BuilderField.tsx:356,375,384,458,506`). Dampak: teks penjelasan, label field, dan meta seksi berada di bawah ambang nyaman 12px untuk operator di laptop 14" — persis keluhan lama P1-06/M-42 yang masih terbuka; zoom browser menjadi satu-satunya jalan keluar. Akar: panel builder tidak mengikuti skala tipografi admin (label field 14px di `custom.scss:80`, deskripsi 13px di `:95`). Rekomendasi: naikkan lantai tipografi panel ke 12px metadata / 13–14px body secara sistematis per peran komponen (label, deskripsi, meta), bukan satu per satu; target sentuh ikon kecil di panel yang sama ikut dinaikkan ke minimum 28–32px. Verifikasi ulang: audit computed style panel pengaturan di browser (runtime), tidak ada teks terbaca < 12px.

### B-05 Media & picker

**Yang sudah baik (bukti):** alt wajib terstruktur dengan validasi minimal 3 karakter dan pesan yang menjelaskan alasan aksesibilitas (`Media.ts:90-102`); folder/tag/caption ada sebagai field sidebar (`:105-149`); upload dari picker wajib mengisi alt manual dan mengirimnya lewat `_payload` (`MediaPickerModal.tsx:92-108,204-222`) — perbaikan akar dari temuan lama "alt dari nama file"; dialog picker sudah semantik + focus trap + Escape (`:42-51,144-164`).

**F-MEDIA-01 | Pencarian media di picker hanya lewat alt, hanya saat Enter, tanpa filter folder/tag | B-05 / Discoverability | P1 | Statis-terbukti**
Bukti: query picker hanya `where[alt][contains]` dengan `limit=30` (`MediaPickerModal.tsx:57-59`), pencarian dieksekusi hanya pada Enter (`:175`) padahal inputnya `onChange` memperbarui state (`:174`), placeholder menjanjikan "berdasarkan nama" (`:176-177`) — padahal yang dicari adalah alt, bukan nama file — dan tidak ada kontrol folder/tag sama sekali, meskipun fieldnya ada (`Media.ts:105-131`). Dampak: pustaka yang tumbuh menjadi tidak dapat dijelajahi dari builder; pengguna harus menghapal redaksi alt atau membuka Pustaka Media terpisah lalu kembali. Akar: picker ditulis sebagai pemilih cepat, bukan sebagai jendela ke pustaka yang sama. Rekomendasi: samakan predikat dan filter picker dengan pustaka (cari di alt + filename + tags, filter folder, debounce), dan tampilkan konteks folder pada kartu media; placeholder harus menyebut cakupan nyata. Verifikasi ulang: cari nama file dan tag dari dalam builder harus menemukan media yang sama seperti di Pustaka Media.

### B-06 Layanan & Klinik

**Yang sudah baik (bukti):** harga tampil terformat melalui `PriceCell` (`Services.ts:149` registrasi cell; `PriceCell.tsx:21-26` `Intl.NumberFormat('id-ID', currency IDR)`), proteksi perubahan harga >30% dengan konfirmasi eksplisit dan reset otomatis agar tidak lengket (`Services.ts:72-87,204-211`), validasi harga asli terhadap harga promo (`utilities/validators.ts:47-55`), serta label field yang kaya konteks di kelima koleksi. Izin publikasi testimoni adalah field wajib berlabel etis (`Testimonials.ts:146-149`) — substansi baik, masalahnya hanya panjang label di kolom (F-SVC-01).

**F-SVC-01 | Label kolom bawaan sangat panjang untuk Testimoni dan Layanan | B-06 / Daftar/tabel | P2 | Statis-terbukti**
Bukti: `permissionGranted` memakai label kalimat penuh "Sudah Memperoleh Izin Publikasi Resmi dari Pasien (Etika Medis)" (`Testimonials.ts:149`) dan masuk `defaultColumns` (`:22`); `externalRef` berlabel teknis "ID Referensi Eksternal (Bot / Booking ID)" (`:183`); `recommended` di Services berlabel "Tandai sebagai Paket Unggulan / Rekomendasi Utama" (`Services.ts:280`). Dampak: header kolom memaksa lebar tabel dan wrapping baris pada daftar bawaan (scroll horizontal sudah diselamatkan `.table-wrap`, tetapi keterbacaan tetap buruk). Akar: maksud label panjang (penjelasan etis dan konteks) diletakkan di judul kolom, bukan di deskripsi/tooltip. Rekomendasi: judul kolom pendek ("Izin Publikasi", "ID Booking", "Paket Unggulan") dan pindahkan kalimat etis ke deskripsi field seperti pola field lain. Verifikasi ulang: daftar Testimoni/Layanan pada lebar 1280px menampilkan semua kolom tanpa wrap ekstrem dan tooltip/deskripsi tetap menjelaskan izin.

### B-07 Konten Beranda, template, legacy

**Yang sudah baik (bukti):** pembagian tanggung jawab ditulis jelas di deskripsi koleksi (`SiteHomeSettings.ts:28-29`); Sites menjadi sumber kebenaran domain/pixel/WhatsApp/SEO/deploy dengan field-level access untuk hookUrl rahasia (`Sites.ts:14-15,319-324`); legacy landing-pages hanya terdaftar saat flag rollback/migrasi (`payload.config.ts:330-332`) dan dashboard menandainya "ARSIP" bukan tautan mati (`CustomDashboard.tsx:165,1767`); TemplatePicker terhubung ke field template halaman (`Pages.ts:502-513`).

Temuan area ini adalah F-HOME-01 (di B-01) dan F-ROLE-01 (di B-08, untuk visibilitas Sites). Tidak ada temuan P0/P1 tambahan di B-07: risiko utamanya sudah tercakup di IA/role. Satu catatan tanpa skor: pengalaman per-situs bergantung pada cookie situs aktif dan `SiteContextBanner` yang menghitung dokumen tersembunyi per situs (`SiteContextBanner.tsx:42-65`) — perilakunya masuk akal dari kode, tetapi pemahaman pengguna atas banner ini butuh uji runtime (Bab 10).

### B-08 Operasional & akses

**Yang sudah baik (bukti):** endpoint operasional fail-closed per role (`operations.ts:31-35,77-81`), pesan error endpoint berbahasa Indonesia dan dapat ditindaklanjuti, Deployments mencatat situs/status/alasan/durasi (`Deployments.ts:44-135`), HelpCenter memiliki struktur panduan yang kaya. Koleksi Users melindungi perubahan role ke superadmin (`Users.ts:37-42,61-62`).

**F-ROLE-01 | Aksi sensitif tampil di UI untuk role yang tidak berhak; penolakan baru muncul setelah diklik | B-08 / UX berbasis peran | P1 | Statis-terbukti**
Bukti tiga titik dengan akar yang sama:
1. `SiteSwitcher.tsx:136` opsi "+ Tambah website" untuk semua role, padahal buat Sites hanya superadmin/operator (`Sites.ts:18-21,40`). Role lain diarahkan ke halaman create yang akan ditolak aksesnya.
2. `DeployRetryButton` dirender tanpa syarat di `beforeList` Deployments (`Deployments.ts:20-24`; komponen sendiri tanpa cek role, `DeployRetryButton.tsx:8-32`), padahal endpoint menolak selain superadmin/operator (`operations.ts:31-35`).
3. `OneClickRollbackButton` tampil di sidebar semua editor Artikel/Halaman (`OneClickRollbackButton.tsx:14-16` hanya memeriksa jenis koleksi), padahal endpoint menolak selain superadmin/operator (`operations.ts:77-81`) — author/seo/marketing akan mengklik dan menerima error.
Gejala keempat: menu Redirects terlihat untuk seo (tidak di-hidden) tetapi buat/ubahnya tertutup `canManageSiteSettings` (lihat matriks Bab 2). Dampak: jalan buntu per peran — pengguna menemukan fitur, menggunakannya, lalu ditolak; kepercayaan pada UI turun dan beban tanya-jawab ke superadmin naik. Akar: gating dilakukan hanya di server (benar untuk keamanan), tetapi UI tidak memakai informasi role yang sama untuk menyembunyikan/menonaktifkan aksi. Rekomendasi berbasis komponen: satu helper tampil-aksi per role (dari `access/roles.ts`) dipakai switcher, beforeList Deployments, dan tombol rollback — sembunyikan total atau tampilkan nonaktif dengan alasan, jangan tampilkan aktif lalu gagal. Verifikasi ulang: login sebagai author/seo/marketing di staging → ketiga aksi tidak muncul sebagai tombol aktif; Sites menu tidak menawarkan buat untuk role tanpa hak.

**F-OPS-01 | Rollback satu-klik tanpa konfirmasi dan tanpa ringkasan versi di baliknya | B-08 / Pencegahan & pemulihan error | P1 | Statis-terbukti**
Bukti: klik tombol langsung memanggil endpoint (`OneClickRollbackButton.tsx:18-33,59` "Rollback ke Versi Sebelumnya (1 Klik)"), reload otomatis 1,2 detik setelah sukses (`:33`); server memilih sendiri versi published sebelumnya dengan melewati versi terbaru (`operations.ts:108-112`) lalu restore + deploy (`:122-138`) tanpa mengembalikan ringkasan apa yang dipulihkan. Dampak: satu klik salah (atau salah paham atas arti "sebelumnya") langsung menayangkan versi lama ke publik dan memicu deploy — kebalikan dari F-ART-01: di sini tidak ada teks menyesatkan, tetapi tidak ada pagar sama sekali. Akar: aksi destruktif-tayang diperlakukan sebagai aksi biasa satu-klik. Rekomendasi: konfirmasi modal yang menyebut judul dokumen, waktu versi yang akan dipulihkan, dan konsekuensi deploy langsung; server mengembalikan ringkasan versi terpilih pada respons dan UI menampilkannya sebelum reload. Verifikasi ulang: klik rollback → muncul ringkasan versi + waktu; batal tidak memanggil endpoint (teramati pada log staging).

### Temuan lintas-area yang dipasang di area pemiliknya

**F-CONFIRM-01 | Konfirmasi destruktif memakai `window.confirm` native di daftar Artikel dan pohon Builder | B-03+B-04 / Konsistensi pola | P1 | Statis-terbukti**
Bukti: empat titik di `ArticleListView.tsx:260,314,354,382` (trash, trash massal, batal jadwal, terbitkan sekarang) dan satu di `builder/SectionTree.tsx:138` (`confirm(\`Hapus ${label}?\`)` — labelnya sudah ramah, bukan blockType, itu perbaikan dari temuan lama). Dampak: dialog native tidak terkontrol tema/fokus, tidak bisa di-style konsisten dengan modal Payload lain (ConfirmationModal bawaan, dialog builder dengan focus trap), dan di beberapa lingkungan tampil sebagai teks polos tanpa konteks risiko. Akar: komponen kustom tidak memakai primitif konfirmasi yang sudah dipakai Payload/builder di tempat lain. Rekomendasi: satu komponen konfirmasi bersama (judul, isi risiko, label tombol berkonsekuensi seperti "Pindahkan ke Sampah") dipakai daftar Artikel dan SectionTree; hapus pemakaian confirm native dari komponen admin. Verifikasi ulang: keempat aksi daftar dan hapus seksi menampilkan modal yang sama gayanya, fokus awal di tombol batal, Escape membatalkan.

**F-DESIGN-01 | Literal warna terang hardcoded mendominasi komponen kustom; token tema dashboard tersedia tetapi tak terpakai | Lintas (B-01, B-02, B-03) / Konsistensi pola & design system | P1 | Statis-terbukti (kontras runtime belum)**
Bukti inventaris sesi ini (baris berisi literal hex): `CustomDashboard.tsx` 196 baris, `SeoPanelField.tsx` 52, `ArticleListView.tsx` 24, `SiteContextBanner.tsx` 15, `PublishChecklistPanel.tsx` 15, `WhyLivePanel.tsx` 5. Contoh akar yang sama: kartu dashboard `#ffffff` + teks `#0f172a`/`#475569` (mis. `CustomDashboard.tsx:910,915,1089,1107` dan pola serupa di seluruh file), blok gaya daftar Artikel seluruhnya terang (`ArticleListView.tsx:413-457`), panel publish `#f0fdf4/#fffbeb` + teks `#0f172a` (`PublishChecklistPanel.tsx:89-95,138,146`), panel kenapa-tayang `#f8fafc/#0f172a` (`WhyLivePanel.tsx:106-109`), banner situs `#eff6ff/#1e3a8a` (`SiteContextBanner.tsx:95-97,114-115,124`). Di sisi lain `kala-dashboard.scss:1-13` sudah mendefinisikan token `--kala-surface/-text/-border` dan override gelap (`:15-17`), tetapi `<main>` dashboard tidak memakai kelas itu (`CustomDashboard.tsx:518-525`) — tokennya menganggur. Bidang yang sudah benar: navigasi shell memakai token penuh (`custom.scss:13,44,75,82,96`) dan SiteSwitcher memakai token (`SiteSwitcher.tsx:95,107,121-123`). Dampak: pada mode gelap, kartu-kartu terang menyilaukan dan tidak selaras dengan permukaan Payload (kontras pasangan literal terang-terang umumnya masih terbaca, karena itu ini P1 bukan P0; kontras terukur adalah urusan runtime Bab 10). Akar: komponen kustom ditulis dengan gaya inline per-komponen, bukan token bersama. Rekomendasi: migrasikan pasangan permukaan/teks/border komponen kustom ke token `--theme-elevation-*`/`--theme-text` (atau aktifkan kelas `.kala-dashboard` dan pakai variabel `--kala-*` di dalamnya), dikelompokkan per komponen — bukan mengganti satu hex per temuan. Verifikasi ulang: mode gelap di browser, tidak ada permukaan putih menyilaukan di dashboard/panel dan lolos uji kontras axe.

**F-A11Y-01 | Modal Checklist Publish tanpa focus trap, Escape, atau pengembalian fokus | B-03 / Aksesibilitas | P1 | Statis-terbukti**
Bukti: `PublishChecklistPanel.tsx:3` hanya mengimpor `useMemo/useState`; modal di `:120-191` memiliki `role="dialog"` + `aria-modal` (`:122-124`) tetapi tidak ada `useFocusTrap`, tidak ada listener Escape, tidak ada penutup klik backdrop, dan fokus tidak dikembalikan ke tombol "Detail" (`:96-110`) saat ditutup. Kontras yang baik: semua dialog builder memakai `useFocusTrap` (`BuilderField.tsx:86-93`) dan MediaPicker juga (`MediaPickerModal.tsx:42-51`). Dampak: pengguna keyboard/screen-reader dapat Tab keluar ke form di belakang modal dan tidak dapat menutup dengan Escape. Akar: modal kustom ditulis tanpa primitif dialog yang sudah ada di codebase. Rekomendasi: pakai `useFocusTrap` builder yang sama (atau primitif modal Payload) dengan pengembalian fokus ke pemicu. Verifikasi ulang: buka modal lewat keyboard, Tab berputar di dalam modal, Escape menutup dan fokus kembali ke "Detail".

**F-EMOJI-01 | Emoji dekoratif dashboard tanpa `aria-hidden` | B-02 / Aksesibilitas | P2 | Statis-terbukti**
Bukti: glyph emoji dipakai sebagai ikon fungsional di banyak kartu tanpa atribut penyembunyi, mis. `CustomDashboard.tsx:567` (🌐 badge situs), `:598` (👤 badge role), `:945` (📝 kartu draf), `:1001` (ikon status deploy), `:1058` (📖 SOP). Dampak: screen reader dapat membacakan nama emoji sebelum teks labelnya. Akar: emoji dipakai sebagai ikon tanpa pemisahan dekoratif vs informatif. Rekomendasi: tandai emoji murni dekoratif dengan `aria-hidden="true"` (teks di sebelahnya sudah menjelaskan), dan pertahankan yang informatif dengan label teks. Verifikasi ulang: screen reader/navigasi virtual tidak membacakan nama emoji pada kartu-kartu tersebut.

**F-LANG-01 | Glosarium status dan label aksi campur Inggris-Indonesia | Lintas / Konsistensi bahasa | P2 | Statis-terbukti**
Bukti: `lib/scheduleDisplay.ts:42-43` mengembalikan label Inggris `Published`/`Draft` yang dipakai daftar Artikel, panel WhyLive, dan aktivitas dashboard; daftar Artikel menampilkan header dan aksi Inggris — `Title/Author/Categories/Tags/Date` (`ArticleListView.tsx:524-528`), `Quick Edit/Trash/Duplicate` (`:571,575,599`), `Last Modified/Update/Cancel` (`:613,709,720`), hint "Separate tags with commas" (`:681`), "Make this post sticky" (`:703`), opsi filter `Draft/Published` (`:484-485`); dashboard memakai "Perlu Review / Draft" (`CustomDashboard.tsx:948`); Builder memakai bentuk resmi "Terbit/Draf" (`BuilderField.tsx:381`); opsi status Sites memakai `Draft` (`Sites.ts:80`). Glosarium resmi yang dipakai audit ini (dan seharusnya di seluruh UI): **Draf, Terbit, Terjadwal, Terjadwal Turun, Terjadwal (Lewat), Nonaktif** — dengan "Published" hanya boleh muncul bila mengutip istilah teknis API di konteks teknis. Dampak: istilah yang sama untuk status yang sama berganti bahasa antarlayar; pengguna harus menerjemahkan mental tiap pindah layar. Akar: label status lahir di helper bersama (`scheduleDisplay`) sekali, tetapi daftar Artikel kustom dan beberapa komponen menulis labelnya sendiri. Rekomendasi: satu konstanta glosarium status dipakai semua komponen (helper sudah sentral untuk jadwal — teruskan ke label dasarnya dan ke daftar kustom), bukan mengganti teks per kemunculan. Verifikasi ulang: telusur teks UI daftar Artikel/dashboard/builder tidak menemukan `Draft/Published/Trash/Update/Cancel` sebagai label pengguna.

**F-RESP-01 | Tabel daftar Artikel kustom tanpa wadah scroll horizontal; grid tengah dashboard tanpa breakpoint | B-03+B-02 / Responsivitas | P1 | Statis-terbukti (perilaku piksel butuh runtime)**
Bukti: `ArticleListView.tsx:518-530` merender `<table class="kala-table">` langsung tanpa wrapper, dengan lebar kolom tetap inline 170/220/200px (`:525-528`) dan gaya tabel tanpa `overflow-x` (`:429-431`); satu-satunya media query di file itu adalah tumpukan quick-edit dan visibilitas aksi sentuh (`:434,447`). Dashboard memakai grid dua kolom tetap `minmax(0,1.4fr) minmax(0,1fr)` untuk baris tengah dan bawah (`CustomDashboard.tsx:1170,1628`) tanpa media query di file tersebut. Dampak: pada lebar sempit, daftar Artikel (layar utama konten) berisiko terjepit/terpotong persis seperti temuan lama P1-01 — yang untuk daftar bawaan sudah diselamatkan `.table-wrap` global (`custom.scss:110-113`), tetapi daftar kustom tidak melewati wrapper itu. Akar: daftar kustom dibangun di luar sistem tabel Payload yang sudah punya solusi scroll. Rekomendasi: bungkus tabel kustom dalam wadah `overflow-x:auto` dengan kolom prioritas, dan beri breakpoint tumpuk untuk grid dashboard; uji 375/768/1024px. Verifikasi ulang: pada 375px seluruh kolom status/aksi daftar Artikel tetap terjangkau lewat scroll wadah, bukan scroll body.

### 4.8 Scheduled post pasca-live (kartu terpadu, rujuk Bab 7 D-02 s.d. D-07)

**F-SCHED-01 | Trash dari UI bawaan Payload (PATCH `deletedAt`) tidak membatalkan jadwal terbit/turun | SCHED-01 Alur inti | P1 | Statis-terbukti (dampak publish-ulang runtime = hipotesis)**
Status bukti: jalur kode terbukti; eksekusi job terhadap dokumen ter-trash belum diverifikasi runtime (tanpa mutasi produksi). Bukti: hook `afterChange` Articles hanya membatalkan jadwal saat become-published/become-draft via REST non-autosave, tanpa cek `deletedAt` (`apps/cms/src/collections/Articles.ts:210-222`); kembaran Pages (`apps/cms/src/collections/Pages.ts:209-221`). `afterDelete` kedua koleksi memang membatalkan (`Articles.ts:256-263`, `Pages.ts:250-257`) -- tetapi jalur trash bawaan Payload 3.91.0 adalah PATCH `deletedAt` (bukan delete permanen) sehingga tidak melewati `afterDelete`/pembatal job delete-path (analisis D-03, konsisten dengan API Payload 3.91.0 yang dipakai repo). UI daftar Artikel kustom justru memakai DELETE permanen (F-ART-01) sehingga jadwalnya ikut bersih, tapi data hilang. Dampak: artikel/halaman draft yang terjadwal lalu di-trash dari UI bawaan/edit-page berisiko menyisakan job pending; apakah job itu benar-benar menerbitkan dokumen ter-trash adalah hipotesis runtime. Akar masalah: tidak ada satu jalur cancel yang dipicu oleh transisi "masuk sampah" (`deletedAt` terisi). Rekomendasi berbasis akar: di `afterChange` kedua koleksi, batalkan jadwal juga saat `doc.deletedAt` terisi (satu kondisi terpusat), dan perbaiki F-ART-01 ke PATCH agar jalur trash kustom/bawaan identik. Cara verifikasi ulang: di staging, jadwalkan dokumen draft, trash via edit-page bawaan, pastikan job pending hilang dan dokumen tidak terbit pada waktunya (tanpa uji produksi).

**F-SCHED-02 | Kartu dashboard "Mendatang" menampilkan event overdue tanpa label "(Lewat)" dan memuat pending secara penuh di memori | SCHED-02 Dashboard | P2 | Statis-terbukti**
Status bukti: statis-terbukti (kode + hasil test:uiux/schedule terpisah). Bukti: dashboard memuat semua pending tanpa argumen (`apps/cms/src/components/admin/CustomDashboard.tsx:185` -> `getPendingScheduledEvents`), lookup `pagination:false` (`apps/cms/src/utilities/scheduledPublish.ts:29-36`), lalu filter/slice di memori (`CustomDashboard.tsx:198,210-229,240-244`); judul kartu "Jadwal Terbit/Turun Mendatang" (`CustomDashboard.tsx:1557`) tetapi label baris hanya "Terbit/Turun" + waktu (`:1592,1611`) tanpa penanda lewat, padahal `deriveScheduleDisplay` sudah menyediakan label lewat (`apps/cms/src/lib/scheduleDisplay.ts:31,37`). Dampak: operator bisa salah baca job overdue sebagai "mendatang" dan beban query tumbuh linear terhadap jumlah job pending/overdue. Akar masalah: pending diperlakukan sebagai "mendatang" di kartu; dashboard tidak memakai predikat situs/batas yang sudah didukung endpoint status (`apps/cms/src/endpoints/schedule.ts:68-99`). Rekomendasi berbasis akar: render badge "(Lewat)" dari derive untuk event overdue, dan ambil data per situs/batasi lookup sampai 5 judul ditemukan (bukan muat universe pending). Cara verifikasi ulang: seed job overdue di staging, kartu menampilkan label "(Lewat)"; bandingkan jumlah query/ukuran payload sebelum-sesudah.

**F-SCHED-03 | Validasi `id` pada `/api/schedule-cancel` lemah sehingga input sampah bisa 500 atau sukses palsu `deleted:0` | SCHED-03 Status | P2 | Statis-terbukti (analisis kode; tanpa request mutasi)**
Status bukti: statis-terbukti. Bukti: handler menolak hanya `undefined/null/''` (`apps/cms/src/endpoints/schedule.ts:121-126`); cabang situs aktif memakai `id` langsung di predikat `equals` (`:143`) sehingga array/objek berisiko error kueri -> 500 via catch (`:168-173`); cabang tanpa situs aktif meneruskan `id` ke `cancelPendingScheduledEvents` (`:163-167`) yang membungkus `[args.docId]` lalu `map(String)` (`apps/cms/src/utilities/scheduledPublish.ts:27,64-71`) sehingga array/objek/boolean menjadi string tidak cocok dan respons tetap `{ok:true, deleted:0}`. UI resmi mengirim id normal (`apps/cms/src/components/admin/ArticleListView.tsx:361`). Dampak: pemanggil API non-UI bisa mendapat sukses palsu atau 500; kontrak status menyesatkan. Akar masalah: validasi tipe input longgar. Rekomendasi berbasis akar: terima hanya string/number non-kosong yang valid sebagai id; tolak selain itu dengan 400 sebelum query. Cara verifikasi ulang: tes handler tiruan dengan id array/objek/boolean -> 400, bukan 200/500.

**F-SCHED-04 | Kegagalan pembatalan jadwal hanya `logger.error`; operasi utama tetap dilaporkan sukses | SCHED-04 Status | P2 | Statis-terbukti**
Status bukti: statis-terbukti. Bukti: blok cancel di `afterChange`/`afterDelete` menelan error ke `logger.error` (`apps/cms/src/collections/Articles.ts:220-222,256-263`; `apps/cms/src/collections/Pages.ts:219-221,255-257`) sementara operasi utama tetap sukses; UI daftar Artikel menjanjikan "Jadwal tertunda akan dibatalkan" (`apps/cms/src/components/admin/ArticleListView.tsx:382`). Dampak: jadwal yatim bisa tetap pending lalu publish/deploy ulang tanpa sepengetahuan pengguna yang sudah diberitahu sebaliknya. Akar masalah: kegagalan cancel diperlakukan non-fatal tanpa surface ke pengguna. Rekomendasi berbasis akar: kembalikan peringatan yang terlihat (respons/notice) bila cancel gagal dan sediakan jalur retry/batal manual dari panel status; jangan klaim "dibatalkan" bila job masih pending. Cara verifikasi ulang: simulasikan throw pada cancel di staging, pastikan UI menampilkan peringatan "jadwal masih tertunda" dan job tetap terlihat untuk dibatalkan manual.

**F-SCHED-05 | `test:uiux` tidak mencakup komponen/UI scheduled-post baru (daftar/dashboard/modal/header builder) | SCHED-05 Pencegahan/pemulihan | P2 | Statis-terbukti**
Status bukti: statis-terbukti (inventaris import test). Bukti: `apps/cms/src/scripts/test-uiux-fixes.ts:7-16` hanya mengimpor `media-utils`, `seo-engine/display`, `readFileSync`, `Articles`, `SiteSettings`; tidak ada uji untuk `ArticleListView` (URL/filter/aksi), kartu jadwal `CustomDashboard`, `PublishChecklistPanel` (trap/Escape), header `BuilderField` vs jadwal, atau helper situs. Sementara logika jadwal sudah punya test sendiri (`test:schedule` 44/44 lulus, Bab 11.1). Dampak: regresi UI seputar scheduled post/daftar/dashboard bisa lolos CI meski logika helper lulus. Akar masalah: cakupan test tidak diperluas saat komponen UI baru ditambahkan. Rekomendasi berbasis akar: tambah test level logic/render minimal untuk (a) derive overdue pada kartu dashboard, (b) kontrak URL/filter daftar Artikel, (c) trap/Escape modal checklist publish, (d) header builder membaca status jadwal. Cara verifikasi ulang: test baru gagal pada kondisi buggy yang dideskripsikan dan lulus setelah perbaikan; jalankan bersama `test:uiux` dan `test:schedule`.
---

## 5. Audit 14 Dimensi dan Skor

Skor dihitung persis dengan rubrik plan dari temuan terverifikasi statis saja. Satu temuan dihitung **sekali** pada dimensi utamanya untuk menghindari penalti ganda atas akar yang sama. Temuan yang belum terverifikasi runtime (Bab 10) **tidak** masuk hitungan.

| # | Dimensi | Temuan (ID: severity) | Skor |
|---|---|---|---:|
| 1 | IA & navigasi | F-IA-01: P2, F-HOME-01: P2 | 10 − 0,6 = **9,4** |
| 2 | Discoverability | F-MEDIA-01: P1, F-ART-04: P2, F-ART-07: P2 | 10 − 1,6 = **8,4** |
| 3 | Alur tugas inti | F-SCHED-01: P1 | **9,0** |
| 4 | Konsistensi pola/design system | F-DESIGN-01: P1, F-CONFIRM-01: P1 | **8,0** |
| 5 | Form/validasi/error | F-ART-06: P1, F-STATE-01: P2 | 10 − 1,3 = **8,7** |
| 6 | Status visibility & feedback | F-PAGE-01: P1, F-SEO-01: P2, F-SCHED-04: P2, F-SCHED-03: P2 | 10 − 1,9 = **8,1** |
| 7 | Daftar/tabel | F-SVC-01: P2 | **9,7** |
| 8 | Dashboard | F-DASH-01: P1, F-DASH-02: P1, F-DASH-03: P2, F-SCHED-02: P2 | 10 − 2,6 = **7,4** |
| 9 | Aksesibilitas | F-A11Y-01: P1, F-BUILD-01: P1, F-EMOJI-01: P2 | 10 − 2,3 = **7,7** |
| 10 | Responsivitas | F-RESP-01: P1 | **9,0** |
| 11 | Konsistensi bahasa | F-LANG-01: P2 | **9,7** |
| 12 | UX berbasis peran | F-ROLE-01: P1, F-DASH-04: P2 | 10 − 1,3 = **8,7** |
| 13 | Pencegahan & pemulihan error | F-ART-01: P0, F-SHELL-01: P1, F-OPS-01: P1, F-SCHED-05: P2 | 10 − 5,3 = **4,7** |
| 14 | Bantuan/SOP in-product | F-HELP-01: P2 | **9,7** |
| | **Keseluruhan (rata-rata 14 dimensi)** | | **8,4** |

Pembacaan yang jujur atas tabel ini: dimensi dengan skor 9+ bukan berarti "selesai terbukti di browser", melainkan "tidak ditemukan banyak masalah struktural di kode untuk dimensi itu pada mode statis". Dimensi bantuan/SOP hanya dijatuhi satu P2 dokumentasi; dimensi daftar/tabel hanya satu P2 label — keduanya rapuh terhadap bukti runtime (isi data nyata, render group, viewport nyata). Karena itu Bab 10 adalah bagian wajib dari verdict, bukan lampiran formalitas.

---

## 6. Delta Audit 5 November 2026

Sumber klaim lama: audit 5 Nov (`docs/audit-uiux-admin-cms-2026-11-05.md`), rencana (`docs/rencana-perbaikan-uiux-cms-2026-11.md`), dan progress eksekusi 5 Nov (`docs/progress-perbaikan-uiux-cms-2026-11.md`, status di dalamnya: P0-02/P0-04/P1 tabel terverifikasi live saat itu; P0-01 tetap terbuka). Status delta sesi ini memakai tiga kategori plan: **selesai** (bukti kode sekarang menutup klaim), **masih terbuka** (klaim masih berlaku, termasuk sebagian), **belum terverifikasi** (butuh runtime). "Sebagian" dicatat sebagai masih terbuka dengan keterangan.

| ID lama | Klaim November (ringkas) | Status progress 5 Nov | Kondisi kode 18 Des (bukti sesi ini) | Status delta |
|---|---|---|---|---|
| P0-01 | Field dalam `group` tidak ter-render (SEO, Pengaturan Situs) | Blocked; config benar, produksi tetap 0 child | Config group SEO lengkap (`fields/seoFields.ts:33-138`), test config lulus (`test:uiux` 26/26), versi Payload tetap 3.91.0 (`package.json:64`); tidak ditemukan commit perbaikan renderer/group di log; render browser tidak diuji sesi ini | **Belum terverifikasi** (masih terbuka per progress; bukti runtime tidak berubah) |
| P0-02 | Builder crash pada media null | Selesai & terverifikasi live | Helper null-safe + error boundary (`media-utils.ts:12-28`, `SectionSettings.tsx:682-684`), test lulus | **Selesai** (statis+test) |
| P0-03 | Empat skor SEO berbeda; skor 0 palsu | Sebagian (cell `—`, metrik dashboard dijaga) | `resolveSeoScore`→null (`display.ts:60-77`), cell `—` (`SeoScoreCell.tsx:28-38`); default 0 masih di field (`seoAuditFields.ts:7,42`); panel live tanpa label asal (F-SEO-01) | **Masih terbuka (sebagian)** |
| P0-04 | Mode gelap kontras 1,03–2,43:1 | Selesai sebagian & terverifikasi (nav/H1) | Shell token penuh (`custom.scss:13,44,82,96`), dashboard root token (`CustomDashboard.tsx:524,548`); komponen kustom tetap literal terang (F-DESIGN-01) | **Masih terbuka (sebagian)** |
| P1-01 | Tabel meluber, kolom terpotong | Selesai & terverifikasi live | `.table-wrap` global (`custom.scss:110-113`) untuk daftar bawaan; daftar Artikel kustom tanpa wrapper (F-RESP-01) | **Masih terbuka (sebagian)** |
| P1-02 | Dashboard: tautan mati/CTA tak cocok/"Live" palsu | Selesai & terverifikasi live | Status deploy jujur (`CustomDashboard.tsx:1018,660`), legacy ditandai ARSIP (`:1767`); tetapi link SEO `where[seoScore]` mati di daftar kustom (F-DASH-01) dan kartu draf tetap artikel-saja (F-DASH-02) | **Masih terbuka** |
| P1-03 | Enam koleksi kosong, empty state ambigu | Sebagian (copy i18n; seed belum) | Copy i18n diperbaiki (`payload.config.ts:358-360`), banner kosong per konteks situs dengan 3 aksi (`SiteContextBanner.tsx:108-177`); daftar Artikel tetap satu teks untuk kosong/filter (F-STATE-01); isi koleksi nyata tidak diverifikasi sesi ini | **Masih terbuka (sebagian)** |
| P1-04 | Tanggal/angka/boolean salah lokal | Selesai sebagian & terverifikasi | Format tanggal config (`payload.config.ts:104`), Ya/Tidak (`:363-364`), harga `Intl` (`PriceCell.tsx:21-26`) | **Selesai** (statis) |
| P1-05 | Aksesibilitas baseline (landmark, heading, nama tombol) | Sebagian | `<main>`+heading dashboard (`CustomDashboard.tsx:518,542`), aria-label builder meluas; modal checklist tanpa trap (F-A11Y-01), emoji (F-EMOJI-01) | **Masih terbuka (sebagian)** |
| P1-06 | Target sentuh & font terlalu kecil | Belum (di luar rilis darurat) | Font builder tetap 10–11px tersebar (F-BUILD-01); ukuran target aktual butuh runtime | **Masih terbuka** |
| P1-07 | Micro-UX builder (modal, search, confirm, alt) | Sebagian (di kode) | Katalog bisa dicari (`AddSectionMenu.tsx:272`), modal semantik+trap, alt workflow manual (`MediaPickerModal.tsx:92-108`); confirm native tersisa (`SectionTree.tsx:138`), media search alt-saja (F-MEDIA-01) | **Masih terbuka (sebagian)** |
| P1-08 | Dua mode authoring halaman membingungkan | Belum eksplisit di progress | Builder selalu aktif, rich text arsip read-only superadmin, form blok khusus teknis (`Pages.ts:299-336`) | **Selesai** (statis; dua editor layout untuk teknis adalah mode lanjutan yang berlabel jelas) |
| P1-09 | Column picker membocorkan field audit | Belum eksplisit | Group audit `hidden` di form + `disableListColumn` (`seoAuditFields.ts:33-35`); isi column picker aktual adalah perilaku UI Payload (runtime) | **Belum terverifikasi** |
| P1-10 | Media picker alt dari nama file, tanpa filter | Selesai di kode (alt) | Alt manual wajib (`MediaPickerModal.tsx:92-108,204-222`); pencarian/filter folder-tag belum (F-MEDIA-01) | **Masih terbuka (sebagian)** |
| P1-11 | Login/akun (autocomplete, show/hide, tema) | Belum | Tidak ada view kustom (`payload.config.ts:116-123`); perilaku bawaan Payload tidak diuji runtime sesi ini | **Belum terverifikasi** |
| P1-12 | IA: tanpa Dasbor sidebar, tanpa pencarian global, legacy hidup | Belum | Masih tanpa keduanya (F-IA-01); legacy terkendali flag + label ARSIP (`payload.config.ts:332`, `CustomDashboard.tsx:165`) | **Masih terbuka** |
| P1-13 | Loading/error/feedback tak konsisten | Sebagian | Error boundary builder + empty i18n ada; daftar Artikel/switcher ambigu (F-STATE-01); timeout preview belum dibuktikan | **Masih terbuka (sebagian)** |
| P1-14 | Responsif tablet/mobile | Belum diuji | Builder punya tab mobile + peringatan sempit (`BuilderField.tsx:356,495-509`); daftar Artikel & grid dashboard belum (F-RESP-01); viewport nyata belum diuji | **Belum terverifikasi** |

**Ringkasan delta P0/P1 (18 klaim):** selesai 3 (P0-02, P1-04, P1-08), masih terbuka 11 (termasuk 8 sebagian), belum terverifikasi 4 (P0-01, P1-09, P1-11, P1-14).

**Delta P2 (M-01 s.d. M-65), dikelompokkan agar bisa diverifikasi ulang per baris lama:**

| Kelompok M lama | Status delta sesi ini | Bukti penentu |
|---|---|---|
| M-11 harga Rp, M-15 tanggal, M-57 tanggal berkedip sebagian | Selesai (statis) untuk harga/tanggal config | `PriceCell.tsx:21-26`; `payload.config.ts:104` |
| M-04/M-05 kode tiket MED-005 di label Media | Selesai | label sekarang bersih (`Media.ts:108,125`) |
| M-37 "Off"→Nonaktif, M-38 label seksi | Selesai (statis) | `SortableSection.tsx:84` |
| M-44/M-45 modal media semantik + label tutup | Selesai | `MediaPickerModal.tsx:42-51,144-164` |
| M-01 duplikat tab, M-03 kapitalisasi, M-08 label booking, M-09/M-59 header panjang | Masih terbuka sebagian | label panjang testimoni/layanan tersisa (F-SVC-01); sisanya bawaan Payload (runtime) |
| M-02/M-18/M-19/M-48/M-49/M-50 kosong & group | Belum terverifikasi | copy i18n membaik (`payload.config.ts:358-360`); render group = P0-01 |
| M-06/M-07 media picker | M-07 selesai (alt manual); M-06 masih terbuka | F-MEDIA-01 |
| M-10/M-12/M-13/M-14 boolean, placeholder, copy layanan | Selesai untuk boolean config; sisanya belum terverifikasi runtime | `payload.config.ts:361-364`; label layanan kini deskriptif (`Services.ts:238-249`) |
| M-16 heroImageAlt wajib | **Masih terbuka** | F-ART-06 |
| M-17 tombol terbit pada dokumen terbit | Selesai untuk Builder (label kontekstual `BuilderField.tsx:466,475`); form bawaan di luar kendali statis sesi ini | — |
| M-20/M-62 tab tanpa ARIA & indikator error per tab | Belum terverifikasi | tabs adalah komponen Payload; tidak diubah sesi ini |
| M-22/M-23/M-24/M-25/M-26/M-27/M-28 dashboard | M-23/M-24 selesai (badge jenis + aria-label unik `CustomDashboard.tsx:1260-1279`); M-26 M-27 sebagian (F-SEO-01); M-22/M-25 **masih terbuka** (F-DASH-02, glosarium F-LANG-01) | — |
| M-29 s.d. M-34 sidebar/header/login kecil | Belum terverifikasi (butuh runtime) | shell token membaik (`custom.scss:12-62`), ukuran aktual belum diukur |
| M-35 s.d. M-47 builder mikro | Campur: M-35 label hapus kini ramah (selesai, `SectionTree.tsx:138`); M-40 confirm native **masih terbuka** (F-CONFIRM-01); M-41 search katalog selesai; M-42/M-43 font/target **masih terbuka** (F-BUILD-01); M-46 timeout & M-47 tema builder belum terverifikasi | — |
| M-51 s.d. M-56 users/akun/deploy | Belum terverifikasi; Deployments manual-create masih mungkin untuk superadmin/operator (`Deployments.ts:31-34`) — dicatat sebagai catatan operasional, bukan temuan terskor terpisah | — |
| M-58 s.d. M-65 tabel/form/global | M-58/M-60/M-63 sebagian membaik lewat token shell; mayoritas butuh runtime (column picker M-65 ekuivalen P1-09) | — |

**Kontradiksi dokumen (bantuan/SOP) — F-HELP-01 (P2, dimensi Bantuan/SOP):** `docs/sop-operasional.md:30-32` dan `docs/progress-perbaikan-cms.md:488` masih menyatakan scheduled post "belum deploy produksi", dan bahkan `docs/runbook-teknis.md:308` (kepala Bab 10) mengulang status "lokal dan belum deploy" — sementara catatan keputusan di `docs/runbook-teknis.md:376-392` mencatat keputusan pra-deploy 18 Des (pilihan B; snapshot pra-deploy; job 1 dibatalkan sebelum deploy agar tidak publish ganda; job 2–6 dibiarkan) -- tanpa kalimat eksplisit bahwa deploy sudah selesai; status deploy aktual harus dikonfirmasi terpisah dari catatan keputusan itu. Dokumen yang sama memuat dua status yang bertentangan. Dampak: operator yang mengikuti SOP lama akan menganggap fitur jadwal belum boleh dipakai, atau sebaliknya kehilangan konteks keputusan overdue. Akar: catatan deploy baru ditambahkan tanpa memperbarui kepala bab lama dan dua dokumen turunan. Rekomendasi: perbarui tiga titik status itu menjadi satu status terkini dengan rujukan ke catatan keputusan, dan tambahkan baris "terakhir diverifikasi" pada kepala Bab 10 runbook. Verifikasi ulang: pencarian frasa "belum deploy" pada tiga dokumen tidak lagi mengembalikan status scheduled post yang usang.

---

## 7. Pendalaman Scheduled Post Pasca-Live (D-01 s.d. D-08)

Baseline perilaku yang benar dan sudah teruji: runner `jobs.autoRun` tiap menit queue default limit 20 (`payload.config.ts:283-291`); helper tampilan `deriveScheduleDisplay` membedakan publish/unpublish × belum lewat/lewat plus published/draft (`lib/scheduleDisplay.ts:23-44`); `test:schedule` sesi ini **44/44 lulus**, termasuk keenam kombinasi logika derive tersebut dan perilaku upcoming vs pending vs cancel pada payload tiruan (`utilities/scheduledPublish.ts:9-83`). Enam kombinasi yang diuji: publish mendatang, unpublish mendatang, published tanpa event, draft tanpa event, publish lewat ("Seharusnya terbit"), unpublish lewat ("Seharusnya turun").

**D-01 — Klaim live a8dfda7/d9c64d5. Status: TERBUKTI di repo; TIDAK DAPAT DIVERIFIKASI untuk server live pada audit ini.**
Commit fitur `d9c64d5` dan keputusan `a8dfda7` ada di git (stat terverifikasi sesi ini, Bab 1.2); isi keputusan (pilihan B, job 1 dibatalkan, artikel 15 published manual 2026-12-18T01:15:51Z, job 2–6 terjadwal 19–23 Des 08:00 WIB) tercatat di `docs/runbook-teknis.md:376-392`. Keadaan server produksi (job benar-benar berjalan, artikel 16 dst. masih draft) **tidak diverifikasi ulang** karena audit ini tanpa akses server/login yang sah dan dilarang memicu mutasi — butir ini dilabeli tidak terverifikasi, bukan diklaim benar dari laporan sesi sebelumnya.

**D-02 — Label jadwal di tiga layar + uji logika. Status: TERBUKTI SEBAGIAN.**
Logika derive dan format WIB benar dan teruji (44/44). Label tampil di: (1) daftar Artikel via `deriveScheduleDisplay` (`ArticleListView.tsx:541-546,565,610-614`), (2) kartu jadwal dashboard (`CustomDashboard.tsx:1559-1612`), (3) panel WhyLive (`WhyLivePanel.tsx:39,92-94,115`). Kekurangan yang tersisa: kartu dashboard berjudul "Mendatang" (`:1557`) tetapi sumbernya adalah event pending termasuk yang lewat, dan label di kartu itu hanya "Terbit/Turun" + waktu tanpa penanda "(Lewat)" (`:1592,1611`) — bandingkan derive yang sudah menyediakan label lewat (`scheduleDisplay.ts:31,37`). Overdue-aware di logika, belum di kartu. Masuk F-SCHED-02.

**D-03 — N1: trash dari UI admin Payload dan pembatalan jadwal. Status: TERBUKTI (jalur kode); dampak publish-ulang adalah HIPOTESIS.**
UI bawaan Payload untuk trash (bukan hapus permanen) mengirim `PATCH {deletedAt}` (`@payloadcms/ui/.../DeleteDocument/index.js:91-93`). Jalur update ini: `updateByID` mengenali upaya trash (`payload/dist/collections/operations/updateByID.js:110`) tetapi **tidak** memanggil `deleteScheduledPublishJobs` maupun hook `afterDelete` — keduanya hanya ada di jalur delete permanen (`deleteByID.js:112,127,192`). Satu-satunya pembatalan kustom di jalur update adalah hook `afterChange` yang bersyarat menjadi-published/menjadi-draft lewat REST non-autosave (`Articles.ts:210-222`; kembarannya `Pages.ts:209-222` menunggu di baris yang sama secara substansi, tepatnya blok `:209-221`). Tidak ada pemeriksaan `deletedAt` di kedua hook itu. Kesimpulan statis: artikel/halaman draft yang terjadwal lalu di-trash dari UI bawaan/edit-page tidak punya jalur pembatalan jadwal yang eksplisit; apakah job yang tersisa benar-benar menerbitkan dokumen yang sudah di-trash adalah perilaku runtime scheduler Payload yang **belum terverifikasi** (dan tidak boleh diuji dengan mutasi produksi). Ironi jalur kustom: Trash daftar Artikel memakai DELETE permanen (F-ART-01) sehingga jadwalnya ikut dibersihkan inti Payload — aman untuk jadwal, berbahaya untuk data. Rekomendasi: hook `afterChange` pada kedua koleksi juga membatalkan jadwal bila `doc.deletedAt` terisi (satu kondisi tambahan terpusat), dan F-ART-01 diperbaiki ke PATCH agar kedua jalur trash bersikap sama. Verifikasi ulang hanya di staging: terjadwalkan artikel staging, trash dari edit-page, pastikan job pending hilang dan dokumen tidak terbit pada jamnya.

**D-04 — N2: dashboard memuat semua pending lalu memfilter di memori. Status: TERBUKTI.**
`getPendingScheduledEvents(payload)` tanpa argumen di dashboard (`CustomDashboard.tsx:185`) memanggil query `pagination: false` atas seluruh job pending `schedulePublish` (`utilities/scheduledPublish.ts:29-36`); judul lalu di-lookup dengan `pagination: false` juga (`CustomDashboard.tsx:210-229`), baru difilter per situs/dipCi untuk 5 tampilan (`:198,240-244`). Dampak saat ini kecil (skala job terdaftar 6), tetapi biayanya tumbuh linear terhadap jumlah job pending termasuk overdue yang menggantung — dan bila situs aktif dipilih, lookup sengaja tidak di-slice demi menemukan 5 milik situs yang benar, yang memperbesar beban. Akar: endpoint status sudah mendukung pembatasan per situs dan per id (`endpoints/schedule.ts:68-99`) tetapi dashboard tidak memakainya. Rekomendasi: lookup dashboard memakai predikat situs + batas ambil di kueri (mis. ambil per koleksi berurutan sampai 5 judul ketemu), bukan memuat universe pending. Dimasukkan ke skor dashboard sebagai F-SCHED-02 bersama isu label overdue D-02 (akar sama: pending diperlakukan sebagai "mendatang").

**D-05 — N3: validasi id pada schedule-cancel. Status: TERBUKTI (analisis kode; tanpa request mutasi).**
Handler hanya menolak `id` yang undefined/null/kosong (`endpoints/schedule.ts:121`). Array, objek, boolean, dan angka 0 lolos validasi itu. Jika situs aktif: nilai itu masuk predikat `id equals` (`:143`) — array/objek berisiko error kueri (respons 500 dari catch `:168-173`). Jika tanpa situs aktif: `cancelPendingScheduledEvents` mengubahnya via `String(id)` (`utilities/scheduledPublish.ts:27`) — array menjadi string gabungan koma, objek menjadi "[object Object]", boolean menjadi "true" — tidak akan cocok dengan job mana pun, lalu handler menjawab sukses dengan `deleted: 0` (`:163-167`). Kontrak API jadi menyesatkan: sukses palsu untuk input sampah. UI resmi selalu mengirim id dokumen asli (`ArticleListView.tsx:361`), jadi paparannya terbatas pada pemanggil API lain. Rekomendasi: validasi tipe di kontrak — terima hanya string/angka non-kosong yang merepresentasikan id, tolak sisanya 400 sebelum query apa pun. Masuk skor sebagai F-SCHED-03 (Status visibility, P2). Verifikasi ulang: unit test handler tiruan dengan id array/objek/boolean harus 400, bukan 200/deleted 0.

**D-06 — m2: cancel yang gagal hanya dicatat di log. Status: TERBUKTI.**
Blok pembatalan di `afterChange` dan `afterDelete` kedua koleksi menelan kegagalan ke `logger.error` (`Articles.ts:220-222,256-263`; `Pages.ts:219-221,255-257`) sementara operasi utama (publish manual, unpublish, delete) tetap dilaporkan berhasil — termasuk janji UI daftar Artikel "Jadwal tertunda akan dibatalkan" (`ArticleListView.tsx:382`). Dampak: jadwal yatim dapat menembak publish/deploy ulang di kemudian hari tanpa sepengetahuan pengguna yang baru saja diberitahu sebaliknya. Rekomendasi: kegagalan cancel harus terlihat — minimal respons/notice yang menyebut jadwal masih tertunda dan perlu dibatalkan manual, idealnya dengan jalur retry di panel status dokumen. Masuk F-SCHED-04 (Status visibility, P2).

**D-07 — m5: cakupan test:uiux terhadap komponen baru. Status: TERBUKTI.**
`test:uiux` mengimpor dan menguji hanya media-utils, display SEO, isi backfill secara tekstual, tidak-adanya pola alt nama file di picker, dan keberadaan group di config (`scripts/test-uiux-fixes.ts:7-16` dan blok-blok setelahnya; hasil sesi ini 26/26). Tidak ada uji untuk ArticleListView (URL/filter/aksi), kartu dashboard (tautan), dialog checklist publish (trap/Escape), header builder vs jadwal, atau helper situs. Sementara itu logika jadwal memang punya test khusus sendiri yang baik (`test:schedule` 44/44) — celahnya adalah komponen UI baru di sekitarnya. Masuk F-SCHED-05 (Pencegahan error, P2).

**D-08 — Header Builder hanya membaca status form. Status: TERBUKTI (sama dengan F-PAGE-01).**
`BuilderField.tsx:121` membaca `fields._status.value`, header menampilkan Terbit/Draf (`:374-382`); tidak ada pemanggilan data jadwal di file ini. Dokumen Pages yang terjadwal tampil "Draf" di builder, berlawanan dengan panel WhyLive pada layar yang sama. Rekomendasi dan verifikasi: lihat F-PAGE-01.

---

## 8. Rubrik dan Scoring

Rubrik diterapkan persis seperti plan delegasi:

- **Severity** — P0/KRITIS: tugas inti gagal, risiko hilang data, atau info UI salah yang memicu keputusan berisiko. P1/MAYOR: tugas tetap bisa selesai hanya dengan workaround/pengetahuan teknis, kontrol penting terhalang (label, fokus, kontras), status tidak konsisten berulang, atau jalan buntu per peran. P2/MINOR: kosmetik, microcopy, inkonsistensi kecil, discoverability sekunder.
- **Skor dimensi** = `max(0, 10 − (3×P0 + 1×P1 + 0,3×P2))`, satu desimal. **Keseluruhan** = rata-rata dimensi yang dinilai saja.
- **Satu akar = satu temuan.** Gejala turunan (mis. tiga tombol tanpa gate role) digabung dalam satu temuan dengan banyak bukti, bukan dihitung tiga kali.
- **Belum terverifikasi tidak diskor.** Isu runtime (render group, kontras terukur, keyboard, viewport, login, server live) masuk Bab 10 dan tidak mengurangi skor mana pun. Konsekuensinya skor 8,4 adalah skor *bukti statis*, bukan vonis kesiapan.

Daftar temuan terskor (31): P0 — F-ART-01 (1). P1 — F-SHELL-01, F-ROLE-01, F-DASH-01, F-DASH-02, F-CONFIRM-01, F-ART-06, F-SCHED-01, F-PAGE-01, F-MEDIA-01, F-OPS-01, F-DESIGN-01, F-A11Y-01, F-RESP-01, F-BUILD-01 (14). P2 — F-IA-01, F-HOME-01, F-DASH-03, F-DASH-04, F-SEO-01, F-ART-04, F-ART-07, F-SVC-01, F-EMOJI-01, F-LANG-01, F-STATE-01, F-SCHED-02, F-SCHED-03, F-SCHED-04, F-SCHED-05, F-HELP-01 (16).

---

## 9. Rekomendasi Prioritas

Semua rekomendasi berbasis akar (state/flow/komponen/kontrak). Tidak ada rekomendasi yang berbunyi "tambahkan larangan teks" — teks hanya diubah bila teks itulah kontraknya yang salah.

### P0 — kerjakan sebelum daftar Artikel dipakai mandiri

1. **F-ART-01 — samakan semantik Trash.** Ubah aksi sampah daftar Artikel ke PATCH `deletedAt` (permintaan yang sama dengan UI bawaan), pindahkan hapus permanen ke tampilan Sampah dengan konfirmasi permanen yang jujur, dan perbaiki teks konfirmasi/notifikasi agar menyebut apa yang benar-benar terjadi. Sekalian tambahkan pembatalan jadwal eksplisit pada jalur trash (butir P1-3) agar kedua jalur sampah (kustom dan bawaan) berperilaku identik.
2. **Uji P0-01 lama di staging sebelum mengandalkan form SEO/Pengaturan Situs.** Reproduksi minimal group di Payload 3.91 (buka Artikel → tab SEO di staging dari snapshot produksi). Bila masih kosong, ini kembali menjadi P0 runtime dan mengungguli semua P1 di bawah; bila sudah tampil (paritas build), catat buktinya dan tutup delta-nya secara eksplisit.

### P1 — sprint kepercayaan berikutnya

3. **F-SCHED-01 + F-SCHED-04 — satu jalur hidup-mati jadwal.** Hook `afterChange` kedua koleksi membatalkan jadwal juga saat dokumen masuk sampah, dan kegagalan cancel dilaporkan ke pengguna (bukan hanya log). Kontrak: tidak ada operasi yang memberi tahu "jadwal dibatalkan" bila job masih pending.
4. **F-ROLE-01 + F-DASH-04 — satu sumber gate role.** Helper tampil-aksi bersama dari `access/roles.ts` untuk switcher, DeployRetry, Rollback, dan kartu dashboard; server tetap fail-closed sebagai lapis kedua.
5. **F-DASH-01 + F-DASH-02 — kontrak URL dashboard↔daftar.** Endpoint daftar Artikel menerima predikat skor dan membaca parameter URL sebagaimana `status`; kartu draf menaut ke tujuan terpadu atau per jenis dengan angka yang sama persis.
6. **F-PAGE-01 — komponen badge status bersama.** `deriveScheduleDisplay` + event pending dirender di daftar Pages dan header Builder, bukan hanya daftar Artikel/panel sidebar.
7. **F-OPS-01 — pagar rollback.** Modal konfirmasi berisi ringkasan versi (judul, waktu, status) dan respons server mengembalikan ringkasan yang sama sebelum reload.
8. **F-SHELL-01 — transisi situs sadar-state.** Pergantian situs memeriksa kotor/tidak dari form sebelum reload; tanpa itu, ganti situs adalah tombol hilang-data.
9. **F-CONFIRM-01 + F-A11Y-01 — primitif dialog bersama.** Satu komponen konfirmasi dan satu pola modal (trap + Escape + kembalikan fokus) untuk daftar Artikel, SectionTree, dan checklist publish.
10. **F-DESIGN-01 — migrasi token per komponen.** Aktifkan variabel yang sudah ada (`kala-dashboard.scss`) atau token tema langsung, mulai dari dashboard dan blok gaya daftar Artikel; berhenti menambah literal terang baru.
11. **F-MEDIA-01 — picker = jendela pustaka.** Predikat cari (alt+filename+tags), filter folder, debounce, limit/halaman mengikuti pustaka yang sama.
12. **F-ART-06 — alt kondisional.** Wajib alt hanya bila gambar sampul benar-benar dipakai, di field, validasi, dan checklist dari satu aturan.
13. **F-RESP-01 + F-BUILD-01 — lantai keterbacaan dan wadah scroll.** Wrapper scroll untuk tabel kustom, breakpoint grid dashboard, dan skala tipografi panel builder minimum 12px.

### P2 — poles sistematis sesudah P1

14. **F-LANG-01** — konstanta glosarium status tunggal (Draf/Terbit/Terjadwal/Terjadwal Turun/Terjadwal (Lewat)/Nonaktif) dipakai helper jadwal, daftar kustom, dan dashboard.
15. **F-SEO-01** — cabut default 0 dari field skor; label live-vs-tersimpan di panel SEO.
16. **F-DASH-03/F-SCHED-02** — agregat hitung server untuk kartu; lookup jadwal dashboard dibatasi di kueri dan kartu membedakan overdue.
17. **F-SCHED-03/F-SCHED-05** — validasi tipe id di endpoint cancel; perluas test:uiux ke komponen baru (tautan dashboard, trap modal checklist, header builder vs jadwal).
18. **F-IA-01/F-HOME-01** — item Dasbor di sidebar, penamaan subjudul yang membedakan Sites vs Konten Beranda.
19. **F-HELP-01** — samakan status deploy scheduled post di SOP, progress, dan kepala runbook dengan catatan keputusan 18 Desember.
20. **F-SVC-01/F-EMOJI-01/F-STATE-01/F-ART-04/F-ART-07** — judul kolom pendek dengan deskripsi etis, `aria-hidden` emoji dekoratif, empty state tiga-keadaan di daftar kustom/switcher, pencarian multi-field, panel publish di puncak sidebar.

---

## 10. Butir yang Butuh Verifikasi Runtime/Browser

Seluruh butir berikut adalah domain bukti yang tidak bisa dihasilkan audit statis tanpa login sesi sah, dan dengan sengaja tidak dilakukan pada audit ini. Urutan = risiko bila ternyata buruk.

1. **P0-01 lama: field dalam `group` di browser produksi/staging** — apakah `#field-seo .render-fields` kini berisi anak (metaTitle, metaDescription, focusKeyword, ogImage, canonical, noIndex) dan hal yang sama untuk group Pengaturan Situs, internal linking, dan Do's & Don'ts. Metode: staging snapshot, login peran editor, buka form, hitung anak elemen; simpan perubahan uji dan verifikasi API. Tanpa ini tidak ada klaim "SEO bisa diedit".
2. **Server live scheduled post** — job 2–6 benar-benar pending, runner mengeksekusinya pada waktunya, dan tidak ada job overdue menggantung; H1 cron eksternal (sudah dicatat tidak ada di runbook, perlu bukti segar bila diragukan). Metode: akses server berwenang oleh operator, kueri `payload_jobs` sesuai runbook Bab 10 — bukan dari audit UI.
3. **Trash bawaan + jadwal (D-03 dampak)** — di staging: terjadwalkan, trash dari edit-page, amati job dan perilaku pada jam `waitUntil`. Juga konfirmasi F-ART-01 di staging **sebelum** perbaikan: apakah DELETE dari daftar memang menghapus fisik (bukti kode sudah kuat; uji ini hanya bila pemilik membutuhkan bukti perilaku untuk tiket).
4. **Kontras terukur mode gelap dan terang** — dashboard, daftar Artikel kustom, panel SEO, checklist, WhyLive, banner situs, builder. Metode: axe/Lighthouse + computed style pada kedua tema.
5. **Keyboard & screen reader** — trap modal checklist (F-A11Y-01), urutan fokus builder, nama aksesibel tombol ikon Payload bawaan, heading order form edit, emoji (F-EMOJI-01). Metode: NVDA/VoiceOver + navigasi Tab/Escape pada staging.
6. **Responsif aktual** — 375/768/1024/1280/1440px untuk daftar Artikel kustom, dashboard, form edit, builder; target sentuh terukur (F-BUILD-01, F-RESP-01). Metode: emulasi perangkat + pengukuran bounding box.
7. **Login, lupa kata sandi, akun, reset** — seluruhnya bawaan Payload tanpa view kustom: autocomplete password, show/hide, required, tema login, sesi/"tetap masuk", indikator terkunci. Metode: uji browser dengan akun uji staging.
8. **Matriks 7 role di layar nyata** — visibilitas menu, tombol buat/ubah/hapus, dan perilaku Sites/Redirects untuk seo (label role vs akses), automation (draf saja), marketing (artikel hanya-baca). Metode: akun uji per role di staging, daftar periksa dari Bab 2.2.
9. **Isi column picker** (delta P1-09) — apakah field audit internal masih muncul sebagai pilihan kolom dan memperparah lebar tabel.
10. **Preview builder timeout/hang** — iframe pratinjau yang tidak pernah `onLoad`: apakah ada batas waktu + keadaan error yang jelas, atau spinner abadi (klaim lama M-46).
11. **Data produksi aktual** — jumlah dokumen per koleksi (apakah enam koleksi kosong November sudah terisi), skor SEO tersimpan vs metrik, dan kesesuaian angka dashboard dengan filter daftar pada data nyata (F-DASH-03 menjadi relevan hanya bila koleksi melewati 50).
12. **Pola fokus & target sentuh shell Payload bawaan** (hamburger, akun, keluar — warisan M-32) — di luar komponen kustom, tetapi menentukan rasa mobile secara keseluruhan.

---

## 11. Lampiran

### 11.1 Output test asli (ringkas, sesi ini)

`npm run test:uiux --workspace=cms-kala` — exit 0:

```
=== Media utils (P0-02) ===        10 assertion lulus (null/undefined/alt/filename/id/string)
=== SEO display (P0-03) ===        7 assertion lulus (metrik kosong/valid, skor 0→null, prioritas audit)
=== Regresi sumber (P0-02/P0-03) === 4 lulus (backfill metrics+engineVersion, picker tanpa nama file, _payload)
=== Config field group (P0-01) === 5 lulus (group seo + metaTitle, group analytics SiteSettings)
Hasil: 26 lulus, 0 gagal
```

`npm run test:schedule --workspace=cms-kala` — exit 0:

```
1. formatScheduleTimeWIB            3 lulus (WIB, label WIB, "—" untuk tanggal invalid)
2. deriveScheduleDisplay            16 lulus (publish/unpublish × mendatang/lewat, published, draft)
3. getUpcomingScheduledEvents       14 lulus (1 event, docId/type/collection/jobId/tz, predikat kueri)
4. getPendingScheduledEvents        6 lulus (tanpa filter waitUntil, predikat pending, multi-id)
5. cancelPendingScheduledEvents     5 lulus (hapus 2 termasuk overdue, kosong→0 tanpa delete)
🎉 SEMUA 44 PENGUJIAN SCHEDULED PUBLISH LULUS (0 GAGAL)!
```

`npx tsc --noEmit` di `apps/cms` — exit 0, tanpa output.

Catatan kejujuran test: `test:uiux` membuktikan logika pembantu dan keberadaan config, **bukan** render browser — assertion group-nya membaca struktur config, bukan DOM. `test:schedule` memakai payload tiruan tanpa DB, sehingga perilaku job terhadap dokumen trash nyata tidak teruji di sini (lihat D-03).

### 11.2 File yang diperiksa sesi ini (utama)

- Konfig & shell: `apps/cms/src/payload.config.ts`, `app/(payload)/layout.tsx`, `app/(payload)/custom.scss`, `app/(payload)/kala-dashboard.scss`, `app/(payload)/admin/importMap.js`, `package.json`
- Akses & util: `access/roles.ts`, `utilities/scheduledPublish.ts`, `utilities/activeSite.ts` (via pemakaian), `lib/scheduleDisplay.ts`, `lib/seo-engine/display.ts`, `fields/seoFields.ts`, `fields/seoAuditFields.ts`, `fields/siteSettingsFields.ts` (struktur)
- Koleksi: seluruh `collections/*.ts` (17 definisi + foto), `globals/SiteSettings.ts`
- Endpoint: `endpoints/schedule.ts`, `endpoints/operations.ts`, `endpoints/preview.ts`
- Komponen admin: `CustomDashboard.tsx`, `ArticleListView.tsx`, `SiteSwitcher.tsx`, `SiteContextBanner.tsx`, `SeoPanelField.tsx`, `SeoScoreCell.tsx`, `PublishChecklistPanel.tsx`, `WhyLivePanel.tsx`, `OneClickRollbackButton.tsx`, `DeployRetryButton.tsx`, `PriceCell.tsx`, `QuickSummaryField.tsx`, `CategoryField.tsx`, `TemplatePickerField.tsx`, `SiteContextResetButton.tsx`
- Builder: `BuilderField.tsx`, `SectionTree.tsx`, `SectionSettings.tsx`, `AddSectionMenu.tsx`, `MediaPickerModal.tsx`, `PreviewFrame.tsx`, `SortableSection.tsx`, `media-utils.ts`, `BuilderErrorBoundary.tsx`
- Test & dokumen: `scripts/test-uiux-fixes.ts`, `scripts/test-schedule.ts` (output), `docs/audit-uiux-admin-cms-2026-11-05.md`, `docs/rencana-perbaikan-uiux-cms-2026-11.md`, `docs/progress-perbaikan-uiux-cms-2026-11.md`, `docs/sop-operasional.md`, `docs/runbook-teknis.md`, `docs/progress-perbaikan-cms.md`
- Kode Payload untuk jalur trash: `node_modules/@payloadcms/ui/dist/elements/DeleteDocument/index.js`, `node_modules/payload/dist/collections/endpoints/deleteByID.js`, `node_modules/payload/dist/collections/operations/deleteByID.js`, `node_modules/payload/dist/collections/operations/updateByID.js`, `node_modules/@payloadcms/drizzle/dist/deleteOne.js`

### 11.3 Validasi file ini

Divalidasi pada akhir sesi sesuai plan Fase E: file ada di `docs/audit-uiux-admin-cms-2026-12-18.md`, heading terstruktur Bab 0–11, pencarian placeholder kosong, bukti path:baris terhitung dari kartu temuan, tautan relatif antar-dokumen diperiksa, `git status` akhir hanya menampilkan file laporan ini sebagai untracked di luar baseline bersih, dan `git diff` kode kosong. Hasil validasi terperinci dilaporkan ke orkestrator bersama baseline dan inventarisasi (bukan ditempel di sini sebagai klaim mandiri).

---

*Audit read-only 18 Desember 2026. Tidak ada data produksi yang dibaca dengan kredensial, diubah, dihapus, diterbitkan, atau di-deploy selama audit ini. File ini sengaja dibiarkan untracked untuk approval.*
