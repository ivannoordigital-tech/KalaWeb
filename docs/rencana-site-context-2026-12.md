# Rencana Eksekusi — Site Context Scoping (Desember 2026)

**Tujuan:** satu dropdown situs di admin menentukan **seluruh konteks CMS**.
Pilih situs A → semua daftar, konten, statistik, dan form baru hanya milik A.
Untuk mengelola B, pilih B dulu di dropdown.

**Status:** Phase 1-5 **live di produksi** (CMS + migration + rebuild container). Web site `main` sudah di-deploy; site `ads` menunggu project Cloudflare `web-kala-ads`.
**Prasyarat:** Phase 1–4 multi-site (Sites, Pages, Media, Redirects, Deployments) sudah live.

---

## 1. Definisi selesai

- [x] Dropdown situs ada di semua halaman admin.
- [x] Semua koleksi konten punya relasi `site`.
- [x] `baseFilter` membaca cookie `kala_active_site_id`.
- [x] Dokumen baru otomatis masuk situs aktif.
- [x] Web build memfilter konten berdasarkan `SITE_SLUG`.
- [x] Dashboard menghitung statistik situs aktif.
- [x] Konten Beranda (hero/promo/banner) tersimpan per situs.
- [x] Publish hanya membangun site terkait.
- [x] Tidak ada data situs lain muncul di list/relasi/direct URL saat situs aktif dipilih.

**Pengecualian global (fundamental):**
- `Sites` — daftar situs
- `Users` — akun admin
- `PageTemplates` — template halaman
- `BlockTemplates` — blok builder
- `HelpCenter` — pusat bantuan admin
- `Media` — pustaka media (boleh shared, opsional per site)

---

## 2. Kondisi saat ini

| Koleksi | Relasi site | baseFilter | Default create | Web filter |
|---|---|---|---|---|
| Pages | ✅ | ✅ | ✅ | ✅ |
| Media | ✅ | ✅ | — | — |
| Redirects | ✅ | ✅ | — | ✅ |
| Deployments | ✅ | ✅ | — | — |
| Articles | ✅ | ✅ | ✅ | ✅ |
| Services | ✅ | ✅ | ✅ | ✅ |
| Testimonials | ✅ | ✅ | ✅ | ✅ |
| FAQ | ✅ | ✅ | ✅ | ✅ |
| ServiceAreas | ✅ | ✅ | ✅ | ✅ |
| Midwives | ✅ | ✅ | ✅ | ✅ |
| LandingPages | ✅ | ✅ | ✅ | ✅ |
| PageTemplates | global | — | — | — |
| BlockTemplates | global | — | — | — |
| HelpCenter | global | — | — | — |
| Konten Beranda (`SiteHomeSettings`) | ✅ (unique) | ✅ | ✅ | ✅ |
| Dashboard stats | ✅ | — | — | — |

---

## 3. Prinsip arsitektur

1. **Collection-level scoping.** Setiap koleksi konten punya field `site` (relationship ke `sites`).
2. **Satu cookie konteks.** `kala_active_site_id` diset oleh dropdown.
3. **Server-side filter.** `admin.baseFilter` membaca cookie; tidak ada filter di client.
4. **Default create.** Hook `beforeValidate` mengisi `site` dari cookie, fallback `main`.
5. **Web build eksplisit.** `SITE_SLUG` menentukan site; semua fetch memakai `site.id`.
6. **Global hanya untuk platform.** `Sites`, `Users`, dan halaman sistem.
7. **Jangan campur data.** Tidak ada fallback konten antar site.

---

## 4. Perubahan skema per koleksi

### 4.1 Ringkasan

| Koleksi | Versions | Unique saat ini | Perubahan |
|---|---|---|---|
| Articles | ya | `slug` | + `site`, `_articles_v.version_site_id`, unique `(site_id, slug)` |
| Services | tidak | `slug`, `refCode` | + `site`, unique `(site_id, slug)`, `(site_id, ref_code)` |
| Testimonials | tidak | `externalRef` | + `site`, unique `(site_id, external_ref)` |
| FAQ | tidak | — | + `site` |
| ServiceAreas | tidak | `slug` | + `site`, unique `(site_id, slug)` |
| Midwives | tidak | `strNumber`, `slug` | + `site`, unique `(site_id, slug)`, `(site_id, str_number)` |
| LandingPages | ya | `slug` | + `site`, `_landing_pages_v.version_site_id`, unique `(site_id, slug)` |
| HelpCenter | — | — | **tetap global** |
| PageTemplates | — | `slug` | **tetap global** |
| BlockTemplates | — | `slug` | **tetap global** |

### 4.2 DDL yang perlu dibuat

Untuk setiap koleksi:

```sql
ALTER TABLE "<collection>" ADD COLUMN "site_id" integer;
UPDATE "<collection>" SET "site_id" = (SELECT id FROM sites WHERE slug='main') WHERE "site_id" IS NULL;
ALTER TABLE "<collection>" ADD CONSTRAINT "<collection>_site_id_sites_id_fk"
  FOREIGN KEY ("site_id") REFERENCES sites(id) ON DELETE restrict;
CREATE INDEX "<collection>_site_idx" ON "<collection>" ("site_id");
```

Untuk koleksi berversi:

```sql
ALTER TABLE "_<collection>_v" ADD COLUMN "version_site_id" integer;
UPDATE "_<collection>_v" SET "version_site_id" = (...) WHERE "version_site_id" IS NULL;
ALTER TABLE "_<collection>_v" ADD CONSTRAINT ... FOREIGN KEY ("version_site_id") REFERENCES sites(id);
CREATE INDEX "_<collection>_v_version_site_idx" ON "_<collection>_v" ("version_site_id");
```

Unique index:

```sql
DROP INDEX "<collection>_slug_idx";
CREATE UNIQUE INDEX "<collection>_site_slug_idx" ON "<collection>" ("site_id", "slug");
```

`refCode` Services:

```sql
DROP INDEX "services_ref_code_idx";
CREATE UNIQUE INDEX "services_site_ref_code_idx" ON "services" ("site_id", "ref_code");
```

Catatan: nama index aktual dicek dari schema JSON produksi sebelum migration.

### 4.3 Lock table

Menambah **koleksi baru** (mis. `SiteSettings` per site) memerlukan kolom di
`payload_locked_documents_rels`. Menambah relasi `site` ke koleksi lama **tidak**
memerlukan kolom baru di tabel lock.

---

## 5. Perubahan kode CMS

### 5.1 Helper bersama

`apps/cms/src/utilities/activeSite.ts` sudah ada. Perluas:

- `getActiveSiteId(req)`
- `activeSiteFilter({ includeGlobal })`
- `defaultSiteId(req)` → cookie → fallback `main`

### 5.2 Per koleksi

- Tambah field `site` (relationship, sidebar).
- `admin.baseFilter = activeSiteFilter()`.
- `beforeValidate`: isi `site` dari cookie bila kosong.
- `afterChange/afterDelete`: kirim `site`/`siteId`/`hookUrl` ke `triggerCloudflareDeploy`.
- Ubah unique field menjadi index komposit di collection config.

### 5.3 Dashboard

`CustomDashboard.tsx`:

- Baca cookie aktif via `next/headers` (`cookies()`).
- Filter `articles`, `pages`, `landing-pages`, `deployments` dengan `site`.
- Tampilkan nama situs aktif di header.
- Quick links memakai `baseFilter` (otomatis).

### 5.4 Konten Beranda per site (Phase 3)

Pilihan:

**A. Koleksi baru `SiteSettings` (disarankan)**
- Field sama dengan global `SiteSettings`.
- Relasi `site` unique.
- Satu dokumen per site.
- Migrasi data global → dokumen `main`.
- Web membaca `SiteSettings` berdasarkan `site.id`.
- Global lama dihapus setelah verifikasi.

**B. Pindahkan ke `Sites`**
- Semua field beranda masuk grup `settings` di `Sites`.
- Tidak perlu koleksi baru, tapi migration tabel/array lebih besar.

Keputusan: **A**, karena lebih mudah di-rollback dan tidak mengubah struktur `Sites`.

---

## 6. Perubahan web (`apps/web-kala`)

### 6.1 Fetcher

Tambahkan parameter `siteId`:

- `fetchPayloadArticles(siteId)`
- `fetchPayloadServices(siteId)`
- `fetchPayloadTestimonials(siteId)`
- `fetchPayloadFAQs(siteId)`
- `fetchPayloadServiceAreas(siteId)`
- `fetchPayloadMidwives(siteId)`
- `fetchPayloadLandingPages(siteId)` (setelah LandingPages punya site)

Filter REST:

```
&where[site][equals]=<siteId>
```

### 6.2 Route

- `blog/[...slug]`, `blog/index`
- `layanan/[slug]`, `layanan/index`
- `area/[slug]`, `area/index`
- `bidan/[slug]`
- Halaman statis yang memakai data global

Semua `getStaticPaths` memakai `getSiteConfig()` lalu filter `site.id`.
Untuk site non-main, route yang tidak relevan sudah dipangkas oleh
`pruneNonMainRoutesIntegration`.

### 6.3 Sitemap & redirect

- Sitemap hanya memuat konten site aktif.
- Redirect per site sudah ada.
- `sitemap-date-resolver` perlu filter site.

### 6.4 Konten Beranda

- `index.astro`, `BaseLayout.astro`, `Navbar`, `Footer`, `JsonLd`
  membaca `SiteSettings` per site (Phase 3).
- Site non-main boleh tidak punya homepage; index minimal sudah ada.

---

## 7. Migration & backfill

### 7.1 Prasyarat

- Backup DB sebelum migration.
- Migration dibuat di **staging/local**, bukan ditulis tangan seluruhnya.
- Gunakan `payload migrate:create` dengan `DATABASE_URI` staging.
- Review SQL sebelum apply.

### 7.2 Urutan

1. Backup produksi (`pg_dump -Fc`).
2. Deploy kode schema (collections + migration).
3. Jalankan migration.
4. Backfill `site_id` ke `main`.
5. Verifikasi:
   ```sql
   SELECT count(*) FROM articles WHERE site_id IS NULL;   -- 0
   SELECT count(*) FROM services WHERE site_id IS NULL;   -- 0
   ...
   ```
6. Deploy web.
7. Smoke test.
8. Baru aktifkan site kedua.

### 7.3 Rollback

- Migration `down` mengembalikan kolom/index.
- Restore backup bila data korup.
- Web rollback ke deployment sebelumnya.

---

## 8. Fase eksekusi

### Phase 1 — Konten inti (3–4 hari) — **SELESAI**

- [x] Articles + versi
- [x] Services
- [x] Testimonials
- [x] FAQ
- [x] ServiceAreas
- [x] Midwives
- [x] Migration + backfill (`20261202_120000_scope_content_sites`)
- [x] `baseFilter` + default create
- [x] Web fetcher + route filter
- [x] Deploy hook per site untuk koleksi ini

**Catatan eksekusi:** migration sudah diterapkan ke produksi; backup
`backups/db/kala_cms_pre_site_scope_20261202_104255.dump`. CMS sudah di-rebuild.
Kode web ada di branch `feat/multi-site` (belum di-deploy).

**Acceptance:** pilih A → daftar artikel/layanan/testimoni/FAQ/area/bidan hanya A;
create baru masuk A; build A hanya memuat konten A.

### Phase 2 — Legacy landing pages (0,5–1 hari) — **SELESAI (kode & migration)**

- [x] LandingPages + versi (`site`, `_landing_pages_v.version_site_id`, unique `(site_id, slug)`, `baseFilter`, `beforeValidate`, deploy hook per site)
- [x] Migration + backfill (`20261202_130000_scope_landing_pages_site`) - **sudah diterapkan di produksi** (batch 9)
- [x] Web `fetchPayloadLandingPages(siteId)` + `sales/[slug].astro`
- [x] PageTemplates tetap global
- [x] BlockTemplates tetap global
- [x] HelpCenter tetap global

**Acceptance:** landing page legacy tidak tercampur antar site; template/builder
tetap bisa dipakai lintas site.

### Phase 3 — Konten Beranda per site (3–5 hari) — **SELESAI (kode & migration)**

- [x] Koleksi `SiteHomeSettings` (`site-home-settings`) per site + relasi `site` unique
- [x] Migration + backfill data global `site_settings` → `main` (`20261202_140000_add_site_home_settings`) - **sudah diterapkan di produksi** (batch 9, 1 dokumen `main`)
- [x] Web membaca per site (`payload.ts`, `index.astro`, `BaseLayout.astro`, `sales/[slug].astro`, `PromoBannerBlock`, `CoverageAreaBlock`, `sitemap-date-resolver.mjs`)
- [x] Global lama `SiteSettings` disembunyikan di admin (`hidden: () => true`), endpoint lama tetap aktif untuk transisi
- [x] Site non-main punya homepage opsional (jika ada Page `slug = home` yang terbit, `index.html` dipertahankan; jika tidak, redirect ke LP pertama)

**Acceptance:** hero/promo/banner A tidak muncul di B.

### Phase 4 — Dashboard (1 hari) — **SELESAI (kode)**

- [x] Statistik per site (baca cookie `kala_active_site_id`, filter `articles`, `pages`, `landing-pages`)
- [x] Nama situs aktif & link domain situs di header dashboard
- [x] Deploy terakhir per site (`deployments` difilter per site; status Cloudflare API khusus `main`/all)

**Acceptance:** dashboard A hanya menghitung A.

### Phase 5 — Pengamanan direct URL (1–2 hari, opsional) — **SELESAI (kode)**

- [x] Tolak akses/edit/hapus dokumen site lain saat site aktif berbeda (`scopedReadAccess` & `scopedMutationAccess`)
- [x] Khusus request admin (`req.user` + cookie `kala_active_site_id`), bukan API publik
- [x] Pesan error jelas (403 saat pindah site saat filter aktif; 403/404 pada akses/mutasi lintas site)

**Acceptance:** URL langsung ke dokumen B saat A aktif → 403/404.

**Total:** ±9–14 hari kerja.

---

## 9. Test plan

### 9.1 Admin

- [ ] Pilih A → semua list hanya A.
- [ ] Buka dokumen B via list → tidak muncul.
- [ ] Create artikel di A → `site = A`.
- [ ] Ganti ke B → list hanya B.
- [ ] Relasi (mis. artikel → penulis) tidak bocor lintas site.
- [ ] Dashboard A ≠ dashboard B.
- [ ] Publish A tidak membangun B.

### 9.2 Web

- [ ] Build `SITE_SLUG=main` hanya konten main.
- [ ] Build `SITE_SLUG=ads` hanya konten ads.
- [ ] Blog/layanan/area/bidan sesuai site.
- [ ] Sitemap tidak memuat site lain.
- [ ] Redirect per site.

### 9.3 Regresi

- [ ] Homepage main tetap normal.
- [ ] `/sales/promo-treatment` normal.
- [ ] `test:smoke` lulus.
- [ ] `check:landing-css`, `check:landing-links` lulus.

---

## 10. Risiko & mitigasi

| Risiko | Mitigasi |
|---|---|
| Migration mengunci tabel lama | Backup, jalankan di jam sepi, ukur durasi di staging |
| Unique index gagal karena duplikat | Cek duplikat sebelum migration |
| Data lama tidak ter-backfill | Query verifikasi `site_id IS NULL` |
| Web build gagal karena filter | Build staging per site |
| Konten Beranda hilang saat migrasi | Backup + verifikasi field per field |
| Dashboard error karena cookie | Fallback ke `main` |
| Direct URL bocor | Phase 5 access check |

---

## 11. Out of scope

- Integrasi chatbot.
- Multi-tenant SaaS.
- Per-site user roles (bisa menyusul).
- Perubahan pada `app.kalababyspa.online`.
- Meta CAPI (sudah di sistem luar).

---

## 12. Keputusan (2 Des 2026)

1. **PageTemplates, BlockTemplates, HelpCenter tetap global** (fundamental/builder).
2. **Testimonials.externalRef per site** → unique `(site_id, external_ref)`.
3. **Midwives.strNumber per site** → unique `(site_id, str_number)`.
4. **Konten Beranda per site** (koleksi `SiteSettings` baru).
5. **Phase 5** (blokir direct URL) dikerjakan setelah Phase 1–4 stabil.

Prinsip: **konten dan operasional per site; fundamental/builder global.**
