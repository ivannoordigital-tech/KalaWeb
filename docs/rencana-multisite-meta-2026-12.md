# Rencana Multi-Site + Koneksi Meta (Desember 2026)

**Status:** Phase 1–4 selesai di kode (schema, build per site, deploy per site, integrasi Meta). **Belum diterapkan ke produksi**; Phase 5–6 menunggu migration + site `ads` + tes Meta.
**Ruang lingkup:** `apps/cms` (Payload) + `apps/web-kala` (Astro) + Cloudflare Pages
**Bukan bagian dari rencana ini:** aplikasi chatbot (`chatbot AG`) — sistem terpisah 100%, tidak ada integrasi kode/DB

---

## 1. Ringkasan eksekutif

Tujuan:

1. Satu dashboard CMS untuk mengelola **beberapa domain** (multi-site, bukan SaaS).
2. Landing page iklan memakai **mekanisme Meta + CAPI yang sudah terbukti** di `app.kalababyspa.online`:
   - `external-tracker.js` (pixel + PageView beacon + dekorasi parameter CTA)
   - CTA menuju `/cta?divisi=...` (AdClick + kode + redirect WhatsApp)
3. Tidak mengubah situs utama yang sedang live sampai fitur terbukti.

Prinsip:

- **Satu codebase Astro**, satu CMS, banyak deployment.
- **Satu sumber kebenaran konten** di CMS.
- **Tidak menyentuh chatbot app.** KalaWeb hanya memanggil URL publik yang sudah ada.
- **Meta CAPI tetap di sistem luar** (`app.kalababyspa.online` + chatbot). KalaWeb tidak mengimplementasikan CAPI.

### 1.1 Keputusan yang sudah disepakati (2 Des 2026)

| No | Topik | Keputusan |
|---|---|---|
| 1 | Domain | Ditentukan menyusul; **domain harus bisa diganti dari CMS tanpa ubah kode**. Domain hosting di Cloudflare tetap langkah opsional/manual |
| 2 | `SiteSettings` | **Pengaturan operasional per site di `Sites`** (tracking, WhatsApp, SEO, deploy). Global `SiteSettings` dipertahankan sementara **hanya untuk konten beranda site `main`**, bukan fallback tracking/WA. Konversi penuh ke collection menyusul setelah halaman beranda dipindah ke `Pages` |
| 3 | Deploy hook | Hanya role **admin** (dan superadmin) yang boleh melihat/mengubah `deploy.hookUrl` |
| 4 | Analytics | **Setiap site punya GTM/GA4/pixel sendiri**; tidak ada yang diwarisi dari site lain |
| 5 | Consent | Ikuti rekomendasi: **`after-consent`** — tracker marketing baru dimuat setelah user setuju |

---

## 2. Kondisi saat ini

### 2.1 CMS

- Koleksi: `Pages`, `LandingPages`, `PageTemplates`, `Media`, `Redirects`, `Deployments`, dll.
- Global: `SiteSettings` (analytics, WhatsApp, homepage, banner).
- `Pages` belum punya pembeda site/domain.
- Deploy hook: satu URL (`CLOUDFLARE_DEPLOY_HOOK_URL`).
- `push: false` → setiap perubahan schema **wajib migration**.

### 2.2 Web

- Astro `output: 'static'`, `site` di `astro.config.mjs` di-hardcode `https://kalababyspa.com`.
- `getStaticPaths` mengambil semua halaman tanpa filter site.
- CSP di `public/_headers` **belum mengizinkan** `https://app.kalababyspa.online`, sehingga `external-tracker.js` akan diblokir.
- `tracker.js` saat ini **mengubah href** CTA `/cta` menjadi `wa.me` saat klik → memutus jalur Meta.
- `MobileStickyBar` dan `WhatsAppButton` langsung ke `wa.me`, bukan `/cta`.
- `AnalyticsScripts` memuat pixel sendiri; berpotensi dobel PageView jika `external-tracker.js` ditambahkan.

### 2.3 Temuan Meta (konteks)

- Dataset `1465457801784141` untuk `kalababyspa.com` berstatus **Review rejected**, kategori `Health & wellness condition` + `Health & wellness - other`.
- Event `Contact` **disuppress** di `kalababyspa.com`.
- Event yang sama **diterima** di `kalababyspa.online` dan `app.kalababyspa.online`.
- Pilihan kategori dikunci selama review ditolak; appeal lewat support/review baru, bukan dropdown.

Implikasi: multi-domain **bukan** cara menghindari restriksi. Fitur ini untuk kerapian operasional. Konversi Meta harus lewat jalur yang memang diterima (`/cta` + kode + CAPI di sistem luar), atau CTWA.

---

## 3. Keputusan arsitektur

| Keputusan | Pilihan |
|---|---|
| Model | Multi-site sederhana: koleksi `Sites` + relasi `site` pada konten |
| Build | Satu codebase, satu build per site (`SITE_SLUG`) |
| Hosting | Satu project Cloudflare Pages per site |
| CMS | Satu instance, satu admin, site switcher |
| Tracking | Per site: pixel, GTM, CTA base URL, external tracker URL |
| CAPI | Tetap di sistem luar; KalaWeb hanya memuat script & mengarahkan CTA |
| Chatbot | Tidak diintegrasikan; hanya kontrak URL publik |
| Domain | Setiap site punya pixel/dataset sendiri; jangan berbagi dataset yang sudah restricted |

---

## 4. Model data

### 4.1 Koleksi baru: `Sites`

Field minimum:

```
name              text, required
slug              text, unique, required (contoh: main, ads)
status            select: active | draft | archived
domains           array: { host, isPrimary }, required min 1
                    - host: kalababyspa.com / ads.kalababyspa.com / domain lain
                    - isPrimary: satu per site → dipakai canonical, sitemap, OG
                    - alias domain lama disimpan untuk redirect 301
brand             group: logo, logoIcon, primaryColor, accentColor
tracking          group:
                    mode             select: external-tracker | builtin | none
                    externalTrackerUrl  text (default: https://app.kalababyspa.online/assets/external-tracker.js)
                    tenantHint          text (opsional, untuk ?tenant=)
                    ctaBaseUrl          text (default: https://app.kalababyspa.online/cta)
                    ctaDivisi           text (default: iklan-utama)
                    metaPixelId         text (dataset khusus site ini)
                    metaPixelOwner      select: external-tracker | builtin
                    gtmId               text
                    ga4Id               text
                    clarityId           text
                    consentMode         select: always | after-consent
whatsapp          group: number, formatted, greeting
seo               group: titleSuffix, defaultDescription, robots (index/noindex), sitemapEnabled
deploy            group: hookUrl (field-level access: admin + superadmin), projectName
```

Catatan:

- `hookUrl` adalah secret → hanya role **admin** dan **superadmin** yang bisa membaca/mengubah.
- `ctaBaseUrl` dan `externalTrackerUrl` hanya string konfigurasi. **Tidak ada pemanggilan API internal chatbot.**
- `domains` bisa diubah kapan saja dari CMS. Perubahan domain memengaruhi canonical/sitemap/OG pada build berikutnya; penambahan domain ke Cloudflare Pages tetap langkah manual.

### 4.2 Perubahan koleksi yang ada

| Koleksi | Perubahan |
|---|---|
| `Pages` | tambah `site` (relationship ke `Sites`, required). Slug unik per site |
| `LandingPages` | tambah `site` (opsional; untuk kompatibilitas) |
| `Redirects` | tambah `site` (required) |
| `Deployments` | tambah `site` (required) |
| `Media` | tambah `site` (opsional; media bisa shared) |
| `PageTemplates` | tetap global (template lintas site) |
| `SiteSettings` | **sementara tetap global**, hanya sebagai sumber konten beranda `main`. Pengaturan operasional per site ada di `Sites`. Konversi ke collection dilakukan setelah homepage dipindah ke `Pages` |

### 4.3 Migration

Karena `push: false`:

1. Buat tabel/kolom baru lewat migration Payload.
2. Insert satu baris `Sites` default:
   - slug `main`, domain primer `kalababyspa.com`, pixel `1465457801784141`, mode `builtin`.
3. Backfill seluruh `Pages`, `Redirects`, `Deployments` lama ke `site = main`.
4. `SiteSettings` global **tidak diubah** pada Phase 1. Pengaturan operasional per site sudah ada di `Sites`; web akan membacanya di Phase 2.
5. Unique index: `Pages(site_id, slug)`.
6. `site` dibuat optional di schema + hook default `main`, agar seed/API lama tetap kompatibel. Setelah Phase 2 stabil, dapat dijadikan required.

---

## 5. Build & deploy

### 5.1 Satu codebase, banyak deployment

Tambahkan env:

```
SITE_SLUG=main
PUBLIC_SITE_URL=https://kalababyspa.com   # fallback saja
```

**Domain diambil dari CMS, bukan dari env.** Saat build:

```ts
const site = await fetchSiteBySlug(import.meta.env.SITE_SLUG || 'main')
const primary = site.domains.find((d) => d.isPrimary)
const baseUrl = `https://${primary.host}`
```

`astro.config.mjs`:

```js
site: process.env.PUBLIC_SITE_URL || 'https://kalababyspa.com'
```

Catatan: `PUBLIC_SITE_URL` hanya dipakai sebagai nilai awal/fallback. Untuk canonical, sitemap, dan OG, sumbernya `site.primaryDomain` agar **ganti domain cukup di CMS + rebuild**, tanpa ubah env.

`getStaticPaths`:

```ts
const site = await fetchSiteBySlug(import.meta.env.SITE_SLUG || 'main')
const pages = await fetchPayloadPages({ site: site.slug })
```

### 5.1.1 Prosedur ganti domain

1. Ubah `Sites.domains` di CMS (tandai `isPrimary` baru, simpan domain lama sebagai alias).
2. Tambahkan domain baru sebagai custom domain di project Cloudflare Pages.
3. Build ulang site tersebut.
4. Tambahkan redirect 301 dari domain lama ke domain baru (Cloudflare Redirect Rule atau `Redirects` CMS).
5. Verifikasi canonical, sitemap, dan OG memakai domain baru.

Tidak ada perubahan kode.

### 5.2 Cloudflare Pages

| Project | Domain | Build env |
|---|---|---|
| `web-kala` | `kalababyspa.com` | `SITE_SLUG=main` |
| `web-kala-ads` | domain site kedua (contoh: `ads.kalababyspa.com`, ditentukan menyusul) | `SITE_SLUG=ads` |

`PUBLIC_SITE_URL` opsional (fallback). Domain sebenarnya dibaca dari `Sites.domains` di CMS saat build.

Build command sama: `npm run build --workspace=web-kala`.
Output: `apps/web-kala/dist`.

### 5.3 Deploy hook per site

`triggerDeployHook` saat ini memakai satu env. Ubah menjadi:

```ts
triggerCloudflareDeploy({ resource, action, slug, site })
```

Sumber hook:

1. `Sites.deploy.hookUrl` (prioritas, akses terbatas), atau
2. env `CLOUDFLARE_DEPLOY_HOOK_URL_<SLUG>`.

Aturan:

- Publish halaman site `ads` → hanya hook `ads`.
- Publish perubahan global/template → kedua hook (opsional, manual).
- Debounce tetap 60 detik per site.

### 5.4 SEO per site

- Sitemap hanya untuk site `seo.sitemapEnabled = true`.
- Site iklan: `robots = noindex`.
- Canonical memakai `site.primaryDomain` + path (bukan env).
- `robots.txt` per build, mengikuti `site.seo.robots`.
- `_redirects` per site: redirect CMS difilter `site`.
- Alias domain lama otomatis masuk daftar redirect 301 (lihat §5.1.1).

---

## 6. Koneksi Meta + CAPI (inti)

### 6.1 Rantai yang benar

```
IKLAN
  → landing page (KalaWeb)
      ├─ <script src="{externalTrackerUrl}" defer>
      ├─ CTA <a href="{ctaBaseUrl}?divisi={ctaDivisi}">
      └─ (opsional) dataLayer untuk GTM
  → external-tracker.js
      ├─ Meta Pixel PageView (eventID)
      ├─ POST {app}/api/tracking/pageview (eventID sama) → CAPI PageView
      └─ tempel fbclid/fbp/fbc/utm/landing_url ke link /cta
  → /cta
      ├─ buat AdClick + kode 2 karakter
      ├─ Meta Pixel AddToCart (eventID = kode)
      └─ redirect WhatsApp: "Promo[kode] ..."
  → bot WhatsApp (sistem luar)
      ├─ baca [kode]
      ├─ cocokkan AdClick
      └─ kirim CAPI Contact/Purchase
```

### 6.2 Pembagian tanggung jawab

| Komponen | Pemilik | Peran |
|---|---|---|
| Landing page | KalaWeb | Render konten, muat script, arahkan CTA |
| `external-tracker.js` | app.kalababyspa.online | Pixel, beacon, dekorasi parameter |
| `/cta` | app.kalababyspa.online | AdClick, kode, redirect WhatsApp |
| CAPI | app + chatbot | PageView + Contact/Purchase |
| Chatbot | sistem terpisah | Cocokkan kode, kirim CAPI |

KalaWeb **tidak** memanggil API internal chatbot, tidak membaca DB chatbot, tidak mengirim CAPI sendiri.

### 6.3 Perubahan di KalaWeb

1. **CSP** (`_headers`): tambah `https://app.kalababyspa.online` ke `script-src` dan `connect-src`.
2. **BaseLayout**: jika `site.tracking.mode = external-tracker`, render:
   ```html
   <script src="{externalTrackerUrl}" defer></script>
   ```
   dengan `?tenant=` bila `tenantHint` diisi.
3. **Pixel ownership**:
   - `metaPixelOwner = external-tracker` → `AnalyticsScripts` **tidak** memuat Meta Pixel/PageView.
   - `metaPixelOwner = builtin` → perilaku sekarang.
   - Pastikan hanya satu PageView.
4. **CTA mode**:
   - `WhatsAppButton` dan `MobileStickyBar` menerima prop `hrefMode: 'cta' | 'wa'`.
   - Untuk LP iklan: `hrefMode = 'cta'`, URL `{ctaBaseUrl}?divisi={ctaDivisi}` (+ `ref` opsional).
   - Sticky bar mobile **wajib** mode `cta`; jangan `wa.me`.
5. **tracker.js**:
   - Hapus penggantian `href` untuk link `/cta`.
   - Hapus `fbq('track','Contact')` (biar CAPI dari bot).
   - `dataLayer` tetap boleh, tapi hanya jika GTM aktif.
6. **Render token CTA (opsional)**: `HtmlBlock` mengganti `{{CTA_BASE}}` dengan `site.ctaBaseUrl`, agar template HTML bisa dipakai lintas site.
7. **Per-site analytics**: `AnalyticsScripts` **hanya** membaca config dari site yang sedang dibangun (`Sites` + `SiteSettings` site tersebut). Tidak ada fallback ke site lain. Site tanpa GTM/GA4 tidak memuat script tersebut.
8. **Consent (`after-consent`)**:
   - Banner tampil sebelum script marketing.
   - `external-tracker.js` **baru dimuat setelah user klik "Setuju"**.
   - Jika menolak: pixel/beacon tidak dimuat; CTA `/cta` tetap berfungsi (pihak luar tetap menembak event di domainnya — di luar kendali KalaWeb, catat sebagai batasan).

### 6.4 Konfigurasi per site (contoh)

Site `main`:

```
mode: builtin
metaPixelId: 1465457801784141
metaPixelOwner: builtin
ctaBaseUrl: https://app.kalababyspa.online/cta
ctaDivisi: iklan-utama
consentMode: after-consent
```

Site `ads` (setelah lolos pre-flight):

```
mode: external-tracker
externalTrackerUrl: https://app.kalababyspa.online/assets/external-tracker.js
tenantHint: <slug tenant, jika ada>
ctaBaseUrl: https://app.kalababyspa.online/cta
ctaDivisi: iklan-ads
metaPixelId: <dataset baru>
metaPixelOwner: external-tracker
consentMode: after-consent
```

### 6.5 Pre-flight Meta (gate wajib)

Sebelum membangun site `ads` penuh:

1. Buat 1 halaman bersih di `ads.kalababyspa.com`.
2. Buat pixel/dataset baru (jangan pakai dataset `1465457801784141`).
3. Publish, buka di browser.
4. Cek:
   - Console tidak ada "restricted event ... suppressed".
   - Network: `/api/tracking/pageview` 200, `_fbp`/`_fbc` ada.
   - CTA membawa `fbp`, `fbc`, `landing_url`.
   - WhatsApp menerima `Promo[xx]`.
   - Meta Test Events: PageView (browser + server, dedup), Contact dari bot.
5. Jika Contact tetap disuppress → **stop**. Jangan bangun site ads. Gunakan CTWA (di luar scope KalaWeb).
6. Jika lolos → lanjut Phase 6.

Catatan: `ads.kalababyspa.com` masih subdomain. Kemungkinan restriksi diwarisi. Karena itu gate ini wajib, bukan opsional.

---

## 7. Fase implementasi

### Phase 0 — Finalisasi keputusan (0,5 hari)

- [x] Model multi-site, bukan SaaS
- [x] `SiteSettings` per site (tanpa fallback global)
- [x] Deploy hook hanya admin/superadmin
- [x] Analytics per site
- [x] Consent `after-consent`
- [ ] Nama/domain site kedua (ditentukan menyusul; desain harus mendukung ganti domain)

**Acceptance:** keputusan §1.1 disetujui; tidak ada item arsitektur yang menggantung.

### Phase 1 — Schema multi-site (2–3 hari) — **selesai di kode**

- [x] `Sites.ts` dengan `domains` array + `isPrimary`.
- [x] `site` di `Pages`, `Redirects`, `Deployments`, `Media`.
- [x] Migration `20261202_000000_add_multi_site` + backfill `main`.
- [x] Unique index `(site_id, slug)`.
- [x] `deploy.hookUrl` hanya `superadmin`/`operator`.
- [x] Regenerate `payload-types.ts`.
- [ ] Filter/site switcher khusus di admin (Phase 1b).
- [x] `tsc --noEmit` lulus.
- [ ] Migration dijalankan di staging.

**Acceptance:**

- Admin bisa membuat halaman untuk site tertentu.
- Halaman lama tetap tampil, ter-assign ke `main`.
- Pengaturan situs utama (homepage, banner, analytics, WA) identik setelah migrasi.
- Tidak ada error migration di staging.
- Role non-admin tidak bisa melihat `deploy.hookUrl`.

### Phase 2 — Build per site (2 hari) — **selesai di kode**

- [x] `src/lib/site.ts` — konfigurasi site dari CMS + fallback main transisi.
- [x] `astro.config.mjs` membaca site dari CMS (`SITE_SLUG`), `site` URL, sitemap kondisional.
- [x] `payload.ts` — filter `Pages`, `LandingPages`, `Homepage`, `Redirects` per site.
- [x] `[slug].astro` + `sales/[slug].astro` — filter site, canonical/OG dari `site.baseUrl`.
- [x] `SEO.astro` + `BaseLayout.astro` — nama/URL/robots/analytics per site.
- [x] `AnalyticsScripts` — `skipMetaPixel` untuk external-tracker.
- [x] `external-tracker.js` dimuat per site, dengan consent gate `after-consent`.
- [x] `tracker.js` tidak dimuat saat mode `external-tracker`.
- [x] `robots.txt` dinamis per site (endpoint).
- [x] `_headers` CSP mengizinkan `app.kalababyspa.online`.
- [x] Build `main` lulus (fallback pre-migration).
- [ ] Build `ads` penuh (menunggu site `ads` ada di CMS).
- [x] Pruning route non-main (blog/layanan/area) — Phase 2b.
- [x] Index minimal untuk site non-main (redirect ke landing pertama).

**Acceptance:**

- Build `main` identik dengan produksi sekarang (regression test).
- Build `ads` hanya berisi halaman `ads`.
- Tidak ada link silang antar site.
- Ganti domain di CMS + rebuild mengubah canonical/sitemap tanpa ubah kode.

**Phase 2b (selesai):** build non-main tetap menghasilkan route lain, lalu
`pruneNonMainRoutesIntegration` di `astro.config.mjs` menghapusnya sebelum upload:
`area`, `bidan`, `blog`, `layanan`, `preview`, `tentang-kami`, `tim-bidan`,
`segera-hadir`, `syarat-ketentuan`, `rss.xml`, `sitemap*`, `llms.txt`, `404.html`.
`index.html` diganti menjadi redirect ke landing page pertama milik site tersebut
(atau halaman "belum tersedia"). `kebijakan-privasi` tetap dipertahankan karena
ditautkan dari banner consent.

### Phase 3 — Deploy per site (1 hari) — **selesai di kode**

- [x] `triggerCloudflareDeploy` menerima `site`, `siteId`, `hookUrl`, `baseUrl`, `projectName`.
- [x] Hook URL: `Sites.deploy.hookUrl` → env `CLOUDFLARE_DEPLOY_HOOK_URL_<SLUG>` → default.
- [x] Debounce per site (map), bukan global.
- [x] `Deployments` mencatat relasi `site`.
- [x] Alert Telegram menyertakan nama site.
- [x] Publish/unpublish/delete `Pages` dan `Redirects` memakai hook site masing-masing.
- [ ] Project Cloudflare Pages kedua (manual, opsional saat akan live).
- [ ] Env `CLOUDFLARE_DEPLOY_HOOK_URL_ADS` atau `Sites.deploy.hookUrl` diisi.

**Acceptance:**

- Publish halaman `ads` hanya membangun `web-kala-ads`.
- Publish halaman `main` tidak membangun `ads`.
- Rollback per site bisa dilakukan.

**Catatan:** status real-time Cloudflare API (`currentDeployStatus`) masih khusus site utama.
Site lain memakai estimasi agar status dua project tidak tercampur.

### Phase 4 — Integrasi Meta (2–3 hari) — **selesai di kode**

- [x] CSP: izinkan `app.kalababyspa.online` (`script-src` + `connect-src`).
- [x] Render `external-tracker.js` per site (dengan `?tenant=` opsional).
- [x] `metaPixelOwner` → `skipMetaPixel` (hindari double PageView).
- [x] `hrefMode` CTA di `WhatsAppButton` + `MobileStickyBar`.
- [x] Hapus rewrite `href` `/cta` dan `fbq('track','Contact')` dari `tracker.js`.
- [ ] Token `{{CTA_BASE}}` di HtmlBlock (opsional, belum).
- [x] Per-site analytics resolution (tanpa fallback antar site).
- [x] Consent gate: `external-tracker.js` dimuat setelah "Setuju".
- [x] Semua CTA LP (HTML block, tombol native, sticky bar) menuju `/cta`.

**Acceptance:**

- CTA tidak pernah menjadi `wa.me` saat JS aktif.
- `external-tracker.js` termuat, tanpa CSP violation.
- Hanya satu PageView.
- Event `Contact` tidak dikirim dari landing page.
- Link CTA membawa `fbp/fbc/landing_url`.
- WhatsApp menerima `Promo[xx]`.
- Pixel/beacon tidak dimuat sebelum consent.
- Ganti domain di CMS tidak memerlukan perubahan kode.

### Phase 5 — Pre-flight Meta (1 hari + waktu review)

- Satu halaman bersih + pixel baru.
- Test matrix di §8.
- Keputusan go/no-go.

**Acceptance:** event konversi diterima Meta, atau keputusan resmi untuk CTWA.

### Phase 6 — Rollout & dokumentasi (1 hari)

- Publish site `ads`.
- Update pedoman landing page & runbook.
- Dokumentasikan prosedur ganti domain (§5.1.1).
- Smoke test CI untuk dua site.
- Backup & monitoring.

**Acceptance:** site `ads` live, tracking tervalidasi, dokumentasi diperbarui.

**Total:** ±9–10 hari kerja, di luar waktu tunggu Meta.

---

## 8. Test plan

### 8.1 Multi-site

- [ ] Admin: site switcher, filter list, create page per site.
- [ ] Slug sama boleh di site berbeda.
- [ ] Build `main` tidak berubah (diff HTML kunci).
- [ ] Build `ads` tidak memuat halaman `main`.
- [ ] Sitemap/robots/canonical sesuai domain.
- [ ] Publish memicu hook yang benar.

### 8.2 Tracking / Meta

- [ ] `external-tracker.js` 200, tanpa CSP error.
- [ ] `window._kala_pixel_initialized = true`.
- [ ] Hanya satu PageView.
- [ ] `POST /api/tracking/pageview` 200 dengan `eventID` sama.
- [ ] `_fbp` dan `_fbc` ada.
- [ ] Klik CTA: URL `/cta` membawa `fbp`, `fbc`, `utm_*`, `landing_url`.
- [ ] `/cta` membuat AdClick (cek di sistem luar).
- [ ] WhatsApp menerima `Promo[xx]`.
- [ ] Meta Test Events: PageView dedup, Contact diterima.
- [ ] Console bersih dari "restricted event".
- [ ] Tidak ada `wa.me` yang dieksekusi saat JS aktif.

### 8.3 Regresi

- [ ] Halaman utama, blog, layanan, area tetap normal.
- [ ] Consent banner tetap berfungsi.
- [ ] Sticky bar mobile tetap muncul setelah scroll.
- [ ] Tidak ada overflow 375/768/1440.
- [ ] `check:landing-css`, `check:landing-links`, `test:smoke` lulus.

---

## 9. Risiko & mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Subdomain ads tetap kena restriksi Meta | Tracking konversi gagal | Pre-flight gate; fallback CTWA |
| Build dobel / limit Cloudflare | Deploy gagal | Hook per site; pantau build minutes |
| Double PageView | Data kotor | `metaPixelOwner` eksplisit + test |
| CSP memblokir tracker | Beacon/pixel mati | Update CSP + test console |
| Deploy hook secret di DB | Kebocoran | Field-level access; alternatif env |
| CMS down | Semua site gagal build | Backup, monitoring, build fallback |
| Konten tercecer antar site | Salah tayang | `site` required + filter + test |
| `ref` tidak dibaca `/cta` | Atribusi per section hilang | Gunakan `divisi` per section; `ref` untuk analytics internal |

---

## 10. Rollback

- Schema: migration reversible; `site` nullable saat transisi.
- Build: rollback deployment Cloudflare per project.
- Tracking: jika bermasalah, set `metaPixelOwner = builtin` dan `hrefMode = wa` sementara (tanpa mengubah konten).
- Site ads: unpublish halaman + hapus custom domain bila perlu.

---

## 11. Out of scope

- SaaS multi-tenant, billing, isolasi klien.
- Integrasi kode/DB dengan chatbot app.
- Implementasi CAPI di KalaWeb.
- Setup CTWA di Meta Ads.
- Perubahan pada `app.kalababyspa.online` atau `/cta`.
- Appeal kategori Meta (dilakukan manual di Events Manager/Support).

---

## 12. Keputusan & sisa pertanyaan

Sudah diputuskan (2 Des 2026):

1. Domain ditentukan menyusul; CMS harus mendukung **ganti domain tanpa ubah kode**.
2. `SiteSettings` **langsung per site**, tanpa fallback global.
3. `deploy.hookUrl` hanya untuk role **admin** + superadmin.
4. Setiap site punya **GTM/GA4/pixel sendiri**.
5. Consent memakai **`after-consent`** (rekomendasi).

Sisa pertanyaan (bisa dijawab saat Phase 5):

1. Nama/domain site kedua.
2. Apakah perlu `divisi` berbeda per section (promo/layanan/final), atau cukup satu per site.
3. Apakah site ads butuh halaman homepage sendiri atau langsung landing page.

---

## 13. Catatan implementasi Phase 1

### File yang ditambahkan/diubah

| File | Perubahan |
|---|---|
| `apps/cms/src/collections/Sites.ts` | Koleksi `Sites`: domain, tracking, WhatsApp, SEO, deploy, brand |
| `apps/cms/src/collections/Pages.ts` | `site` di sidebar, hook default `main`, unique slug per site, kolom list |
| `apps/cms/src/collections/Redirects.ts` | relasi `site` (opsional) |
| `apps/cms/src/collections/Deployments.ts` | relasi `site` (opsional) |
| `apps/cms/src/collections/Media.ts` | relasi `site` (opsional) |
| `apps/cms/src/payload.config.ts` | registrasi `Sites` |
| `apps/cms/src/migrations/20261202_000000_add_multi_site.ts` | DDL + backfill `main` |
| `apps/cms/src/migrations/index.ts` | registrasi migration |
| `apps/cms/src/payload-types.ts` | regenerate types |

### Cara menerapkan

Lokal/staging (butuh `DATABASE_URI`):

```bash
cd apps/cms
npx cross-env NODE_OPTIONS=--no-deprecation payload migrate
```

Produksi (Docker, auto-migration saat start):

```bash
ssh klinik-server-baru
cd /opt/kalaweb && git pull --ff-only origin main
cd apps/cms && docker compose up -d --build cms
```

### Verifikasi setelah migration

```sql
SELECT id, slug, status FROM sites;
SELECT count(*) FROM pages WHERE site_id IS NULL;   -- harus 0
SELECT count(*) FROM _pages_v WHERE version_site_id IS NULL; -- harus 0
```

Lalu di admin:

- Buka `Situs & Domain` → pastikan ada `main` dengan domain `kalababyspa.com`.
- Buka `Semua Halaman` → pastikan semua halaman punya kolom Situs = `main`.
- Coba buat halaman baru tanpa memilih situs → harus otomatis masuk `main`.

### Batasan Phase 1

- Web Astro **belum** membaca `Sites`; masih memakai `SiteSettings` global. Ini akan diubah di Phase 2.
- Jangan membangun site `ads` sebelum Phase 2 selesai, karena pengaturan tracking/WA masih global.
- Site switcher khusus belum ada; untuk sementara gunakan filter relationship `Situs` di list view.

---

## 14. Catatan implementasi Phase 2

### File yang ditambahkan/diubah

| File | Perubahan |
|---|---|
| `apps/web-kala/src/lib/site.ts` | `getSiteConfig()`, `getAnalyticsFromSite()`, fallback main transisi |
| `apps/web-kala/src/lib/payload.ts` | filter `site` untuk pages, landing pages, homepage, redirects |
| `apps/web-kala/astro.config.mjs` | `site` dari CMS, sitemap kondisional, redirect per site |
| `apps/web-kala/src/pages/[slug].astro` | filter site, canonical/OG dari site |
| `apps/web-kala/src/pages/sales/[slug].astro` | filter site, OG tags, external tracker, skip pixel, tracker kondisional |
| `apps/web-kala/src/pages/index.astro` | homepage per site + canonical |
| `apps/web-kala/src/components/SEO.astro` | `site` prop (nama/URL/suffix) |
| `apps/web-kala/src/layouts/BaseLayout.astro` | site config, analytics per site, consent gate |
| `apps/web-kala/src/components/AnalyticsScripts.astro` | `skipMetaPixel` |
| `apps/web-kala/src/components/ConsentBanner.astro` | event `kala:consent-granted` |
| `apps/web-kala/src/pages/robots.txt.ts` | robots per site |
| `apps/web-kala/public/robots.txt` | dihapus (diganti endpoint) |
| `apps/web-kala/public/_headers` | CSP `app.kalababyspa.online` |

### Env per project Cloudflare Pages

Project `web-kala` (main):

```
SITE_SLUG=main
PAYLOAD_URL=https://admin.kalababyspa.com
ALLOW_FALLBACK=false
```

Project `web-kala-ads` (site kedua):

```
SITE_SLUG=ads
PAYLOAD_URL=https://admin.kalababyspa.com
ALLOW_FALLBACK=false
```

Domain dan robots dibaca dari CMS; `PUBLIC_SITE_URL` hanya fallback.

### Batasan Phase 2

- Route non-main (blog, layanan, area, bidan, tentang-kami) masih ikut ter-build.
  Ini harus dibereskan di Phase 2b sebelum domain iklan dipublikasikan.
- Homepage non-main masih memakai konten beranda statis.
- `tracker.js` untuk site main masih mengubah `/cta` menjadi `wa.me`
  (perilaku lama). Perbaikan ada di Phase 4.

---

## 15. Catatan implementasi Phase 3

### File yang diubah

| File | Perubahan |
|---|---|
| `apps/cms/src/utilities/triggerDeployHook.ts` | opsi per site, hook resolution, debounce per site, record `site`, alert site |
| `apps/cms/src/collections/Pages.ts` | resolve `Sites.deploy` saat publish/unpublish/delete |
| `apps/cms/src/collections/Redirects.ts` | resolve `Sites.deploy` saat redirect berubah |

### Urutan resolusi hook

1. `Sites.deploy.hookUrl` (dari dokumen site)
2. env `CLOUDFLARE_DEPLOY_HOOK_URL_<SLUG>` (contoh: `_ADS`)
3. env `CLOUDFLARE_DEPLOY_HOOK_URL` (fallback main)

### Yang masih manual

- Membuat project Cloudflare Pages `web-kala-ads`.
- Menambahkan custom domain ke project tersebut.
- Mengisi `Sites.deploy.hookUrl` atau env `CLOUDFLARE_DEPLOY_HOOK_URL_ADS`.
- Status real-time dashboard masih untuk site utama.

---

## 16. Catatan implementasi Phase 4

### Perubahan

| File | Perubahan |
|---|---|
| `apps/web-kala/src/scripts/tracker.js` | tidak lagi mengubah `/cta`; tidak lagi mengirim `fbq Contact` |
| `apps/web-kala/src/components/WhatsAppButton.astro` | `hrefMode`, `ctaUrl`, `ctaDivisi` |
| `apps/web-kala/src/components/MobileStickyBar.astro` | meneruskan mode CTA |
| `apps/web-kala/src/pages/sales/[slug].astro` | CTA native & sticky bar ke `/cta`, external tracker, OG, consent |
| `apps/web-kala/src/layouts/BaseLayout.astro` | external tracker + consent + skip pixel |
| `apps/web-kala/src/components/AnalyticsScripts.astro` | `skipMetaPixel` |

### Perilaku akhir

- CTA HTML di CMS (`app.kalababyspa.online/cta?...`) tetap utuh.
- CTA native dan sticky bar sekarang juga ke `/cta`.
- `tracker.js` hanya menangani dataLayer/Clarity untuk tombol dari halaman biasa.
- Site `external-tracker` memuat `external-tracker.js` setelah consent; script itu
  menempelkan `fbclid/fbp/fbc/utm/landing_url` ke link `/cta`.
- Site `external-tracker` tidak memuat Meta Pixel dari `AnalyticsScripts`.

### Yang belum

- `/cta` masih mengabaikan parameter `ref` (hanya `divisi` yang dibaca).
  Atribusi per section sebaiknya memakai `divisi` berbeda.
- Consent baru menggating `external-tracker.js`; GTM/pixel builtin pada site
  `main` belum digating.

---

## 17. Status produksi CMS (2 Des 2026)

### Yang sudah diterapkan

- Migration `20261202_000000_add_multi_site` **sudah dijalankan** di database produksi.
- Backup sebelum migration:
  `backups/db/kala_cms_pre_multisite_20261202_092811.dump` (2.8 MB, format `-Fc`).
- Migration dicatat di `payload_migrations` (batch 7).
- Tabel `sites` + `sites_domains` dibuat.
- Seluruh 8 halaman dan 42 versi halaman sudah ter-assign ke site `main`.
- Site `main` (ID 1) aktif dengan domain `kalababyspa.com`.
- Site `ads` (ID 2) dibuat sebagai **draft**:
  - domain placeholder `ads.kalababyspa.com`
  - mode `external-tracker`
  - `ctaDivisi = iklan-ads`
  - robots `noindex`, sitemap off
  - pixel masih kosong (menunggu dataset baru)
  - project Cloudflare `web-kala-ads` (belum dibuat)
- API produksi diverifikasi:
  - `GET /api/sites` → 200
  - `GET /api/pages?depth=1` → setiap halaman punya `site: main`
  - `GET /api/globals/site-settings` → 200

### Catatan teknis migration

Image CMS standalone tidak menyertakan CLI Payload, jadi SQL migration dijalankan
manual lewat `psql` dalam satu transaksi. Setelah itu:
- owner tabel/sequence/enum dipindahkan ke `kala_cms_user`
- baris `payload_migrations` ditambahkan

Jika database baru dibuat dari nol, jalankan migration normal (`payload migrate`)
agar ownership otomatis benar.

### Status kode web

Perubahan web (Phase 2–4) berada di branch **`feat/multi-site`**, belum di-merge
ke `main` dan belum di-deploy ke Cloudflare Pages. Ini disengaja agar situs utama
tidak berubah sebelum diuji.

### Langkah berikutnya (menuju Cloudflare)

1. Buat dataset/pixel Meta baru untuk site `ads`.
2. Isi `Sites.ads.tracking.metaPixelId` dengan pixel baru.
3. Tentukan domain final (ganti placeholder bila perlu).
4. Buat project Cloudflare Pages `web-kala-ads` dari branch `feat/multi-site`.
5. Env project: `SITE_SLUG=ads`, `PAYLOAD_URL`, `ALLOW_FALLBACK=false`.
6. Tambahkan custom domain ke project.
7. Isi `Sites.ads.deploy.hookUrl` dengan deploy hook project baru.
8. Ubah status site `ads` menjadi `active`.
9. Build + tes Meta Test Events.
