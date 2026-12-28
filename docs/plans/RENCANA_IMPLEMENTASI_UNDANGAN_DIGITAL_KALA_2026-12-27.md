# Rencana Implementasi — Undangan Digital Kala

| Item | Nilai |
|---|---|
| Dokumen | Rencana implementasi teknis bertahap (turunan PRD v1.1) |
| Versi | 1.0 — draft untuk persetujuan (belum ada implementasi kode) |
| Tanggal | 2026-12-27 |
| Acuan produk | `docs/plans/PRD_UNDANGAN_DIGITAL_KALA_2026-12-27.md` (v1.1) |
| Acuan keamanan | `docs/audits/AUDIT_WEDDINGPRESS_V3.0.10_2026-12-27.md` (pembanding pola yang dihindari) |
| Laporan Fase 0 | `docs/plans/FASE0_VERIFIKASI_UNDANGAN_2026-12-27.md` (selesai, read-only) |
| Target repo | `D:\Jobs\KalaWeb` (`apps/web-kala` + `apps/cms`) |
| Status | Menunggu persetujuan manusia sebelum Fase 1; Fase 0 bersifat verifikasi read-only |

> **Aturan eksekusi:** kerjakan **satu fase per persetujuan** (atau beberapa fase bila disetujui eksplisit). Jangan mulai Fase 1 sebelum hasil Fase 0 dan keputusan yang masih terbuka disetujui. Jangan menyalin kode/lisensi WeddingPress. Jangan menyentuh `wa-clinic-bot`/WAHA.

---

## 1. Ringkasan rencana

| Fase | Fokus | Hasil utama | Gate keluar |
|---|---|---|---|
| **Fase 0** | Verifikasi lanjutan read-only | Laporan fakta produksi (deploy, R2, Cloudflare, VPS, backup, desain, legal) + keputusan teknis final | Pengguna menyetujui laporan & rencana final |
| **Fase 1** | Fondasi data, akses, token & admin | 3 koleksi inti + audit log, migrasi, role `superadmin`/`operator`, pembuatan/regenerate link edit tampil sekali, validasi slug/tanggal | Test role/slug/token/tanggal lulus; admin berwenang bisa membuat undangan & menyalin link sekali |
| **Fase 2** | Halaman publik SSR + personalisasi tamu | Route `/undangan/[...slug]` SSR, `InvitationLayout`, sapaan dari URL, OG WhatsApp, `noindex`, header/CSP, 404/410 | HTML SSR & header benar; tidak ada tracker/`BaseLayout`; draft 404; tombstone 410 |
| **Fase 3** | Editor pelanggan, token fragmen, media | `/undangan/edit#<token>`, `EditorLayout`, form, preview, publish, link tamu, upload/ganti/hapus foto + `sharp` + varian + CDN, invalidasi cache | Editor berfungsi di HP; token tidak di path/query/log; EXIF hilang & varian terhapus |
| **Fase 4** | RSVP publik, persetujuan, rekap & hapus | Form RSVP + checkbox persetujuan, daftar publik, anti-spam/rate limit, rekap & hard delete di editor, kebijakan privasi | RSVP tervalidasi & persetujuan tercatat; hard delete menghilangkan data dari publik; spam tertahan |
| **Fase 5** | Purge otomatis, backup/log, analytics, QA rilis | Cron VPS/systemd, tombstone, hapus media/CDN, counter agregat, backup/log ≤30 hari, runbook & uji adversarial | Seluruh acceptance criteria PRD §13 lulus |

**Dependensi:** Fase 1 → 2 → 3 → 4 → 5. FR-E8 (rekap & hapus RSVP) dikerjakan di **Fase 4**, bukan Fase 3. Counter/analytics final dan kebijakan backup/log ditutup di Fase 5, tetapi keputusan teknisnya sudah harus jelas di Fase 0.

---

## 2. Baseline repo & hal yang belum terverifikasi

### 2.1 Fakta terverifikasi (read-only, dari kode)

| Area | Fakta | Sumber |
|---|---|---|
| Frontend | Astro `^5.4.0`, `output: 'static'`, adapter `@astrojs/cloudflare` (`imageService: 'compile'`), multi-site via `SITE_SLUG`, build memanggil CMS | `apps/web-kala/astro.config.mjs:181-184`, `apps/web-kala/package.json` |
| Deploy frontend | `wrangler.jsonc`: `name: kalaweb`, `main: ./dist/_worker.js/index.js`, `assets.directory: ./dist`, binding `ASSETS`, `keep_vars: true`, `nodejs_compat` | `apps/web-kala/wrangler.jsonc` |
| SSR yang sudah ada | `editor-view/[slug].astro`, `editor-view/sales/[slug].astro`, `api/preview-health.ts` memakai `export const prerender = false`; runtime env dibaca via `Astro.locals.runtime.env` fallback `import.meta.env`; komentar menyatakan `_headers` tidak berlaku untuk SSR | `apps/web-kala/src/pages/**` |
| CMS | Payload `3.91.0`, Next `15.4.11`, `@payloadcms/db-postgres`, `sharp ^0.34.5`, `@payloadcms/storage-s3`; `serverURL` dari `NEXT_PUBLIC_SERVER_URL` default `https://admin.kalababyspa.com`; `cors`/`csrf` ke domain utama | `apps/cms/package.json`, `apps/cms/src/payload.config.ts` |
| Media | `Media` slug `media`, `staticDir: ../../public/media`, `mimeTypes: image/* + application/pdf`, WebP, `imageSizes`: `thumbnail` 400×300 dan `hero` 1200×630; `create` semua user login, `delete` hanya `superadmin`/`operator` | `apps/cms/src/collections/Media.ts` |
| R2 | `s3Storage` hanya aktif jika `R2_BUCKET`, `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` diset; URL media pakai `MEDIA_PUBLIC_URL`/`MEDIA_CDN_URL` | `apps/cms/src/payload.config.ts:36-42, 319-347` |
| Role | `superadmin`, `operator`, `author`, `seo`, `midwife_coordinator`, `marketing`, `automation`; helper `getUserRole` | `apps/cms/src/access/roles.ts` |
| Layout | `BaseLayout` selalu memuat `AnalyticsScripts` (GTM/GA/Meta/TikTok/Clarity), `tracker.js`, Navbar, Footer, tombol WA floating, mobile sticky; tidak ada middleware di `src/` | `apps/web-kala/src/layouts/BaseLayout.astro:177-290`; `apps/web-kala/public/_headers` |
| Migrasi | Migrasi ditulis tangan + registry di `apps/cms/src/migrations/index.ts`; `payload.config.ts` memakai `prodMigrations: migrations`, `push: false` | `apps/cms/src/migrations/`, `payload.config.ts` |
| Backup | `apps/cms/scripts/backup-postgres.sh` dump harian gzip, retensi lokal 30 hari, sinkron R2 opsional; cron disarankan 02:00 di `docs/runbook-teknis.md` | script & runbook |
| Scheduler | Hanya `.github/workflows/scheduled-build.yml` (00:00 UTC = 07:00 WIB) yang memanggil Cloudflare deploy hook; bukan purge data | workflow |
| Pola preview CMS | Token preview ada di query `?token=` dan diverifikasi JWT di CMS; **tidak boleh ditiru** untuk token edit undangan | `apps/web-kala/src/lib/preview.ts`, `apps/cms/src/endpoints/preview.ts` |

### 2.2 Belum terverifikasi — wajib Fase 0

- **Mode deploy produksi frontend**: README & deploy hook menyebut Cloudflare Pages, sedangkan `wrangler.jsonc` + `dist/_worker.js` menyebut Workers + Assets. Perlu dipastikan deployment mana yang melayani `kalababyspa.com`, apakah route SSR (`editor-view`, `preview`) aktif di produksi, dan bagaimana menambah SSR route tanpa merusak situs statis/multi-site.
- **Status R2 produksi** (`R2_*`), `MEDIA_PUBLIC_URL`/`MEDIA_CDN_URL`, bucket versioning/lifecycle, dan perilaku penghapusan objek (original + `thumbnail` + `hero`) oleh Payload/S3 adapter.
- **Izin Cloudflare API** yang tersedia untuk purge cache (URL/prefix), Web Analytics/Logpush/Analytics Engine, Turnstile, WAF rate limit, serta zone ID/domain utama.
- **VPS**: akses & mekanisme cron/systemd, user layanan CMS, path Node/Python, lokasi env file, rotasi log, backup media aktual, retensi backup R2.
- **Desain & legal**: file font yang boleh di-self-host, logo/palet final, konten template, dan siapa yang menyetujui pembaruan halaman `/kebijakan-privasi`.

---

## 3. Arsitektur target & kontrak teknis

### 3.1 Alur request

```text
Tamu (WhatsApp browser)
  -> GET https://<domain>/undangan/<slug>[/<nama-tamu>]      (SSR Worker, Astro prerender=false)
     -> Worker: middleware guard + security headers/CSP
     -> GET CMS internal /api/invitations/public/by-slug?slug=... (header X-Kala-Proxy-Key)
     -> CMS: hanya data published & belum purge (DTO aman, tanpa hash/token/PII internal)
     -> Worker render InvitationLayout + template + meta OG; cache TTL pendek + purge URL
  -> POST /undangan/api/rsvp -> Worker -> CMS internal (Turnstile/rate limit + validasi + consent)

Pelanggan (link edit)
  -> GET https://<domain>/undangan/edit#<token>              (SSR shell, token TIDAK dikirim ke server)
  -> JS membaca location.hash -> Authorization: Bearer <token> ke /undangan/api/editor/*
  -> Worker proxy (secret internal) -> CMS internal: hash token -> cari invitation -> Local API overrideAccess
  -> Respons JSON no-store; token tidak pernah masuk URL request/log

Admin Kala (superadmin/operator)
  -> Payload Admin (admin.kalababyspa.com/admin) -> session auth
  -> POST /api/invitations/admin/create | regenerate-token | delete
  -> Token asli dikembalikan SEKALI di modal; DB hanya menyimpan hash

Cron VPS (systemd timer 02:00 WIB)
  -> POST https://admin.kalababyspa.com/api/invitations/internal/purge (Authorization: Bearer <cron secret>)
  -> CMS service: lock -> draft 30 hari / published purge_at -> hapus media+varian+CDN -> hapus DB -> tombstone
```

### 3.2 Koleksi & skema (detail PRD §9)

| Koleksi (slug) | Field kunci | Index/aturan |
|---|---|---|
| `invitations` | `customer_name`, `customer_slug`, `edit_token_hash` (hidden, field access read/update false), `status` (`draft`/`published`), `template_id` default `kala-01`, `event_title`, `celebrated_name`, `event_date` (date, nullable saat draft), `event_time`, `location_name`, `maps_url`, `opening_text`, `greeting_text`, `closing_text`, `photos` (relationship hasMany ke `media`, 0–3), `published_at`, `purge_at`, `draft_expires_at`, `created_by`, timestamps | unique index `customer_slug`; unique index `edit_token_hash`; index `status`, `purge_at`, `draft_expires_at`; validasi max 3 foto di hook/endpoint; slug immutable setelah publish |
| `invitation-rsvps` | `invitation` (relationship required, indexed), `guest_name`, `attendance` (`hadir`/`tidak_hadir`), `message`, `consent_at`, `created_at` | **Tanpa `deleted_at`**; index `invitation`; hapus cascade saat invitation dihapus; hard delete per entri |
| `invitation-tombstones` | `customer_slug` (unique), `purged_at`, `reason` (`expired`/`deleted_admin`) | Unik mengunci slug; tanpa PII; hanya untuk undangan yang pernah publish |
| `invitation-audit-logs` | `invitation_id` (string, tanpa FK agar tetap ada setelah purge), `invitation_slug`, `actor_type` (`admin`/`customer`/`system`), `actor_id` nullable, `action`, `meta` JSON terbatas (tanggal lama/baru, jumlah hapus; tanpa PII tamu/token), `created_at` | Index `created_at`/`invitation_id`; dibersihkan cron >90 hari |
| Tambahan pada `media` | Field opsional `invitation` (relationship ke `invitations`, hidden dari API publik, indexed) | Penanda kepemilikan untuk upload ber-token, mencegah IDOR & memudahkan orphan cleanup |

**Semantik waktu (WIB = UTC+7, tanpa DST):**
- `todayWib()` memakai `Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' })`.
- `event_date` disimpan `YYYY-MM-DD`. Publish mensyaratkan `event_date >= todayWib()`.
- `purge_at = event_date + 60 hari pukul 23:59:59 WIB` (undangan aktif sampai akhir hari ke-60; cron menghapus setelah `now > purge_at`).
- `draft_expires_at = updated_at + 30 hari`; di-null-kan saat published. Cron menghapus draft berdasarkan `updated_at < now - 30 hari` (field tetap ditampilkan untuk informasi).
- Pelanggan: setelah publish hanya boleh mengubah `event_date` ke tanggal `>= todayWib()`; jika `event_date` sudah lewat, pelanggan tidak bisa mengubah tanggal (admin yang menangani). Admin boleh override tanggal lampau dengan peringatan UI, `purge_at` dihitung ulang, tercatat di audit log. Publish tetap menolak tanggal lampau untuk semua.
- Semua perhitungan tanggal ada di `apps/cms/src/lib/invitations/wib.ts` + unit test batas hari (23:59/00:00 WIB).

### 3.3 Kontrak endpoint internal CMS (`apps/cms`)

Semua endpoint internal publik/editor memakai header **`X-Kala-Proxy-Key: <INVITATION_INTERNAL_SECRET>`** dari Worker (bukan dari browser). Respons JSON tanpa cache (`Cache-Control: no-store`), error generik tanpa stack trace. Endpoint admin memakai session Payload + role check.

| Endpoint | Auth | Fungsi |
|---|---|---|
| `GET /api/invitations/public/by-slug?slug=` | proxy key | Cek tombstone → status `gone`; ambil invitation `published` & `purge_at > now`; kembalikan DTO publik (field undangan, `photos` terpilih: URL `hero`/`thumbnail`, daftar RSVP aman). Draft/tidak ada → `not_found`; lewat `purge_at` → `gone`. Tanpa `edit_token_hash`, tanpa data internal |
| `POST /api/invitations/public/rsvp` | proxy key + (Turnstile token) | Body `{ slug, guest_name, attendance, message, consent, turnstile_token, honeypot }`; tolak draft/tidak ada/expired/tanpa consent; `consent_at = now`; simpan; balas entri publik + invalidasi cache halaman |
| `GET /api/invitations/editor/session` | proxy key + `Authorization: Bearer <token>` | Hash token → invitation; tolak token invalid/undangan sudah dihapus; kembalikan data editor + `purge_at`/`draft_expires_at` + `photos` + `rsvp_count` |
| `PATCH /api/invitations/editor/session` | proxy key + token | Update field yang diizinkan (bukan `customer_slug`, status, hash, field sistem); validasi panjang/URL Maps `https://`; hitung ulang `draft_expires_at`; audit log; invalidasi cache |
| `POST /api/invitations/editor/publish` | proxy key + token | Validasi field wajib & `event_date >= todayWib()`; set `status=published`, `published_at`, `purge_at`, null `draft_expires_at`; audit; invalidasi cache |
| `POST /api/invitations/editor/media` | proxy key + token | Multipart file; cek total foto <3; validasi magic bytes (JPEG/PNG/WebP), tolak SVG/PDF/animasi, batas ukuran; `sharp` auto-rotate resize max 1600px re-encode WebP hapus & verifikasi EXIF; buat Media via Local API `overrideAccess: true` setelah otorisasi token + set `invitation`; attach ke `photos`; rollback + hapus file jika attach gagal |
| `DELETE /api/invitations/editor/media/:id` | proxy key + token | Pastikan media milik invitation dari token; lepas dari `photos`; hapus semua varian di storage + Media doc + purge cache CDN; invalidasi cache halaman; audit |
| `PATCH /api/invitations/editor/photos` | proxy key + token | Body `{ photo_ids: [...] }`; hanya ID milik invitation; max 3; atur urutan |
| `GET /api/invitations/editor/rsvps` | proxy key + token | Rekap RSVP milik invitation (nama, hadir, ucapan, waktu) — **Fase 4** |
| `DELETE /api/invitations/editor/rsvps/:id` | proxy key + token | Verifikasi RSVP milik invitation; **hard delete** baris; invalidasi cache halaman — **Fase 4** |
| `POST /api/invitations/admin/create` | session + role `superadmin`/`operator` | Validasi slug; buat invitation draft; buat token acak; simpan hash; balas `{ id, edit_url }` **sekali** (header `Cache-Control: no-store`) |
| `POST /api/invitations/admin/regenerate-token` | session + role | Body `{ id }`; ganti hash (token lama invalid); balas `edit_url` baru sekali; audit |
| `POST /api/invitations/admin/delete` | session + role | Hapus awal via `purgeInvitation()`: media+varian+CDN, RSVP, invitation, audit; tombstone bila `published_at` pernah ada |
| `POST /api/invitations/internal/purge` | `Authorization: Bearer <INVITATION_CRON_SECRET>` | Jalankan purge harian (draft 30 hari, published `purge_at`, orphan media, audit >90 hari); idempoten, lock; balas ringkasan jumlah |

**Token edit:** 32 byte acak `crypto.randomBytes(32).toString('base64url')` (43 karakter); disimpan `HMAC-SHA256(token, INVITATION_TOKEN_PEPPER)` (pepper wajib ≥32 karakter di produksi) atau SHA-256+pepper; lookup berdasarkan hash; token asli hanya ada di memori respons admin dan browser pelanggan. Endpoint editor tidak menerima `invitation_id` dari klien — identitas undangan selalu berasal dari hash token.

### 3.4 Endpoint same-origin Worker (`apps/web-kala`)

| Route | Metode | Perilaku |
|---|---|---|
| `/undangan/[...slug]` | GET | SSR halaman publik (1 segmen = sapaan umum; 2 segmen = nama tamu; >2 / karakter invalid = 404); `prerender = false` |
| `/undangan/edit` | GET | SSR shell editor (`prerender = false`); tidak berisi data undangan; token dibaca JS dari `location.hash` |
| `/undangan/api/rsvp` | POST | Proxy ke CMS internal; rate limit edge; teruskan IP? **Tidak** — IP diproses di edge; jangan kirim header IP ke CMS kecuali Turnstile |
| `/undangan/api/editor/[...path]` | GET/PATCH/POST/DELETE | Proxy method whitelist ke CMS internal; meneruskan `Authorization` token; **menghapus** header `X-Kala-Proxy-Key` dari request klien lalu menyetel ulang; batas ukuran body; balas JSON generik |
| `/undangan/klik/<slug>` (opsional, Fase 5) | GET | Redirect 302 ke CTA Kala; logging agregat server-side tanpa cookie/tracker |

Proxy tidak boleh meneruskan cookie sesi admin CMS ke endpoint internal; endpoint internal CMS tidak menerima cookie sebagai otorisasi.

### 3.5 Header keamanan & CSP (middleware SSR `/undangan/*`)

Berlaku untuk respons SSR (dipasang di `apps/web-kala/src/middleware.ts` berbasis `context.url.pathname.startsWith('/undangan')`; bukan mengandalkan `public/_headers`):

- **Semua route undangan:** `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`, `Permissions-Policy` minimal, `X-Frame-Options: DENY`/`frame-ancestors 'none'`.
- **Halaman publik:** `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: <origin-media>; font-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'self'; object-src 'none'` + `Cache-Control: public, max-age=0, s-maxage=60, stale-while-revalidate=300` (bila purge URL/prefix tersedia; fallback `s-maxage=30`); tanpa domain tracker/Google Fonts/iframe. Bila Turnstile aktif: tambah `https://challenges.cloudflare.com` di `script-src`/`frame-src` dan `connect-src` seperlunya.
- **Editor & API:** CSP sama (tanpa Turnstile), `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`.
- **404/410:** `Cache-Control: no-store`; body generik tanpa data internal.
- **Multi-site:** bila runtime `SITE_SLUG` bukan `main` (dan bukan kosong saat main), middleware mengembalikan 404 untuk semua `/undangan*`. Route SSR tidak boleh muncul di deployment site iklan.
- Tidak ada `<script is:inline>` yang dapat dihindari; script editor/RSVP dibundel Astro (`src/scripts/*`) agar lolos `script-src 'self'`. Semua field pelanggan/tamu di-escape oleh Astro; **tanpa `set:html`** untuk input pengguna. Tidak memakai `BaseLayout`/`global.css` bila itu membawa font eksternal/tracker; buat `src/styles/invitation.css` + font self-host.

### 3.6 Cache & invalidasi

- Halaman publik: SSR + `s-maxage` pendek; `purgeInvitationCache(slug)` memanggil Cloudflare API purge URL `https://<domain>/undangan/<slug>` (dan prefix `/undangan/<slug>` bila izin mendukung) dipicu saat publish, update editor, hapus foto, RSVP baru, hard delete RSVP, admin delete/purge. Jika API purge tidak tersedia, TTL fallback memastikan perubahan terlihat ≤30–60 detik; ini dicatat sebagai batasan Fase 0.
- Data publik dari CMS tidak disimpan cache jangka panjang tanpa invalidasi; beban rendah (≤100 undangan).
- Media: URL `MEDIA_PUBLIC_URL`/`MEDIA_CDN_URL` + path varian (`filename`, `thumbnail`, `hero`); purge URL saat foto dihapus/diganti. Cache-Control aset media boleh immutable + nama file unik/hash; file diganti dengan nama baru atau dihapus.
- Env baru (rahasia tidak boleh masuk repo): CMS `INVITATION_INTERNAL_SECRET`, `INVITATION_CRON_SECRET`, `INVITATION_TOKEN_PEPPER`, `CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_CACHE_PURGE_TOKEN` (atau token existing dengan izin purge), `TURNSTILE_SECRET_KEY` (bila aktif), `INVITATION_PUBLIC_BASE_URL` (opsional), `INVITATION_EDIT_BASE_URL` (opsional); Worker `INVITATION_INTERNAL_SECRET`, `PUBLIC_TURNSTILE_SITE_KEY` (bila aktif), `MEDIA_CDN_URL`/`PUBLIC_MEDIA_URL` (konfirmasi nama yang dipakai), `PUBLIC_UNDANGAN_CTA_URL`. Semua diset via dashboard/secret store, bukan `.env` yang di-commit; `keep_vars: true` di `wrangler.jsonc` dipertahankan.

### 3.7 Peta file utama yang akan disentuh

| Lokasi | Perubahan |
|---|---|
| `apps/cms/src/collections/Invitations.ts`, `InvitationRsvps.ts`, `InvitationTombstones.ts`, `InvitationAuditLogs.ts` | Baru |
| `apps/cms/src/collections/Media.ts` | Field `invitation` (relationship opsional) + index |
| `apps/cms/src/access/roles.ts` | Helper `canManageInvitations` (superadmin/operator) |
| `apps/cms/src/endpoints/invitations*.ts` | Endpoint publik/editor/admin/internal |
| `apps/cms/src/lib/invitations/*` | Token, slug, validasi, WIB, purge service, media (sharp/varian), cache purge, DTO |
| `apps/cms/src/migrations/2026..._add_invitations.ts` (+ `.json` bila dihasilkan), `migrations/index.ts`, `payload-types.ts` | Migrasi, registry, tipe |
| `apps/cms/src/components/admin/*` (komponen create/regenerate/panel token) | Modal token tampil sekali; tombol buat/hapus awal |
| `apps/web-kala/src/middleware.ts` | Guard `/undangan/*`, multi-site, header/CSP |
| `apps/web-kala/src/pages/undangan/[...slug].astro`, `edit.astro` | Halaman publik & editor (SSR) |
| `apps/web-kala/src/pages/undangan/api/**` | Proxy editor/RSVP |
| `apps/web-kala/src/layouts/InvitationLayout.astro`, `EditorLayout.astro`, `src/components/invitations/*`, `src/styles/invitation.css` | Layout & komponen terpisah, font self-host, gaya minimal |
| `apps/web-kala/src/lib/invitations/*`, `src/scripts/undangan-editor.ts`, `undangan-rsvp.ts` | Klien API, token fragmen, slug tamu, format, kompres gambar klien, form RSVP |
| `apps/web-kala/public/fonts/*` | Font self-host (setelah aset desain disetujui Fase 0) |
| `apps/cms/scripts/backup-media.sh` (bila perlu), `apps/cms/ops/systemd/kala-invitations-purge.{service,timer}` | Template cron & backup/media |
| `apps/cms/src/scripts/test-invitations*.ts`, `tests/e2e/undangan.spec.ts`, `package.json` scripts | Test unit/integrasi/E2E |
| `docs/runbook-undangan.md`, `docs/runbook-teknis.md`, halaman CMS `/kebijakan-privasi` | Operasional, restore, kebijakan privasi |

---

## 4. Rencana per fase (micro-task, output, gate)

### Fase 0 — Verifikasi lanjutan & keputusan teknis (read-only)

**Tujuan:** menutup semua hal di §2.2 dengan bukti, tanpa mengubah kode.

**Micro-task**
1. Periksa dashboard/konfigurasi Cloudflare & VPS bersama pemilik: domain utama & DNS, deployment yang aktif (Workers + Assets vs Pages), route SSR yang sudah melayani produksi, binding/env yang ada di Worker/Pages.
2. Periksa env CMS produksi (nama saja, jangan dicetak nilainya): `R2_*`, `MEDIA_PUBLIC_URL`, `MEDIA_CDN_URL`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_PROJECT_NAME`, `PAYLOAD_SECRET`, kredensial backup. Catat status R2, versioning, lifecycle bucket, dan cara file media dihapus saat ini.
3. Cek ketersediaan & izin: Cloudflare cache purge (URL/prefix) untuk zone utama, Web Analytics/Logpush, Turnstile, WAF/rate limit.
4. Cek VPS: `systemctl list-timers`, crontab user layanan & root, lokasi env CMS, path `node`/`pnpm`/`npm`, user yang menjalankan `next start`, log aplikasi & lokasinya, rotasi log (`logrotate`).
5. Cek backup: cron `backup-postgres.sh` aktif?, retensi lokal & salinan R2, apakah media ikut dibackup (`tar` runbook), prosedur restore, umur backup tertua; pastikan sesuai kebijakan ≤30 hari atau catat gap.
6. Uji (read-only) cara Payload menghapus media saat ini: baca `@payloadcms/storage-s3`/upload lokal di `node_modules` untuk memastikan `delete` menghapus original + `imageSizes` (`thumbnail`, `hero`); catat bila perlu penghapusan manual objek.
7. Inventaris aset desain: logo Kala, palet warna (dari `apps/web-kala/tailwind.config.mjs`, `global.css`), font Fredoka/Nunito — cek lisensi/izin self-host & file font yang tersedia; belum ada file desain template final.
8. Baca halaman `/kebijakan-privasi` yang ada; siapkan usulan tambahan bagian undangan (data publik via URL, retensi 60 hari, hard delete RSVP, backup/log ≤30 hari, tombstone tanpa PII).
9. Periksa cara `Astro` mengakses env di runtime (`Astro.locals.runtime.env`) dan apakah middleware SSR berjalan di deployment aktual; siapkan uji coba lokal.
10. Susun daftar keputusan terbuka di §7 yang butuh jawaban pengguna.

**Output:** laporan `docs/plans/FASE0_VERIFIKASI_UNDANGAN_2026-12-27.md` (fakta, gap, rekomendasi) + rencana final yang diperbarui bila ada temuan.

**Gate:** pengguna menyetujui laporan Fase 0, jawaban atas keputusan §7, dan rencana Fase 1. **Tidak ada perubahan kode di fase ini.**

---

### Fase 1 — Fondasi data, akses, token & admin

**Tujuan:** admin berwenang dapat membuat/mengelola undangan, token tersimpan aman dan tampil sekali, aturan waktu/slug siap dipakai fase berikutnya.

**Micro-task**
1. **Util & tipe** (`apps/cms/src/lib/invitations/`): `wib.ts` (`todayWib`, `addDaysWib`, `computePurgeAt`, `endOfDayWib`), `slug.ts` (`normalizeSlug`, `isValidSlug`, daftar `RESERVED_SLUGS` termasuk semua route KalaWeb + `edit`, `generate-slug`), `token.ts` (generate token base64url 32 byte, `hashEditToken` HMAC-SHA256 + pepper, `verifyEditTokenHash`), `constants.ts` (batas panjang, max foto 3, template ID `kala-01`).
2. **Validators**: field text max length (judul 120, nama 80, lokasi 120, teks pembuka/ucapan/penutup 1000, nama tamu 80, ucapan RSVP 500), URL Maps hanya `https://` + host daftar wajar (google maps short link `maps.app.goo.gl`, `goo.gl`, `maps.google.*`), normalisasi `event_time` (`HH.mm` opsional), sanitasi semua string (tanpa HTML; escape saat render).
3. **Koleksi `Invitations`**: field sesuai §3.2, admin group "Undangan", `useAsTitle: customer_name`, access `read/create/update/delete` = `canManageInvitations` (superadmin/operator), field-level read/update `false` untuk `edit_token_hash`; hooks:
   - `beforeValidate`: trim, validasi slug format + reserved + uniqueness (aktif & tombstone), set `template_id` default, set `draft_expires_at` saat draft.
   - `beforeChange`: tolak perubahan `customer_slug` bila `originalDoc.status === 'published'` (kecuali admin lewat endpoint khusus, tidak di Fase 1), jaga `status` hanya lewat endpoint publish/purge, hitung `purge_at` saat published / `event_date` berubah, catat perubahan tanggal ke audit log, set `published_at` sekali.
   - `afterChange`/`afterDelete`: audit log (create, regenerate, update tanggal, delete/purge) tanpa token/PII tamu.
   - `admin.components`: panel/aksi kustom untuk tombol "Buat undangan", modal token tampil sekali, "Regenerate link edit", "Hapus undangan".
4. **Koleksi `InvitationRsvps`**: field sesuai §3.2; access admin read/delete hanya `superadmin`/`operator` (create/update publik tidak lewat REST Payload — hanya endpoint internal); relasi ke `invitations` required; index.
5. **Koleksi `InvitationTombstones`**: `customer_slug` unique, `purged_at`, `reason`; access read admin, create/update hanya sistem (`overrideAccess`), delete hanya internal; tidak ada endpoint publik yang mengekspos isi.
6. **Koleksi `InvitationAuditLogs`**: field minimal; access read admin (superadmin/operator), write hanya sistem.
7. **Media**: tambah field `invitation` (relationship ke `invitations`, opsional, indexed, admin sidebar); jangan ubah access `create` global untuk Fase 1 (upload undangan lewat endpoint internal di Fase 3), pastikan `delete` tetap superadmin/operator.
8. **Endpoint admin** (`apps/cms/src/endpoints/invitationsAdmin.ts`): `create` (validasi slug + tombstone, buat doc draft + token + hash, audit, balas `edit_url` sekali dengan `Cache-Control: no-store`), `regenerate-token` (hash baru, audit, balas URL sekali), `delete` (panggil service purge untuk undangan yang ada; di Fase 1 service dapat berupa hard delete DB + media doc tanpa CDN; tombstone ditulis bila pernah published; lengkapi CDN di Fase 5). Semua cek `req.user` + role `superadmin`/`operator`; tolak role lain 403; jangan pernah mengembalikan hash.
9. **Endpoint internal stub**: `GET /api/invitations/public/by-slug` (hanya published & belum purge, DTO minimal — dipakai Fase 2), `GET /api/invitations/editor/session` (token → data editor), `PATCH /api/invitations/editor/session`, `POST /api/invitations/editor/publish` dengan validasi tanggal; dilindungi `X-Kala-Proxy-Key`. (Upload media & RSVP menyusul Fase 3/4.)
10. **Migrasi**: buat migrasi Payload (nama `2026MMDD_HHMMSS_add_invitations`) untuk 4 tabel + kolom `media.invitation` + index/unique/FK; daftarkan di `migrations/index.ts`; regenerate `payload-types.ts` (`npm run generate:types --workspace=cms-kala`); uji `migrate` di DB lokal/staging (jangan jalankan ke produksi tanpa persetujuan & backup).
11. **Konfigurasi**: tambah env names ke `apps/cms/.env.example` (tanpa nilai rahasia) dan `apps/web-kala/.env.example`; pastikan `payload.config.ts` mendaftarkan koleksi baru & endpoint baru; pertahankan `push: false`.
12. **Halaman admin**: bisa berupa komponen `beforeList`/aksi row + view kustom, atau menu collection memakai tombol default + endpoint; minimal alur create → modal menampilkan link `https://<domain>/undangan/edit#<token>` + tombol salin, regenerate, delete dengan konfirmasi.
13. **Unit/integrasi test** (`apps/cms/src/scripts/test-invitations-phase1.ts`, dijalankan dengan `tsx --env-file=.env` seperti test CMS lain): slug valid/invalid/reserved/duplikat/tombstone, unik 1 slug = 1 undangan, token generate/hash/verify, regenerate invalidasi token lama, hash tidak pernah keluar di respons/`find`, role selain superadmin/operator ditolak, `purge_at` & validasi tanggal batas tengah malam WIB, slug immutable setelah publish.
14. **Dokumentasi**: bagian singkat di `docs/runbook-undangan.md` (cara buat undangan, regenerate, arti status/tanggal).

**Acceptance Fase 1**
- Migrasi naik/turun bersih di DB lokal/staging; tabel/index sesuai §3.2.
- Hanya `superadmin`/`operator` yang bisa mengakses koleksi/endpoint admin (UI & API); role lain 403.
- Create mengembalikan link sekali; DB hanya hash; regenerate membatalkan token lama; tidak ada endpoint yang membocorkan hash/token.
- Validasi tanggal & slug lulus test termasuk batas hari WIB; draft auto-expire date terisi; tombstone mengunci slug.

**Gate:** test Fase 1 lulus + review diff; pengguna menyetujui lanjut Fase 2.

---

### Fase 2 — Halaman publik SSR + personalisasi tamu + header keamanan

**Tujuan:** tamu membuka `/undangan/<slug>[/<nama-tamu>]` dan mendapat HTML SSR lengkap (OG WhatsApp) tanpa tracker global, aman, dengan 404/410 benar.

**Micro-task**
1. **Middleware** (`apps/web-kala/src/middleware.ts`): deteksi path `/undangan` & `/undangan/*`; guard multi-site (site non-main → 404; cek via env `SITE_SLUG` runtime/`import.meta.env` dan/atau header host vs `Sites` utama — tentukan di Fase 0); set helper `Astro.locals` untuk security headers per jenis route; tangani error tak terduga → 500 generik tanpa stack.
2. **Helper header** (`apps/web-kala/src/lib/invitations/headers.ts`): fungsi `publicHeaders()`, `editorHeaders()`, `goneHeaders()` sesuai §3.5; CSP tanpa tracker; bila Turnstile dipakai, parameter `PUBLIC_TURNSTILE_SITE_KEY` runtime.
3. **`InvitationLayout.astro`**: `<!DOCTYPE html>`, meta charset/viewport, title/description/OG absolut (title, description, og:image `hero` media pertama atau default OG Kala, og:url canonical tanpa segmen tamu, og:type website, twitter card opsional), canonical, meta robots `noindex, nofollow`, referrer `no-referrer`, preload font self-host (file lokal `/fonts/...`), `import 'src/styles/invitation.css'` (CSS khusus minimal; **tidak** memuat `global.css` jika itu membawa font eksternal/aturan global tak perlu; tidak ada script analytics), favicon Kala. Slot `head`/body; tanpa Navbar/Footer situs/WA floating/sticky/ConsentBanner.
4. **Route publik SSR** `src/pages/undangan/[...slug].astro`: `export const prerender = false`; baca `Astro.params.slug` array:
   - 0 segmen (tidak terjadi) → 404.
   - 1 segmen: `slugCustomer`; 2 segmen: `slugCustomer` + `namaTamu`; >2 segmen → 404.
   - Normalisasi `customer_slug` (lowercase, trim); tolak karakter aneh → 404. Segmen tamu: decode aman, batasi 60 karakter, slugify/huruf kecil–strip, tampilkan Title Case; segmen aneh tetap tampil ter-escape (atau fallback sapaan umum bila kosong setelah normalisasi).
   - Panggil CMS internal via `runtimeEnv` (`Astro.locals.runtime?.env || import.meta.env`) dengan `X-Kala-Proxy-Key`; `fetch` timeout ~4–6 detik, `cache: 'no-store'` di Worker (cache HTTP diatur header respons).
   - `not_found` → `Astro.rewrite('/404')` atau Response 404 memakai layout minimal `404.astro` undangan (tidak memakai BaseLayout situs); `gone` → Response 410 halaman "Undangan sudah berakhir" (layout minimal, `no-store`, tanpa data); `ok` → render.
   - Set `Astro.response.status`, header via middleware/`Astro.response.headers`; set `Cache-Control` publik.
5. **Template `kala-01`** (komponen `src/components/invitations/InvitationTemplate.astro` + partial): sampul/hero (judul, nama yang dirayakan, foto utama/fallback, sapaan `Kepada Yth. <nama>` atau sapaan umum), detail acara (tanggal terformat Indonesia WIB, jam, lokasi, tombol **Buka Lokasi** `target="_blank" rel="noopener noreferrer"`), galeri ≤3 foto, teks pembuka/ucapan/penutup, placeholder area RSVP (diisi Fase 4), daftar RSVP (Fase 4), footer "Undangan digital oleh Kala" dengan link CTA terkonfigurasi (`PUBLIC_UNDANGAN_CTA_URL`), tanpa `set:html`.
6. **Util format & URL** (`src/lib/invitations/`): `slugifyGuest`, `titleCaseGuest`, `formatTanggalIndonesia(dateStr)` (Intl `id-ID`, timeZone `Asia/Jakarta`), `buildPublicUrl(slug, tamu?)` (origin dari `Astro.url.origin`/config), `sanitizeMapsUrl` sisi tampilan (hanya https).
7. **404/410**: `src/pages/undangan/[...slug].astro` menangani langsung; pastikan `404.astro` situs tetap untuk route lain; teks 410 "Undangan sudah berakhir" + 404 generik tidak membocorkan apakah slug pernah ada? (410 memang menyatakan pernah ada, tanpa detail lain).
8. **Multi-site prune**: di `astro.config.mjs` `pruneNonMainRoutesIntegration`, tambahkan `undangan` ke `removePaths` (catatan: route SSR tidak menghasilkan file statis, tetapi jaga-jaga bila ada aset); middleware guard tetap wajib.
9. **Sitemap/robots**: route `/undangan/*` tidak masuk sitemap (filter sitemap tambahkan `!page.includes('/undangan')`); `robots.txt` tidak perlu memblokir `/undangan` (noindex via header); pastikan `[slug].astro` tidak menangkap `/undangan` (route statis folder `undangan/` lebih spesifik — verifikasi).
10. **Testing**: lokal `astro dev` + curl/Playwright: status 200/404/410, HTML SSR berisi sapaan, tidak ada `@` tracker domain (googletagmanager, google-analytics, clarity, facebook, tiktok, app.kalababyspa.online), tidak ada `BaseLayout` markup/Navbar/WA floating, OG tags lengkap & absolut, canonical tanpa nama tamu, header `X-Robots-Tag`, `Referrer-Policy: no-referrer`, CSP tanpa tracker; XSS test nama tamu `<script>`, `"><img onerror>`, unicode, sangat panjang; segmen >2 → 404; multi-site non-main → 404; build produksi `prerender=false` tidak error.
11. **Uji preview WhatsApp**: deploy staging (bila tersedia) atau HTML renderer; cek `og:title/description/image/url`; catat keterbatasan cache crawler WhatsApp.

**Acceptance Fase 2**
- GET langsung (tanpa JS) menampilkan sapaan, detail acara, foto; draft → 404; tombstone → 410; slug tak dikenal → 404.
- Nama tamu di URL hanya mengubah sapaan; tidak tersimpan; selalu ter-escape; canonical/OG tidak memuat nama tamu.
- Header keamanan & CSP sesuai §3.5; tidak ada tracker/GTM/GA/Meta/TikTok/Clarity/`tracker.js`/Navbar/Footer situs/WA.
- Halaman lama KalaWeb tidak berubah; site non-main tidak punya `/undangan`.

**Gate:** test & review diff; pengguna menyetujui lanjut Fase 3.

---

### Fase 3 — Editor pelanggan, token fragmen, media & publish

**Tujuan:** pelanggan dapat membuka `/undangan/edit#<token>`, mengisi data, mengunggah ≤3 foto aman, preview, publish/edit, dan melihat link tamu.

**Micro-task**
1. **Route shell** `src/pages/undangan/edit.astro`: `prerender = false`, `EditorLayout`, header `no-store`/`no-referrer`/`noindex`, CSP ketat; body memuat elemen form kosong + script `src/scripts/undangan-editor.ts` (dibundel Astro, bukan inline). Jika hash tidak ada/format salah → tampilkan "Link edit tidak berlaku" tanpa request API. Token dibaca `location.hash.slice(1)` lalu `history.replaceState` boleh dipertahankan (fragmen tidak terkirim ke server; jangan kirim token di query/path/Referer).
2. **`EditorLayout.astro`**: minimal, mobile-first, tanpa tracker/Navbar/Footer situs; font self-host; CSS editor terpisah ringan; pesan error/toast; tidak memakai `BaseLayout`.
3. **Klien API editor** (`src/lib/invitations/editor-client.ts`): wrapper `fetch('/undangan/api/editor/...', { headers: { Authorization: 'Bearer ' + token } })`; token hanya di header (bukan query); tangani 401/403/404/409/413/429/500 dengan pesan generik; tidak `console.log` token; `credentials: 'omit'`.
4. **Proxy Worker** `src/pages/undangan/api/editor/[...path].ts` (atau satu file `[...path].ts` + method switch; `prerender = false`): whitelist path editor (`session`, `publish`, `media`, `media/:id`, `photos`); teruskan method/body; timpa `X-Kala-Proxy-Key` dari env Worker; hapus cookie; batasi ukuran body (mis. 8 MB total untuk upload foto); teruskan `Authorization` token; kembalikan respons CMS dengan header `no-store`; mapping error generik.
5. **Form editor** (`undangan-editor.ts` + komponen Astro): field sesuai FR-E2; batas karakter di UI + server; input tanggal (`min` hari ini WIB via tanggal dari server `session.today`), jam, lokasi, URL Maps (validasi `https://` + host diizinkan), teks; pilihan template (1 opsi, field `template_id` tetap ada); tombol **Simpan draft**, **Publish/Simpan**, **Pratinjau** (buka `/undangan/<slug>` di tab baru setelah data publish; untuk draft tampilkan pratinjau modal/iframe? **keputusan:** pratinjau draft menampilkan ringkasan render komponen klien tanpa route publik — jangan buka route publik untuk draft), info `purge_at` & `draft_expires_at`; status published/draft; pesan validasi per field; tanggal lampau ditolak saat publish & saat ubah tanggal published.
6. **Kompres gambar klien** (`src/scripts/undangan-image.ts`): baca File, validasi tipe MIME awal, Canvas → resize sisi terpanjang 1600 px → `toBlob('image/webp'|'image/jpeg', 0.85)`; hentikan bila file > batas atau gambar rusak; tampilkan progres; tetap server-side validasi.
7. **Endpoint media CMS** (`POST/DELETE /api/invitations/editor/media`, `PATCH photos`): validasi token hash → invitation; cek jumlah foto <3; validasi magic bytes (`sharp(buf).metadata()` + signature JPEG/PNG/WebP), tolak SVG/PDF/GIF animasi/format lain; batas ukuran (mis. 5 MB per file); `sharp(buf, { failOn: 'error' }).rotate().resize({ width: 1600, withoutEnlargement: true }).webp({ quality: 82 })` → buffer; untuk `hero` & `thumbnail` andalkan `Media` `imageSizes` atau buat eksplisit; verifikasi metadata hasil (`metadata().exif`/`icc`/`iptc` tidak ada; orientasi sudah di-rotate); simpan via Payload Local API `payload.create({ collection: 'media', data: { alt, invitation: id, ... }, file: {...}, overrideAccess: true })` **setelah** cek token; **jangan** mengandalkan hook auth user; gunakan `req.payload`; bila attach ke `invitations.photos` gagal → hapus media yang baru dibuat (rollback best-effort) + balas error; set urutan foto; audit log ringan.
8. **Helper media delete** (`apps/cms/src/lib/invitations/media.ts`): hapus media doc via Local API `overrideAccess: true`; setelah itu verifikasi & hapus file/objek yang tersisa: original + `thumbnail` + `hero` di local disk (`public/media`) atau R2 (SDK/S3 client yang sama dengan adapter; hapus juga versi lain bila versioning ada — di Fase 5 lengkapi pengecekan versi/lifecycle); panggil `purgeMediaCache(urls)` (Cloudflare purge URL untuk domain media/CDN) bila izin tersedia; jika salah satu gagal, log error + retry job nanti (jangan lanjut menganggap sukses); panggil juga saat invitation dihapus/purge.
9. **Endpoint publish & session**: `PATCH session` (update field, sanitasi, audit perubahan tanggal); `POST publish` (field wajib: judul, nama dirayakan, `event_date` ≥ hari ini WIB, lokasi, Maps URL valid; hitung `purge_at`, `published_at`, null `draft_expires_at`; invalidasi cache); setelah publish, perubahan langsung berlaku setelah invalidasi (target <1 menit); ubah `event_date` saat published hanya ≥ hari ini; jika acara sudah lewat, tolak dengan pesan hubungi admin; semua respons `no-store`.
10. **Bagian "Link untuk tamu"** di editor: input nama → `slugifyGuest` → tampilkan `https://<domain>/undangan/<slug>/<tamu>` + tombol salin; tidak memanggil API simpan nama; riwayat nama tamu tidak disimpan (boleh di memori sesi); juga tombol salin link dasar `/undangan/<slug>`.
11. **Preview**: render komponen template dari data form (client-side ringan) atau endpoint session-only render (tanpa route publik draft); tombol "Buka halaman publik" hanya aktif bila published.
12. **Proxy & CORS**: semua request browser editor same-origin `/undangan/api/editor/*`; tidak ada panggilan langsung ke `admin.kalababyspa.com/api/...` dari browser (CORS CMS tidak perlu dibuka untuk editor); `cors` Payload existing tetap.
13. **Test** (unit/integrasi + Playwright lokal): token fragmen tidak pernah muncul di request URL/log (assert via server log/Playwright route); token salah/kosong/regenerate → pesan tidak berlaku; CSRF/cross-origin ditolak (Origin check di proxy); upload: PDF/SVG/HTML berekstensi .jpg ditolak, file > batas, gambar dengan EXIF GPS → setelah upload `sharp metadata` tanpa EXIF & `hero`/`thumbnail` ada; >3 foto ditolak; upload paralel melebihi 3 ditolak; upload/hapus dengan token undangan lain ditolak (IDOR); ganti/hapus foto menghapus semua varian (cek disk/R2 + purge dipanggil); publish tanggal kemarin ditolak, hari ini WIB diterima; ubah tanggal published menghitung ulang `purge_at`; draft boleh tanpa tanggal; FR-E8 belum ada.

**Acceptance Fase 3**
- Pelanggan dapat mengedit semua field via HP, publish, dan perubahan langsung terlihat (≤1 menit bila cache purge aktif, ≤TTL fallback).
- Token tidak pernah ada di path/query/Referer/log; editor `no-store`, `no-referrer`, `noindex`, CSP ketat, tanpa tracker/`BaseLayout`.
- Foto: hanya raster JPEG/PNG/WebP, ≤3, `sharp` re-encode, EXIF/GPS hilang terverifikasi, semua varian tersimpan & terhapus bersama cache; akses lintas undangan ditolak.
- Validasi tanggal & `purge_at` benar; slug tidak bisa diubah; draft tetap 404.

**Gate:** test Fase 3 lulus + review diff; pengguna menyetujui lanjut Fase 4.

---

### Fase 4 — RSVP publik, persetujuan privasi, rekap & hard delete

**Tujuan:** tamu mengirim RSVP dengan persetujuan; daftar tampil publik; pelanggan melihat rekap dan menghapus entri secara permanen.

**Micro-task**
1. **Komponen form RSVP** (`src/components/invitations/RsvpForm.astro` + `undangan-rsvp.ts`): field nama (wajib, max 80), status hadir (radio Hadir/Tidak Hadir, wajib), ucapan (opsional, max 500, textarea; tolak/saring URL? tidak wajib, tetapi escape output & tidak jadikan link), checkbox wajib persetujuan dengan kalimat: "Saya setuju nama, status kehadiran, dan ucapan saya ditampilkan publik di halaman ini dan dihapus otomatis paling lambat <tanggal purge>." + tautan `/kebijakan-privasi`; honeypot field tersembunyi; tanpa Autocomplete sensitif; tombol kirim; pesan error generik; loading state; Turnstile widget (bila `PUBLIC_TURNSTILE_SITE_KEY` ada) dimuat hanya bila dikonfigurasi (tambahkan domain Cloudflare di CSP saat itu); setelah sukses, tampilkan entri baru (refresh daftar via JSON/partial or reload) tanpa approval manual.
2. **Endpoint CMS `POST /api/invitations/public/rsvp`**: validasi header proxy key; body schema ketat (tolak field ekstra/HTML); cek invitation via slug → hanya `published` & `now <= purge_at` (draft/notfound/gone → 404/410 generik); verifikasi Turnstile server-side bila secret diset; honeypot diisi → sukses palsu/drop; batas panjang & trim; tolak consent false/kosong; simpan `consent_at = now`; `attendance` enum; sanitasi (buang karakter kontrol); simpan via Local API `overrideAccess: true`; audit opsional tanpa PII berlebih; invalidasi cache halaman (`purgeInvitationCache(slug)`); balas DTO entri publik (id? **jangan** tampilkan id internal di publik — cukup nama/attendance/message/created_at) + `Cache-Control: no-store`.
3. **Rate limit / anti-spam**: utamakan aturan Cloudflare (WAF/Rate limiting/Turnstile) di edge; di Worker sebagai fallback: rate limit per IP (hash dengan salt+TTL, tanpa simpan IP mentah; in-memory/DO/KV ringan atau cek header `CF-Connecting-IP` → hash) untuk `/undangan/api/rsvp` (mis. 5 kiriman/menit/IP, 30/menit/undangan), body size limit; di CMS double-check cepat (tidak perlu penyimpanan IP); jangan pernah menyimpan IP mentah permanen ke DB; catat `Retry-After`; tolak User-Agent kosong? tidak perlu.
4. **DTO publik & daftar RSVP**: endpoint `by-slug` ikut mengembalikan RSVP published-safe (nama, attendance, message, createdAt) dengan limit wajar (mis. 200 terbaru/terlama — putuskan urutan: terbaru dulu) untuk dirender di halaman publik (SSR) & endpoint `GET /undangan/api/rsvp?slug=` (untuk refresh setelah submit); output selalu escape di Astro (tanpa `set:html`); jangan pernah menampilkan nama tamu URL di daftar RSVP.
5. **Rekap RSVP di editor** (FR-E8): endpoint `GET editor/rsvps` (token) → daftar lengkap + jumlah hadir/tidak; `DELETE editor/rsvps/:id` → cek token, cek `rsvp.invitation === invitation.id`, hard delete via Local API `overrideAccess: true`, audit log (id undangan, waktu, tanpa isi ucapan), invalidasi cache halaman; UI tabel/kartu di editor dengan tombol hapus + konfirmasi; setelah hapus entri hilang dari daftar publik; tidak ada `deleted_at`/soft delete.
6. **Halaman legal**: usulan teks kebijakan privasi (bagian Undangan Digital) untuk ditambahkan admin ke halaman CMS `/kebijakan-privasi` (bukan hardcode di repo bila konten via CMS; fallback bila halaman belum ada). Cantumkan: data ditampilkan publik via URL, retensi `purge_at` (tanggal acara + 60 hari), hard delete oleh pelanggan, tombstone tanpa PII, backup/log ≤30 hari, hak menghubungi Kala.
7. **Statistik buka halaman/klik footer (sementara)**: jangan menulis DB per view; Fase 4 cukup menampilkan hitungan bila analytics sudah tersedia; implementasi counter final di Fase 5. Jangan menambah tracker pihak ketiga.
8. **Test**: submit tanpa consent ditolak; consent tersimpan; HTML/script di nama/ucapan di-escape di halaman publik & JSON; submit ke draft/expired/tombstone ditolak; rate limit memicu 429; honeypot/Turnstile; hard delete oleh pelanggan menghapus baris DB + hilang dari daftar publik + cache terinvalidasi; token undangan lain tidak bisa menghapus RSVP undangan ini; tidak ada IP mentah di tabel RSVP; daftar publik tidak memuat field internal.

**Acceptance Fase 4**
- RSVP masuk dengan persetujuan tercatat, tampil publik, dibatasi rate limit/anti-bot/panjang.
- Pelanggan bisa melihat rekap dan menghapus entri secara penuh (hard delete) dengan efek langsung di halaman publik.
- Tidak ada data pribadi berlebih (tanpa IP mentah, email, telepon); tautan kebijakan privasi berfungsi; tidak ada tracker pihak ketiga.

**Gate:** test Fase 4 lulus + review diff; pengguna menyetujui lanjut Fase 5.

---

### Fase 5 — Purge otomatis, backup/log, analytics, QA & rilis

**Tujuan:** memenuhi janji retensi 60 hari/30 hari draft, tombstone 410, counter agregat, dan kesiapan rilis.

**Micro-task**
1. **Service purge** (`apps/cms/src/lib/invitations/purge.ts`):
   - `purgeInvitation(invitation, reason)`: ambil foto terkait; untuk setiap media → hapus file semua varian (local/R2 + versi) & purge cache media; hapus Media docs; hapus RSVP (FK cascade atau eksplisit); hapus invitation; tulis tombstone `{customer_slug, purged_at, reason}` bila `published_at != null` (atau pernah publish); tulis audit log agregat tanpa PII konten; invalidasi cache halaman `/undangan/<slug>`; idempoten (jika invitation hilang & tombstone sudah ada → sukses).
   - `purgeExpired(now)`: dalam transaksi/advisory lock (`SELECT pg_advisory_lock(...)` atau lock row `FOR UPDATE SKIP LOCKED` bila memungkinkan via `payload.db`/pool): draft dengan `status=draft` & `updated_at < now - 30 hari` → hard delete tanpa tombstone (hapus media/varian juga); published dengan `purge_at < now` → purge + tombstone; orphan media (field `invitation` menunjuk invitation yang sudah tidak ada / media gagal attach) → hapus; audit logs >90 hari → hapus; catat ringkasan jumlah (tanpa PII) ke log; jika satu item gagal, lanjut item lain, catat gagal, retry berikutnya; if lock taken → return busy.
2. **Endpoint internal** `POST /api/invitations/internal/purge`: cek `Authorization: Bearer <INVITATION_CRON_SECRET>` (constant-time compare); dukung `?dry_run=1` (hanya daftar jumlah, tanpa hapus — untuk verifikasi awal); panggil `purgeExpired`; balas JSON ringkasan + `Cache-Control: no-store`; panggil hanya server-side (tidak lewat proxy Worker publik).
3. **Cron VPS**: template systemd `apps/cms/ops/systemd/kala-invitations-purge.service` + `.timer` (`OnCalendar=*-*-* 02:00:00 Asia/Jakarta`, `Persistent=true`) memanggil `curl` ke endpoint internal dengan secret dari file env terbatas (`EnvironmentFile`/`ExecStart` curl header dari file); alternatif crontab `0 2 * * *`; log ke journald/`/var/log/kala-invitations-purge.log`; healthcheck sederhana (exit code/cek output); dokumentasi instalasi di `docs/runbook-undangan.md`; **jangan** memakai `.github/workflows/scheduled-build.yml` (itu hanya deploy hook).
4. **Backup & log policy**: verifikasi `backup-postgres.sh` aktif & retensi ≤30 hari; tambahkan backup media (`apps/cms/scripts/backup-media.sh` atau perluas runbook) dengan retensi ≤30 hari untuk `apps/cms/public/media` & bucket R2; pastikan log aplikasi/akses tidak memuat token/RSVP/Authorization header (konfigurasi logger; cek konfigurasi Nginx/Caddy di VPS — bila di luar repo, catat sebagai langkah operasional); rotasi log akses ≤30 hari; dokumentasikan di runbook + kebijakan privasi bahwa backup dapat memuat data terhapus sementara dan restore hanya disaster recovery lalu purge diulang.
5. **Counter & analytics** (§10.5 PRD): verifikasi apakah Cloudflare Web Analytics/Logpush tersedia; jika ya, pakai untuk hitungan buka & klik footer (cookieless) dan tampilkan angka bila API/akses memungkinkan; jika tidak, implementasi counter batch: endpoint/DO/KV di edge menampung event `view`/`cta_click` per slug, flush berkala (mis. 5–15 menit atau via Cron Trigger) dengan `UPDATE ... SET view_count = view_count + n` batch — bukan per view; counter ikut terhapus saat purge; klik footer bisa lewat redirect `/undangan/klik/<slug>` atau event beacon same-origin; tidak ada cookie/tracker pihak ketiga; jangan memuat script analytics global di layout undangan.
6. **Uji adversarial lengkap** (PRD §15) sebagai script/checklist: routing/SSR, header/CSP, slug, token, draft/tanggal, nama tamu XSS, field/Maps URL, foto/media, RSVP, akses/privasi, cache/purge, counter, multi-site, mobile WhatsApp in-app. Tambah `tests/e2e/undangan.spec.ts` (Playwright, local) untuk alur utama: admin create → token → editor isi/publish → publik tampil → RSVP → rekap → hapus → purge `dry_run` & nyata di DB test.
7. **Runbook & rilis**: `docs/runbook-undangan.md` (arsitektur singkat, env, cara install timer, dry-run purge, restore + re-purge, rotasi secret, audit log cleanup, Troubleshooting 410/404/cache/OG); perbarui `docs/runbook-teknis.md` (bagian undangan, backup media); checklist rilis (env terpasang, migrasi produksi setelah backup, smoke test, monitoring log job, URL footer CTA, halaman privasi terbit).
8. **Monitoring**: log job purge (jumlah draft/published/orphan/media gagal), alert sederhana (cron gagal → cek journal/exit; opsional notifikasi Telegram yang sudah ada di env CMS), endpoint healthcheck internal? opsional `/api/invitations/internal/health` dengan secret.

**Acceptance Fase 5**
- Cron menghapus draft >30 hari & published `purge_at` (tanggal acara + 60 hari WIB) termasuk semua foto/varian/versi R2/cache CDN, RSVP, counter; tombstone tersimpan; URL publik 410; link edit invalid; slug terkunci; cron idempoten, ber-lock, berlog, retry harian; dry-run tidak mengubah data.
- Backup Postgres/media & access log ≤30 hari; prosedur restore + purge ulang terdokumentasi; log aplikasi tanpa token/isi RSVP.
- Buka/klik tercatat agregat tanpa identitas tamu & tanpa `UPDATE` DB per view; counter terhapus saat purge.
- Seluruh acceptance criteria PRD §13 & skenario §15 lulus; halaman berfungsi di in-app browser WhatsApp.

**Gate rilis:** semua acceptance lulus + review diff + backup pra-migrasi produksi + persetujuan pengguna.

---

## 5. Strategi pengujian & gerbang regresi

| Level | Alat/Lokasi | Cakupan |
|---|---|---|
| Unit CMS | `tsx` script `apps/cms/src/scripts/test-invitations-*.ts` (pola `test:role`) | WIB/tanggal, slug, token/hash, validator field/Maps, DTO publik tanpa field sensitif |
| Integrasi CMS | script dengan DB lokal/staging (pola `test:integration`) | CRUD admin + role, endpoint internal (auth proxy key), publish/ubah tanggal, RSVP/consent/hard delete, purge dry-run & nyata, media delete varian |
| Unit/komponen web | test util di `apps/web-kala/src/lib/invitations/*.test.ts` bila ditambah script `tsx` | slug tamu, format tanggal, sanitasi URL, CSP builder |
| E2E | Playwright `tests/e2e/undangan.spec.ts` (dev lokal; CMS+web) | alur admin→editor→publik→RSVP→rekap→hapus, header/no-tracker, XSS nama tamu, 404/410, upload foto EXIF |
| Regresi existing | `npm run build`, `npm run build:cms`, `npm run test:role`, `npm run test:validation`, `npm run test:smoke` (bila relevan) | Situs KalaWeb lama tidak berubah; build multi-site (bila ada env) tetap lulus |
| Manual/adversarial | Checklist PRD §15 + preview WhatsApp | In-app browser WhatsApp, layar 360px, OG, cache, aksesibilitas dasar |

Prinsip gate: setiap fase harus lulus test baru + regresi yang relevan, dan **tidak ada test yang dihapus/dilemahkan** untuk meloloskan gate. Untuk perubahan yang menyentuh skema, migrasi diuji naik & turun di DB lokal/staging sebelum produksi.

---

## 6. Kompatibilitas & risiko implementasi

| Risiko | Mitigasi di rencana |
|---|---|
| Mode deploy produksi ternyata Pages vs Workers/Assets berbeda dari `wrangler.jsonc` | Fase 0 memastikan; middleware & route SSR dibuat mengikuti mekanisme yang benar-benar aktif; tidak mengubah SSR jadi statis |
| `_headers` tidak berlaku untuk SSR, CSP global longgar | Semua header `/undangan/*` dari middleware/Worker; test header otomatis |
| `BaseLayout`/`global.css` membawa tracker/font eksternal | Layout & CSS undangan terpisah; font self-host; test larangan domain tracker di HTML |
| Token bocor lewat Referer/log | Token hanya di fragmen + header API; `no-referrer`/`no-store`; test assert token tidak masuk URL request |
| Upload media token bisa melewati access control | Endpoint memverifikasi token dulu, lalu Local API `overrideAccess: true`; tidak membuka route create Media ke publik; test IDOR |
| Penghapusan media tidak menghapus varian/R2 versi | Helper delete eksplisit + verifikasi storage + purge CDN; dry-run & test; R2 versioning dicek Fase 0 |
| R2 belum aktif / berbeda antar-env | Helper menangani local disk & R2; staging test; runbook |
| Cache Cloudflare basi setelah edit/hapus | Invalidasi URL saat publish/edit/hapus/RSVP; TTL publik pendek sebagai fallback; test <1 menit bila API tersedia |
| Cron VPS tidak tersedia/gagal | systemd timer + retry harian + log; alternatif Cloudflare Cron Trigger ke endpoint internal; dry-run |
| Nama tamu di URL masuk access log | Rotasi log ≤30 hari, tidak dipakai analitik; canonical/analytics tanpa nama tamu |
| Route dinamis bentrok `[slug].astro` | Prefix `/undangan`; route statis `undangan/edit`; test `/undangan/*` & route lama |
| Route undangan muncul di site iklan | Middleware guard + prune non-main; test build site non-main |
| Backup menghidupkan data terhapus | Backup ≤30 hari; restore hanya disaster recovery + purge ulang; dokumentasi privasi |
| Perubahan tanggal memperpanjang retensi berulang | Audit log perubahan tanggal; admin bisa hapus kapan saja; pelanggan tidak bisa ubah tanggal setelah acara lewat |
| Counter membebani DB | Edge analytics atau buffer batch; tanpa UPDATE per view |
| Migrasi Payload bentrok dengan skema existing | Nama migrasi unik + timestamp; uji lokal/staging; backup sebelum migrasi produksi |
| Cakupan fase melebar | FR-E8 di Fase 4; counter/backup/cron di Fase 5; setiap fase punya gate persetujuan |

---

## 7. Jawaban pemilik produk (2026-12-27)

| # | Pertanyaan | Jawaban / keputusan |
|---|---|---|
| 1 | Alamat undangan | **Ya**: `/undangan/<slug yang ditulis admin>/<nama penerima undangan>`; slug ditentukan admin saat membuat undangan, segmen nama penerima dari tautan/URL |
| 2 | Deploy web | **Ikuti arsitektur sekarang**: Astro + adapter Cloudflare yang sudah berjalan (route SSR yang ada terbukti aktif di produksi — lihat laporan Fase 0); tidak mengganti pipeline deploy |
| 3 | Penyimpanan foto | **Disk VPS** (paling sederhana, tanpa ketergantungan R2); wajib dikompres kuat: WebP maks 1600 px, kualitas ±80–82, varian `thumbnail`/`hero`; batas ukuran per file; backup media ≤30 hari |
| 4 | Cache purge | **Boleh** menambah/menggunakan izin Cloudflare cache purge; bila izin belum tersedia, pakai TTL pendek (perubahan ≤60 detik) |
| 5 | Anti-bot RSVP | **Honeypot + rate limit** dulu (Cloudflare/Worker); Turnstile diaktifkan bila tersedia |
| 6 | Statistik | **Cloudflare Web Analytics** (cookieless) untuk buka/klik; fallback counter batch bila tidak tersedia |
| 7 | Desain & font | **Gunakan aset yang ada**: logo Kala, palet Tailwind Kala (`#FFBE9C`, `#FFF9F4`, `#4B2E22`, `#B3471E`, dll), font Fredoka & Nunito di-self-host (OFL, belum ada file font di repo — diunduh saat implementasi); desain awal dibuat lalu di-approve tim Kala |
| 8 | Akses VPS | **Diizinkan** untuk pasang cron/systemd, atur log & backup (dijalankan di Fase 5 / operasional) |
| 9 | Kebijakan privasi | **Saya siapkan draf teks**; admin Kala yang publish ke halaman CMS `/kebijakan-privasi` |
| 10 | Staging | **Cukup lokal** untuk pengujian; produksi hanya dry-run terbatas |
| 11 | Tanggal acara lewat | **Admin punya akses edit semuanya** (termasuk tanggal lampau) dengan peringatan UI + audit log; pelanggan tetap tidak bisa mengubah tanggal ke tanggal lampau |
| 12 | Eksekusi | **Jalankan** mulai Fase 0 (read-only), lalu satu fase per persetujuan |

Catatan turunan:
- Batas foto per undangan tetap 3; karena disk VPS, hapus file wajib menghapus original + `thumbnail` + `hero` di `public/media` (atau volume Docker `cms_media`) dan membersihkan cache CDN/Cloudflare.
- Backup media harus mencakup volume Docker `cms_media` (bukan hanya path host) — lihat laporan Fase 0.

---

## 8. Estimasi urutan kerja & deliverable per fase

| Fase | Deliverable utama | Perkiraan kompleksitas |
|---|---|---|
| 0 | Laporan verifikasi + keputusan final | Rendah (read-only) |
| 1 | Koleksi, migrasi, endpoint admin/internal, UI token, test | Sedang–tinggi |
| 2 | Middleware/header, `InvitationLayout`, route publik SSR, template, test | Sedang |
| 3 | Editor + proxy API, upload media + sharp + varian + CDN, publish, test | Tinggi |
| 4 | RSVP + persetujuan + anti-spam + rekap/hapus + legal, test | Sedang–tinggi |
| 5 | Purge service, cron VPS, backup/log, analytics/counter, E2E, runbook | Sedang–tinggi |

---

## 9. Yang secara eksplisit TIDAK dilakukan

- Tidak menyalin/meniru kode atau lisensi WeddingPress; tidak memasang plugin di KalaWeb.
- Tidak menyentuh `wa-clinic-bot`, WAHA, atau pengiriman WhatsApp otomatis.
- Tidak membuat pendaftaran publik, payment, multi-template, atau penyimpanan nama tamu di DB.
- Tidak memakai `BaseLayout`, GTM/GA/Meta/TikTok/Clarity, `tracker.js`, Navbar/Footer situs, WA floating/sticky di halaman undangan/editor.
- Tidak menyimpan token edit di path/query atau log; tidak memakai soft delete RSVP.
- Tidak menjadikan route undangan sebagai halaman statis/prerender atau menambah D1 untuk rilis pertama.
- Tidak mengubah perilaku/test existing di luar yang diperlukan, dan tidak menghapus test untuk meloloskan gate.
- Tidak mengeksekusi Fase 1 sebelum laporan Fase 0 & jawaban §7 disetujui.

