# Rencana Perbaikan Mekanisme Payload KalaWeb

**Tanggal:** 10 Desember 2026
**Basis:** `docs/audit-admin-cms-2026-11.md`, `docs/rencana-perbaikan-cms-2026-11.md`, `docs/perbandingan-mendalam-cms-inc-ghost-2026-12.md`, dan penelusuran kode terbaru.
**Tujuan:** membuat Payload terasa seperti WordPress untuk 10 tugas harian — tanpa mengganti CMS, tanpa membuang 32 blok, multi-site, SEO engine, dan otomasi yang sudah ada.
**Sifat dokumen:** rencana eksekusi. Menggantikan prioritas Tier 1 pada rencana November; task lama yang sudah selesai tidak diulang.

---

## 0. Ringkasan

| Item | Nilai |
|---|---|
| Total dev-day inti | **22,5** |
| Buffer 15% | 3,5 |
| **Total dengan buffer** | **26 dev-day** |
| Dengan 2 dev + 0,5 QA | **±3 minggu** |
| Dengan 1 dev | **±5 minggu** |
| Risiko utama | migrasi `content` → blok dan penghapusan fallback Markdown |
| Yang tidak dilakukan | ganti CMS, ganti framework frontend, bangun builder baru |

**Hasil akhir yang dijanjikan:**

1. Halaman biasa hanya menampilkan **≤7 input** + blok.
2. Tidak ada lagi konten "ada di halaman, tidak ada di CMS".
3. Setiap dokumen menjawab: *dari situs mana, statusnya apa, kenapa (tidak) tayang*.
4. Preview = hasil publish.
5. Blok/template baru punya kontrak yang diuji otomatis.

---

## 1. Inventaris: apa yang bagus, apa yang sudah selesai

### 1.1 Pertahankan (aset yang tidak dimiliki CMS lain di kelas ini)

| Aset | Bukti | Kenapa dipertahankan |
|---|---|---|
| 32 tipe blok + 30 renderer | `apps/cms/src/blocks/`, `apps/web-kala/src/components/blocks/` | Design system sudah jadi; menulis ulang = 6–8 minggu |
| Multi-site + site switcher | `Sites`, `activeSite.ts`, `SiteSwitcher.tsx` | Kebutuhan `main` + `ads` sudah jalan |
| SEO engine + skor | `lib/seo-engine/`, `SeoPanelField.tsx` | Tidak ada padanan bawaan di Strapi/Directus |
| Deploy hook + debounce + status | `triggerDeployHook.ts`, `Deployments` | Rilis otomatis tanpa intervensi |
| Drafts + autosave + schedulePublish | `Articles.ts:47-56`, `Pages.ts:74-80` | Setara WordPress |
| Reviewer medis + tanggal tinjau | `Articles.ts:324-351` | Kepatuhan konten medis |
| Role matrix 7 role | `access/roles.ts` | Least privilege |
| Validasi publish + HTML safety | `pageBuilderValidators.ts`, `validateHtmlBlock.ts` | Guardrail yang tinggal dirapikan |
| Media R2 + `mediaUrl()` | `payload.config.ts:317-346`, `lib/payload.ts:23` | Siap CDN |
| Automation/MCP + audit log | `apps/automation/` | Sudah siap agent |
| Dokumentasi operasional | `docs/runbook-teknis.md`, `dok sop` | Bahan untuk panduan in-app |

### 1.2 Sudah selesai (diverifikasi di kode — jangan dikerjakan ulang)

| ID lama | Item | Bukti | Status |
|---|---|---|---|
| FIX-001 | `serverURL` diset | `payload.config.ts:88` | ✅ |
| FIX-002 | Eskalasi role ditutup | `Users.ts:38-39, 62` | ✅ |
| FIX-003 | Filter baca publik | `Testimonials.ts:26-30` | ✅ |
| FIX-005 | Deploy saat unpublish | `Services.ts:93`, `LandingPages.ts:126` | ✅ |
| FIX-006 | `order` dihormati | `lib/payload.ts:320, 338, 356` | ✅ |
| FIX-007 | Jadwal banner | `BaseLayout.astro:130-149` | ✅ |
| FIX-008 | `_status` query | `lib/payload.ts:302` | ✅ |
| FIX-009 | Sinkron harga | `Services.ts:54-75` | ✅ |
| FIX-011 | Proteksi deploy-status | `payload.config.ts:258` | ✅ |
| FIX-012 | Test role | `src/scripts/test-role-access.ts` | ✅ |
| ART-003 | Blog membaca CMS | `blog/index.astro:19`, `[...slug].astro:10-35` | 🟡 (masih + fallback) |
| ART-005 | Preview artikel | route `/preview/blog/[slug]` | 🟡 (perlu diuji) |
| ED-004 | Autosave & schedule | `Articles.ts:47-56`, `Pages.ts:74-80` | ✅ |
| ED-006 | Relasi reviewer | `Articles.ts:324-351` | ✅ |
| MED-001 | URL media absolut | `lib/payload.ts:23` | ✅ |
| MED-002 | R2 adapter | `payload.config.ts:317-346` | 🟡 (tergantung env) |
| LP-003 | Pages diprioritaskan | `sales/[slug].astro:309-324` | 🟡 (legacy masih ada) |

### 1.3 Belum selesai / perlu diverifikasi

| Item | Kondisi | Rencana |
|---|---|---|
| FIX-004 | Rotasi secret | **Verifikasi** tidak ada kredensial di repo; rotasi saat maintenance |
| FIX-010 | `PREVIEW_BASE_URL` | Verifikasi `.env.example` + production |
| ED-005 | Versions/trash semua koleksi | Sebagian; lengkapi |
| LP-004 | LandingPages disembunyikan | `hidden: () => true`; hapus setelah migrasi |
| New-01 | **Pages monolit** | Fase 1 |
| New-02 | **Artikel sumber ganda** | Fase 0 |
| New-03 | **Site tidak wajib** | Fase 0 |
| New-04 | **Filter tak terlihat** | Fase 0 |
| New-05 | **Panduan in-app** | Fase 2 |
| New-06 | **Tes kontrak** | Fase 5 |

### 1.4 Buang / pensiunkan

| Item | Alasan | Cara |
|---|---|---|
| `editorMode` | Keputusan teknis di tangan operator | Hapus field |
| `content` (richText) di `Pages` | Duplikat dengan blok; sumber kebingungan | Migrasi ke `RichTextBlock`, lalu read-only |
| `layout` di form utama | Hanya untuk mode klasik | Pindah ke "Mode Lanjutan" (role teknis) |
| Koleksi `LandingPages` | Sumber kebenaran ganda | Migrasi → Pages, hapus dari config |
| Fallback Markdown di runtime | Menyembunyikan konten hantu | Arsipkan; build gagal/peringatan |
| Field iklan di form halaman biasa | Tidak relevan | Group + `condition` |

---

## 2. Keputusan desain yang mengikat

| ID | Keputusan | Alasan | Konsekuensi |
|---|---|---|---|
| **D1** | `Pages.layout` (blok) adalah **satu-satunya** isi halaman | Menghapus tiga jalur konten | `content` dan `editorMode` dihapus |
| **D2** | `pageType` hanya `standard` \| `landing` | Tipe lain = template, bukan koleksi | Template dipilih saat create |
| **D3** | `site` **wajib** di semua koleksi konten | Menghapus konten tak terlihat | Backfill + default situs aktif |
| **D4** | Artikel: **CMS satu-satunya sumber runtime** | Menghapus "artikel hantu" | Markdown diarsipkan; build gagal jika kosong |
| **D5** | `LandingPages` dipensiunkan | Satu sumber kebenaran | Migrasi + hapus koleksi |
| **D6** | Satu mekanisme preview bertoken | Preview harus dipercaya | Ganti dua jalur preview |
| **D7** | Panduan = **1 baris per field** + wizard + checklist | Mengikuti pelajaran Ghost | Hapus deskripsi panjang |
| **D8** | Template menentukan field yang tampil | Mengikuti WordPress meta box | Field tinggal di template |
| **D9** | Builder baru (Puck) hanya setelah preview/publish stabil | Jangan menumpuk risiko | PoC minggu ke-4 |
| **D10** | HTML kustom tetap role teknis | Keamanan | Tidak berubah |

---

## 3. Ide bagus dari CMS lain yang diadopsi ke Payload

| Dari | Ide | Diterapkan sebagai |
|---|---|---|
| **WordPress** | Satu area konten per halaman | `Pages.layout` tunggal |
| WordPress | Meta box hanya muncul jika relevan | `admin.condition` + group per `pageType` |
| WordPress | Revisi + Preview + Publish box | Versions, preview bertoken, panel status sidebar |
| WordPress | Auto-redirect saat slug berubah | Hook → koleksi `Redirects` |
| WordPress | "Screen Options" menyembunyikan yang tak dipakai | Mode Sederhana/Lanjutan per role |
| **Ghost** | Model sempit, editor fokus | Hapus field yang tidak dipakai; 1 aksi utama |
| Ghost | Satu tombol terbit yang jelas | Publish + checklist, tanpa istilah ganda |
| **Strapi** | Field grouping/tabs | Group "Pengaturan Iklan", tab SEO |
| **Directus** | Filter yang terlihat | Banner "Situs: ads ×" di setiap list |
| Directus | Field-level help singkat | `admin.description` maks 1 baris |
| **Puck** | Kanvas drag-drop | PoC, bukan komitmen |

---

## 4. Arsitektur target

### 4.1 Alur konten (setelah perbaikan)

```
Artikel (CMS, satu sumber)
  └─ published ──► build Astro ──► /blog  +  /blog/[slug]
       └─ draft ──► preview bertoken ──► /preview/blog/[slug]

Pages (satu koleksi)
  ├─ pageType=standard ──► /[slug]
  └─ pageType=landing  ──► /sales/[slug]
       └─ blok + (opsional) Pengaturan Iklan

Layanan / Area / Bidan / Testimoni / FAQ
  └─ published + active ──► halaman masing-masing

Deploy
  publish/unpublish ──► debounce ──► Cloudflare ──► status di sidebar
```

### 4.2 Struktur form target

**Halaman standard** (7 input):

```
Judul            [ ......... ]
Slug             [ ......... ]  (sidebar)
Situs            [ main ▾  ]   (sidebar)
Template         [ Informasi ▾ ] (sidebar)
Status           [ Draf ▾  ]   (sidebar)

Blok halaman     [ + Tambah Bagian ]  ← satu-satunya isi
Tab SEO          [ meta, OG, skor ]   ← 1 tab, bukan 3
```

**Landing page** = halaman standard + group **"Pengaturan Iklan"** (refCode, variant, pixel, CTA, layout kanvas) yang hanya muncul jika `pageType=landing`.

**Artikel** tetap seperti sekarang (sudah baik), ditambah panel **"Kenapa (tidak) tayang?"** dan checklist.

---

## 5. Rencana eksekusi per fase

> Konvensi: setiap task punya **AC** (acceptance criteria) yang bisa diuji. Task tanpa AC tidak boleh dianggap selesai.

### FASE 0 — Kebenaran & Visibilitas (4 dev-day)

Tujuan: tidak ada lagi konten yang "ada di halaman tapi tidak di CMS"; penyebabnya selalu terlihat.

| ID | Task | File utama | Est | AC |
|---|---|---|---:|---|
| T0.1 | `site` wajib + default situs aktif | `fields/siteField.ts`, `utilities/activeSite.ts` | 0,5 | Create artikel tanpa memilih site → otomatis situs aktif; dokumen lama ter-backfill |
| T0.2 | Banner konteks situs di semua list | `components/admin/SiteSwitcher.tsx`, komponen list | 0,5 | List menampilkan "Situs: ads (12 dokumen main tersembunyi). Ganti." |
| T0.3 | Backfill `site` kosong | `scripts/audit-backfill.ts` (perluas) | 0,25 | 0 dokumen konten dengan `site = null` |
| T0.4 | Artikel: satu sumber runtime | `blog/index.astro`, `blog/[...slug].astro` | 1 | CMS kosong → build gagal dengan pesan jelas, bukan menampilkan Markdown diam-diam |
| T0.5 | Impor Markdown → CMS | `scripts/import-articles.ts` (jalankan) | 0,5 | 3 artikel ada di CMS dengan slug sama; tidak ada duplikat |
| T0.6 | Panel "Sumber Konten" di dashboard | `components/admin/CustomDashboard.tsx` | 1 | Menampilkan jumlah per sumber, filter aktif, konten tanpa site, build terakhir |
| T0.7 | Audit cepat: secret, preview token, unpublish deploy | repo + `.env.example` | 0,25 | Checklist terisi; temuan dicatat di runbook |

**Gate Fase 0:** buka dashboard → dalam <10 detik tahu dari mana setiap konten berasal dan mengapa ia (tidak) tampil.

**Risiko:** menghapus fallback bisa membuat `/blog` kosong jika impor gagal. **Mitigasi:** feature flag `ARTICLES_CMS_ONLY`; nyalakan setelah impor terverifikasi.

---

### FASE 1 — Model Ramping (4,5 dev-day)

Tujuan: halaman biasa tidak lagi menampilkan field iklan/teknis; satu cara mengisi konten.

| ID | Task | File utama | Est | AC |
|---|---|---|---:|---|
| T1.1 | Hapus `editorMode`; builder selalu aktif | `collections/Pages.ts` | 0,25 | Tidak ada pilihan mode editor |
| T1.2 | Migrasi `content` richText → blok `RichTextBlock` | script baru + `Pages.ts` | 1 | Tidak ada halaman dengan dua isi; konten lama identik |
| T1.3 | `content` jadi read-only legacy (1 rilis) | `Pages.ts` | 0,25 | Field hanya muncul untuk superadmin, label "Arsip" |
| T1.4 | Group "Pengaturan Iklan" + `condition` | `Pages.ts` | 0,5 | Halaman standard tidak melihat refCode/variant/pixel |
| T1.5 | `pageLayout` → preset template (Standard/Canvas) | `Pages.ts` | 0,25 | Operator memilih template, bukan mengarang layout |
| T1.6 | Sidebar hanya: status, situs, slug, template | `Pages.ts` | 0,25 | Sidebar ≤5 item |
| T1.7 | Tombol "Buat dari Template" | `Pages.ts` + `PageTemplates` | 1 | Membuat halaman dari template menyalin blok + field wajib |
| T1.8 | Mode Lanjutan (form blok) untuk role teknis | `Pages.ts`, `access/roles.ts` | 1 | `author`/`marketing` tidak melihat form klasik |

**Gate Fase 1:** halaman standard ≤7 input; tidak ada field iklan; tidak ada dua field isi.

**Risiko:** migrasi `content` bisa kehilangan format. **Mitigasi:** backup, dry-run, diff HTML per halaman.

---

### FASE 2 — Guidance & Guardrail (4 dev-day)

Tujuan: bidan bisa menyelesaikan tugas tanpa bertanya; setiap error menyebut cara memperbaiki.

| ID | Task | File utama | Est | AC |
|---|---|---|---:|---|
| T2.1 | Microcopy 1 baris per field | `Pages.ts`, `Articles.ts`, `fields/*` | 1 | Tidak ada `description` > 120 karakter |
| T2.2 | Publish checklist modal (5 item) | komponen admin + `pageBuilderValidators.ts` | 1 | Publish ditolak dengan daftar item yang belum beres |
| T2.3 | Mode Sederhana/Lanjutan per role | `access/roles.ts`, field `admin.condition` | 0,5 | `author` hanya melihat field inti |
| T2.4 | Empty state per koleksi + 3 aksi | list view components | 0,5 | Koleksi kosong menawarkan "Buat baru / Dari template / Lihat panduan" |
| T2.5 | Auto-redirect saat slug berubah | hook → `Redirects` | 0,5 | Ubah slug → URL lama 301 ke baru |
| T2.6 | Panel "Kenapa (tidak) tayang?" | komponen sidebar dokumen | 0,5 | Menampilkan status, situs, reviewer, deploy terakhir |

**Gate Fase 2:** uji usability 5 operator; ≥4 menyelesaikan "tulis artikel" dan "buat landing page" tanpa bantuan.

---

### FASE 3 — Preview & Publish Trust (3 dev-day)

Tujuan: preview tidak berbohong; publish bisa dipulihkan.

| ID | Task | File utama | Est | AC |
|---|---|---|---:|---|
| T3.1 | Satu route preview bertoken | `endpoints/preview.ts`, `pages/preview/**` | 1 | Draft tampil utuh (blok + Lexical); token kedaluwarsa |
| T3.2 | Tombol Preview di semua koleksi konten | collection `admin.preview` | 0,5 | Artikel, Pages, Landing, Layanan punya preview |
| T3.3 | Deploy status nyata + retry | `triggerDeployHook.ts`, `Deployments` | 0,5 | Status = Cloudflare; tombol retry |
| T3.4 | Rollback 1 klik | versions + deploy hook | 0,5 | Restore versi → build → live < 2 menit |
| T3.5 | Notifikasi build gagal | webhook/Telegram | 0,5 | Gagal diketahui < 1 menit |

**Gate Fase 3:** preview = publish untuk 5 halaman uji (screenshot diff); rollback teruji.

---

### FASE 4 — Konsolidasi Landing & Media (3 dev-day)

| ID | Task | File utama | Est | AC |
|---|---|---|---:|---|
| T4.1 | Migrasi sisa `LandingPages` → `Pages` | script baru | 1 | Semua slug ada di Pages; 0 duplikat |
| T4.2 | Matikan feature flag legacy | `sales/[slug].astro` | 0,25 | Hanya Pages yang dibaca |
| T4.3 | Hapus `LandingPages` dari config | `payload.config.ts` | 0,25 | Tidak ada menu; tabel diarsipkan |
| T4.4 | Media: folder + alt + crop | `collections/Media.ts` | 0,5 | Upload wajib alt; folder tersedia |
| T4.5 | WebP saat upload + audit 404 | `Media.ts`, script | 0,5 | 0 404 pada 50 halaman teratas |
| T4.6 | Visual regression `/sales/*` | Playwright screenshot | 0,5 | Tidak ada regresi |

**Gate Fase 4:** satu koleksi landing; 0 gambar rusak; semua gambar punya alt.

---

### FASE 5 — Kit & Kontrak (4 dev-day)

Tujuan: "framework sederhana" yang membuat perubahan berikutnya murah dan tidak mengulang bug.

| ID | Task | File utama | Est | AC |
|---|---|---|---:|---|
| T5.1 | `defineBlock()` + `defineTemplate()` | `src/kit/` | 0,5 | Blok baru mendeklarasikan schema + meta + guidance sekali |
| T5.2 | Generator registry + types + Astro | `src/kit/generate/` | 0,5 | `kit:generate` menghasilkan 3 file konsisten |
| T5.3 | `kit:check` | script | 1 | Gagal jika renderer yatim, field tanpa label, alt kosong, link rusak |
| T5.4 | `kit:e2e` | Playwright | 1 | Publish tiap template → halaman tampil |
| T5.5 | `kit:doctor` | script | 0,5 | Cek env, migrasi tertunda, deploy hook, R2, site context |
| T5.6 | Docs auto-generate | script | 0,5 | Panduan builder selalu sinkron dengan registry |

**Gate Fase 5:** blok baru selesai < 1 jam; CI merah jika kontrak rusak.

---

## 6. Urutan eksekusi & ketergantungan

```
Fase 0 (truth)
   └─► Fase 1 (model)
          ├─► Fase 2 (guidance) ──► Fase 3 (preview/publish)
          └─► Fase 4 (landing/media)
                     └─► Fase 5 (kit)
```

- Fase 0 **wajib** lebih dulu: tanpa kebenaran sumber, perbaikan UX hanya menutupi masalah.
- Fase 1 dan 4 menyentuh `Pages`; kerjakan berurutan untuk menghindari migrasi ganda.
- Fase 5 terakhir karena mengunci pola yang sudah terbukti.

---

## 7. Timeline

### Dengan 2 dev + 0,5 QA

| Minggu | Dev A | Dev B | QA |
|---|---|---|---|
| 1 | Fase 0 (T0.1–T0.4) | Fase 0 (T0.5–T0.7) | Skenario uji sumber konten |
| 2 | Fase 1 (T1.1–T1.4) | Fase 2 (T2.1–T2.4) | Uji usability awal |
| 3 | Fase 1 (T1.5–T1.8) | Fase 3 (T3.1–T3.5) | E2E preview/publish |
| 4 | Fase 4 | Fase 5 | UAT penuh + metrik |

### Dengan 1 dev

Minggu 1 Fase 0, minggu 2 Fase 1, minggu 3 Fase 2, minggu 4 Fase 3, minggu 5 Fase 4–5. Buffer 15% di akhir.

---

## 8. Migrasi data

| Migrasi | Script | Dry-run | Verifikasi |
|---|---|---|---|
| Backfill `site` | `scripts/audit-backfill.ts` | ✅ | 0 dokumen null |
| Markdown → Articles | `scripts/import-articles.ts` | ✅ (`import:articles:dry`) | 3 slug sama, isi identik |
| `content` → `RichTextBlock` | baru: `migrate-page-content.ts` | ✅ | Diff HTML per halaman |
| `LandingPages` → `Pages` | `scripts/migrate-landing-pages.ts` | ✅ | Semua slug ada, visual sama |
| Hapus `LandingPages` | migration SQL | — | Backup tabel 1 rilis |

Aturan: **setiap migrasi punya backup + dry-run + rollback tertulis**. Tidak ada migrasi langsung ke produksi.

---

## 9. Strategi testing

| Level | Alat | Cakupan |
|---|---|---|
| Unit | `tsx` scripts | validator, generator, slug, harga |
| Kontrak | `kit:check` | registry, renderer, label, alt, link, SEO minimum |
| E2E | Playwright | create → preview → publish → live → unpublish → rollback |
| Visual | Playwright screenshot | `/sales/*`, halaman standard, artikel |
| Data | SQL check | 0 site null, 0 duplikat slug, 0 media 404 |
| Usability | 5 operator | 3 tugas inti tanpa bantuan |

**Definition of Done global:** kode + tes + dokumentasi + rollback + metrik terukur.

---

## 10. Rollout & rollback

| Fase | Feature flag | Rollback |
|---|---|---|
| Fase 0 | `ARTICLES_CMS_ONLY` | Nyalakan fallback Markdown kembali |
| Fase 1 | `PAGES_MODEL_V2` | Kembalikan `content`/`editorMode` dari backup |
| Fase 4 | `LANDING_PAGES_LEGACY` | Aktifkan prioritas legacy di `sales/[slug]` |
| Fase 5 | — | CI hanya membaca, tidak mengubah data |

Urutan deploy: staging → 1 site (ads) → main → semua. Setiap langkah punya smoke test.

---

## 11. Metrik keberhasilan (diukur, bukan dirasa)

| Metrik | Baseline (audit Nov) | Target 30 hari |
|---|---:|---:|
| Waktu terbit artikel | tidak terukur | < 10 menit |
| Bug "tersimpan tapi tidak tayang" | 8 P0 | 0 |
| Field terlihat di halaman standard | 16 + 32 blok | ≤ 7 + blok |
| Preview = publish | 3/10 | ≥ 9/10 |
| Publish → deploy sukses | tidak konsisten | > 98% |
| Operator lulus tugas tanpa bantuan | belum diuji | 4/5 |
| Onboarding operator baru | berhari-hari | < 30 menit |

---

## 12. Risiko & mitigasi

| Risiko | Prob. | Dampak | Mitigasi |
|---|---|---|---|
| Migrasi `content` merusak format | Sedang | Tinggi | Dry-run + diff HTML + backup |
| Hapus fallback Markdown membuat blog kosong | Sedang | Tinggi | Flag + impor dulu + verifikasi |
| Template tidak dipakai konsisten | Tinggi | Sedang | `kit:check` di CI + checklist publish |
| Operator tetap bingung | Sedang | Tinggi | Uji usability mingguan; mode sederhana default |
| Deploy gagal senyap | Rendah | Tinggi | Status nyata + notifikasi + retry |
| Lingkup melebar (Puck, fitur baru) | Tinggi | Sedang | Timebox; PoC hanya minggu 4 |

---

## 13. Yang tidak dilakukan (sengaja)

1. Mengganti Payload dengan Ghost/Strapi/Directus/Webstudio.
2. Menulis ulang 32 blok atau 30 renderer.
3. Membangun page builder baru sebelum preview/publish dipercaya.
4. Menambah koleksi baru sebelum `Pages` dirampingkan.
5. Mengubah model konten tanpa migrasi + tes.
6. Menambah fitur AI baru sebelum audit log & kontrak stabil.

---

## 14. Lampiran A — Checklist per template

| Template | Field wajib | Blok minimal | Checklist publish |
|---|---|---|---|
| Artikel Edukasi | judul, slug, situs, kategori, reviewer | — (Lexical) | meta, alt hero, disclaimer, red flags, reviewer |
| Landing Iklan | judul, slug, situs, refCode | Hero, CTA, Social proof | meta, alt, CTA, pixel, noindex |
| Halaman Layanan | judul, slug, situs, layanan | Hero, Harga, FAQ, CTA | meta, alt, harga, CTA |
| Halaman Area | judul, slug, situs, area | Hero, Cakupan, Testimoni, CTA | meta, alt, area, CTA |
| Halaman Informasi | judul, slug, situs | RichText / Heading | meta, alt |

## 15. Lampiran B — Peta task lama → task baru

| Lama | Baru | Catatan |
|---|---|---|
| FIX-001..012 | — | Selesai; diverifikasi |
| ART-003 | T0.4 | Fallback dihapus |
| ART-004 | T0.5 | Jalankan impor |
| ART-005 | T3.1 | Satu mekanisme preview |
| LP-002 | T4.1 | Migrasi sisa |
| LP-004 | T4.3 | Hapus koleksi |
| ED-001 | T2.2 | Checklist publish |
| ED-005 | T3.4 | Versions + rollback |
| ED-006 | — | Selesai |
| MED-003/004 | T4.4/T4.5 | Media lanjutan |
| PRV-001..003 | T3.1/T3.2 | Disatukan |
| DEP-001..003 | T3.3/T3.5 | Disatukan |
| — | T0.6, T1.1–T1.8, T2.1–T2.6, T5.x | Temuan baru |
