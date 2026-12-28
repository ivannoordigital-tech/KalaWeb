# Runbook — Undangan Digital Kala (Fase 1, 2, 3, 4 & 5)

> **Status:** Fase 1 (fondasi data, akses, token & admin), **Fase 2** (halaman publik SSR
> `/undangan/<slug>[/<nama-tamu>]`, header keamanan & CSP — lihat §10), **Fase 3**
> (editor pelanggan `/undangan/edit#<token>`, upload/hapus foto aman + `sharp` + varian,
> publish, link tamu, invalidasi cache — lihat §11), **Fase 4** (RSVP publik + persetujuan
> privasi, daftar RSVP publik, anti-spam/rate limit/honeypot/Turnstile opsional, rekap &
> hard delete RSVP di editor / FR-E8, draf kebijakan privasi — lihat §12), dan **Fase 5**
> (purge otomatis draft 30 hari / published 60 hari + tombstone, endpoint internal cron &
> health, systemd timer VPS, backup media volume `cms_media` + rotasi log ≤30 hari, counter
> batch + route klik footer, E2E opt-in, QA checklist & checklist rilis — lihat §13) selesai
> di kode sesuai `docs/plans/RENCANA_IMPLEMENTASI_UNDANGAN_DIGITAL_KALA_2026-12-27.md`.
> Deploy/migrasi produksi, pemasangan timer di VPS, dan uji live (DB nyata, Turnstile,
> WhatsApp in-app, Playwright E2E) tetap langkah operasional yang wajib dijalankan saat rilis
> (lihat checklist §13.12) dan **belum** diklaim sudah dilakukan dari repo.

## 1. Yang tersedia di Fase 1

- Koleksi Payload (menu admin **Undangan**, hanya role `superadmin`/`operator`):
  - `invitations` — data undangan (draft/published, slug unik, hash token edit, field acara + field opsional `tagline`/`quote_text`/`quote_source`/`dress_code`, foto 0–6, template `kala-01`..`kala-08`, tanggal purge/draft).
  - `invitation-rsvps` — fondasi RSVP (read/delete admin; tulis hanya endpoint internal Fase 4).
  - `invitation-tombstones` — kunci slug + penanda 410 (hanya slug, waktu purge, alasan).
  - `invitation-audit-logs` — audit operasional (tanpa token asli / PII tamu).
- Field `media.invitation` (relasi opsional ke undangan, hanya terbaca user login).
- Endpoint admin:
  - `POST /api/invitations/admin/create`
  - `POST /api/invitations/admin/regenerate-token`
  - `POST /api/invitations/admin/delete`
- Endpoint internal CMS (header `X-Kala-Proxy-Key`):
  - `GET /api/invitations/public/by-slug?slug=...`
  - `GET /api/invitations/editor/session` (`Authorization: Bearer <token>`)
  - `PATCH /api/invitations/editor/session`
  - `POST /api/invitations/editor/publish`

## 2. Environment variables

### `apps/cms/.env`

| Nama | Wajib | Keterangan |
|---|---|---|
| `INVITATION_INTERNAL_SECRET` | Ya (Fase 1 internal endpoint) | Secret `X-Kala-Proxy-Key` dari Worker/backend ke CMS; minimal 32 karakter acak. Sama persis dengan web. Jika kosong, endpoint internal menolak 503. |
| `INVITATION_TOKEN_PEPPER` | Ya di produksi | Pepper HMAC-SHA256 token edit; minimal 32 karakter acak. Di dev/test non-produksi ada fallback dengan peringatan (jangan dipakai di produksi). |
| `INVITATION_CRON_SECRET` | Disiapkan (Fase 5) | Secret endpoint cron purge internal. |
| `INVITATION_PUBLIC_BASE_URL` | Opsional | Base URL link edit publik. Fallback `FRONTEND_URL`, lalu `https://kalababyspa.com`. |

### `apps/web-kala/.env` (Worker/Cloudflare)

| Nama | Keterangan |
|---|---|
| `INVITATION_INTERNAL_SECRET` | Harus sama persis dengan `INVITATION_INTERNAL_SECRET` di CMS. |

Jangan menulis nilai secret asli ke repo/`.env.example`; isi lewat secret store/dashboard.

## 3. Cara membuat undangan (admin)

1. Login admin CMS (`https://admin.kalababyspa.com/admin`) dengan role **superadmin** atau **operator**.
2. Buka menu **Undangan** → halaman daftar `invitations`.
3. Isi panel **Buat Undangan Baru**: `Nama Pelanggan` + `Slug Pelanggan` (huruf kecil, angka, tanda hubung; 3–40 karakter; tidak boleh kata/route terlarang; unik terhadap undangan aktif **dan** tombstone).
4. Klik **+ Buat undangan**. Sistem membuat dokumen draft + token acak + hash, lalu menampilkan **modal link edit sekali tampil**:
   `https://<domain>/undangan/edit#<token>`
5. Klik **Salin link edit** dan kirimkan ke pelanggan. Tutup modal setelah disalin.

> **Catatan create standar Payload:** tombol "Create" bawaan Payload sengaja ditolak server (pesan
> error mengarahkan ke panel "Buat undangan") agar tidak pernah ada undangan tanpa token. Selalu
> gunakan panel/form "Buat Undangan Baru" di atas daftar.

### Catatan field & validasi

- `event_date` disimpan sebagai teks `YYYY-MM-DD` (zona WIB), boleh kosong saat draft, wajib saat publish.
- Batas panjang: judul 120, nama 80, lokasi 120, teks pembuka/ucapan/penutup 1000, tagline 100, kutipan 300, sumber kutipan 80, dress code 120, nama tamu RSVP 80, ucapan RSVP 500.
- `maps_url` hanya `https://` dengan host: `maps.app.goo.gl`, `goo.gl`, `maps.google.*` (mis. `maps.google.com`, `maps.google.co.id`), atau `google.*/maps`. `javascript:`, `data:`, `http://` ditolak.
- `event_time` opsional, dinormalisasi ke `HH.mm` (24 jam, mis. `09.30`).
- Semua teks disimpan polos tanpa HTML (escaping output di fase render).
- Foto maksimal 6 (relasi ke `media`); upload khusus editor lewat endpoint Fase 3.

## 4. Regenerate link edit & hapus undangan

- **Buat ulang link edit** (tombol aksi di daftar): token lama langsung tidak berlaku; token baru tampil sekali di modal. Disarankan bila link hilang/dicurigai bocor.
- **Hapus undangan** (tombol aksi dengan konfirmasi): hard delete data + media doc terkait + RSVP (FK cascade).
  - Undangan yang **pernah publish** (`published_at` ada / status `published`) → ditulis tombstone `{ customer_slug, purged_at, reason: 'deleted_admin' }`; slug terkunci permanen dan URL lama akan mengembalikan 410 (halaman publik Fase 2).
  - Draft yang dihapus **tidak** membuat tombstone (slug boleh dipakai lagi).
  - Invalidasi cache halaman/media (Cloudflare purge URL) sudah tersedia (lihat §11.5).

## 5. Arti status & tanggal

| Field | Arti |
|---|---|
| `status` | `draft` (belum tampil publik, belum punya `purge_at`) atau `published` (tayang bila Fase 2 aktif). Status hanya berubah lewat endpoint publish/purge. |
| `event_date` | Tanggal acara `YYYY-MM-DD` (WIB). Publish mensyaratkan `event_date >= todayWib()`. |
| `published_at` | Diisi sekali saat pertama kali published; tidak berubah saat edit berikutnya. |
| `purge_at` | `event_date + 60 hari` pukul 23:59:59 WIB (akhir hari ke-60). Kosong saat draft. Dihitung ulang bila admin atau pelanggan mengubah `event_date` saat published. |
| `draft_expires_at` | Saat draft: `sekarang + 30 hari` (diperbarui setiap perubahan). Kosong saat published. Cron purge harian (§13) menghapus draft yang lewat. |
| `edit_token_hash` | Hash HMAC-SHA256 token edit. Tidak pernah dikembalikan API/`find` admin; token asli hanya ada di link saat create/regenerate. |

Aturan tanggal:
- **Pelanggan** (endpoint editor): saat published hanya boleh mengubah `event_date` ke tanggal `>= hari ini WIB`. Jika tanggal acara sudah lewat, pelanggan tidak bisa mengubah tanggal (hubungi admin). Publish selalu menolak tanggal lampau. **Draft** boleh disimpan tanpa tanggal (kosong/null), tetapi bila tanggal diisi maka tidak boleh tanggal lampau (hari ini WIB) — ditolak 400 di server dan ditandai di validasi klien (pasca-review H-4).
- **Admin**: boleh mengubah semua field termasuk tanggal lampau (dengan peringatan di form); setiap perubahan tanggal dicatat di `invitation-audit-logs` (`action: date_changed`, tanggal lama/baru, aktor, status publish).
- `slug` (`customer_slug`) tidak dapat diubah setelah published (ditegakkan di hook).

## 6. Endpoint internal (kontrak singkat)

Semua endpoint internal dilindungi `X-Kala-Proxy-Key` (constant-time compare dengan `INVITATION_INTERNAL_SECRET`; env kosong → 503) dan selalu `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`.

- `GET /api/invitations/public/by-slug?slug=...`
  - `200 { status: 'ok', invitation: { ...DTO publik tanpa hash/data internal } }`
  - `404 { status: 'not_found' }` (tidak ada / draft / slug tidak valid)
  - `410 { status: 'gone' }` (tombstone / sudah lewat `purge_at`)
- `GET /api/invitations/editor/session` (`Authorization: Bearer <token>`)
  - `200 { status: 'ok', invitation: { ...data editor, purge_at, draft_expires_at, photos, status, rsvp_count, today } }`
  - `401 { error: 'Link edit tidak berlaku.' }` untuk token kosong/salah/undangan terhapus
- `PATCH /api/invitations/editor/session` — body hanya field yang diizinkan: `template_id` (salah satu `kala-01`..`kala-08`), `event_title`, `celebrated_name`, `event_date`, `event_time`, `location_name`, `maps_url`, `opening_text`, `greeting_text`, `closing_text`, `tagline`, `quote_text`, `quote_source`, `dress_code`. Field lain (termasuk `customer_slug`, `status`, `edit_token_hash`, field sistem) ditolak 400.
- `POST /api/invitations/editor/publish` — validasi field wajib + `event_date >= todayWib()`; set `published`, `published_at` sekali, `purge_at`, null `draft_expires_at`; tolak tanggal lampau.

## 7. Migrasi & pengujian

- Migrasi: `apps/cms/src/migrations/20261227_120000_add_invitations.ts` (fondasi) dan `apps/cms/src/migrations/20261228_120000_add_invitation_fields.ts` (kolom opsional `tagline`/`quote_text`/`quote_source`/`dress_code`; terdaftar di `migrations/index.ts`).
- Di DB lokal/staging (jangan produksi tanpa backup & persetujuan):
  ```powershell
  cd apps/cms
  npx payload migrate            # naik
  npx payload migrate:down       # turun 1 migrasi (verifikasi rollback)
  npx payload migrate            # naik lagi
  ```
- Regenerate tipe & importMap (bila mengubah koleksi/komponen admin):
  ```powershell
  npm run generate:types --workspace=cms-kala
  npm run generate:importmap --workspace=cms-kala
  ```
- Test Fase 1 (tanpa DB; integrasi DB di-skip otomatis bila PostgreSQL lokal tidak aktif):
  ```powershell
  npm run test:invitations:phase1 --workspace=cms-kala
  npm run test:role --workspace=cms-kala
  ```
- `db.push` tetap `false` (`payload.config.ts`); perubahan skema hanya lewat migrasi.

## 8. Peran & keamanan

- Hanya role `superadmin` dan `operator` yang bisa mengakses menu, koleksi, dan endpoint admin Undangan; role lain 403, tanpa login 401.
- Endpoint admin selalu memeriksa `req.user` + role; tidak pernah mengembalikan `edit_token_hash`.
- `edit_token_hash` field-level access `read/create/update = false` dan `hidden: true`.
- Token edit: 32 byte acak base64url; disimpan HMAC-SHA256 + pepper; perbandingan constant-time.
- Audit log (`invitation-audit-logs`) hanya menyimpan meta terbatas (tanggal lama/baru, status, jumlah hapus, alasan) tanpa token/PII tamu.

## 9. Catatan Fase 1 (sudah dilengkapi Fase 2–5)

> Poin-poin yang dulu tercantum "belum ada" di Fase 1 kini sudah tersedia: halaman publik
> SSR & header keamanan (§10), editor + media + publish (§11), RSVP + rekap/hard delete
> (§12), serta cron purge/backup/log/counter (§13).

- Halaman publik SSR `/undangan/[...slug]` & header keamanan → §10.
- Editor pelanggan `/undangan/edit#<token>`, upload foto + `sharp`/varian/CDN → §11.
- RSVP publik + rekap/hard delete oleh pelanggan → §12.
- Cron purge otomatis, endpoint cron, backup/log, counter agregat → §13.

---

## 10. Fase 2 — Halaman publik SSR, personalisasi tamu & header keamanan

> **Status:** Fase 2 selesai di kode. Editor pelanggan `/undangan/edit#<token>` ada di
> §11, RSVP publik/daftar RSVP di §12, serta counter/purge otomatis di §13. Perbaikan
> pasca-review (guest URL `no-store`, media `invitation.photos`, `INVITATION_MEDIA_DIR` /
> health `mediaStorage`, purge gagal parsial HTTP 500, tanggal draft pelanggan, tolak
> tautan di ucapan RSVP) tercatat di bagian terkait & `docs/undangan-qa-checklist.md`.

### 10.1 Route publik

- `GET /undangan/<slug-pelanggan>` → sapaan umum (`Kepada Yth. Bapak/Ibu/Saudara/i`).
- `GET /undangan/<slug-pelanggan>/<nama-tamu>` → sapaan personal (`Kepada Yth. <Nama Tamu>`).
  Nama tamu **hanya** mengubah sapaan di tampilan: tidak dikirim ke CMS, tidak disimpan,
  tidak masuk canonical/OG, dinormalisasi (`a-z0-9` + strip, maks 60 karakter, Title Case).
  Segmen tamu kosong setelah normalisasi → kembali ke sapaan umum.
- Status HTTP:
  - `200` — undangan `published` dan belum melewati `purge_at`.
  - `404` — draft, slug tidak dikenal, slug tidak valid/reserved (`edit`, `undangan`, dll.),
    0 segmen, >2 segmen, `%2F`, `..`, encoding rusak.
  - `410` — tombstone atau `purge_at` sudah lewat (`Undangan Sudah Berakhir`, tanpa data).
  - `503` — `INVITATION_INTERNAL_SECRET` belum diset atau CMS gagal/timeout (±5 detik),
    halaman ramah tanpa detail internal.
- Route `src/pages/undangan/[...slug].astro` memakai `export const prerender = false`
  (SSR Worker) dan memanggil CMS internal `GET /api/invitations/public/by-slug?slug=...`
  dengan `X-Kala-Proxy-Key: <INVITATION_INTERNAL_SECRET>` dari env runtime.
- Data foto hanya dari DTO (maks 6), `hero_url`/`url` diresolusi ke origin media; URL
  tidak valid/`javascript:` dibuang. Tombol **Buka Lokasi** hanya dirender bila
  `maps_url` lolos allowlist `https://` Google Maps (sama dengan validasi CMS).
- Template: registry `apps/web-kala/src/components/invitations/InvitationTemplate.astro` memilih 8 template orisinal Kala (`kala-01` Kala Lembut, `kala-02` Kala Malam, `kala-03` Kala Klasik, `kala-04` Kala Editorial, `kala-05` Kala Botanikal, `kala-06` Kala Atelier, `kala-07` Kala Romantis, `kala-08` Kala Sinematik) lewat komponen bersama `templates/InvitationSections.astro` + file `templates/Kala*.astro`; ID tidak dikenal fallback ke `kala-01`. Layout `src/layouts/InvitationLayout.astro`, CSS `src/styles/invitation.css` (varian tema `[data-template]`/`.inv--kala-0X`).
  Tidak memakai `BaseLayout`/`global.css`, tanpa Navbar/Footer situs, tanpa WA floating,
  tanpa `set:html`, tanpa script tracker/inline. Footer memuat "Undangan digital oleh Kala"
  + link CTA dari `PUBLIC_UNDANGAN_CTA_URL` (fallback `https://kalababyspa.com/`).
- UI/UX template (upgrade pasca-Fase 5 + 8 template v1.2): cover gate fixed full-viewport (100svh/dvh,
  z-index tinggi) yang mengunci scroll halaman lewat CSS `:has(.inv-cover:not(.is-opened):not([hidden]))`
  (`overflow: hidden` pada html/body; halaman status 404/410/503 tanpa cover tidak terkunci).
  Tombol **Buka Undangan** (`href="#konten-undangan"`; JS bundled
  `src/scripts/undangan-invitation.ts` menambah `is-opened`, menyembunyikan cover, membuka
  kunci scroll, lalu fokus ke konten; `:has(#konten-undangan:target)` menjadi fallback tanpa
  JS; tanpa localStorage/cookie sehingga reload kembali ke cover). Urutan: navigasi anchor sticky → Pembuka → Profil "Yang Dirayakan"
  → Detail Acara + countdown WIB (elemen `data-countdown` + `data-event-start` ISO turunan
  `view.eventStartIso`; fallback tanpa JS = tanggal/jam statis; lewat waktu → "Acara telah
  berlangsung") → Ucapan & Doa → Galeri (sisa foto ≤5 dari total 6, lightbox `<dialog>` dengan
  fallback tautan tab baru) → RSVP (`RsvpForm`/`RsvpList` tidak berubah kontraknya) →
  Penutup → Footer. Semua interaksi memakai modul TS bundled (CSP `script-src 'self'`),
  teks via `textContent`, tanpa audio/video/iframe/tracker.
- Penting (CSP & inline script): Astro meng-inline script client yang kecil (<4 KB) bila
  bundle-nya tanpa import. Karena itu `src/scripts/undangan-invitation.ts` mengimpor helper
  bersama (`format.ts`) agar Vite memecah chunk dan script tetap eksternal
  `/_astro/InvitationTemplate...js`. Setelah build, pastikan file tersebut ada dan HTML SSR
  hanya memuat `<script type="module" src="/_astro/...">` (tanpa isi `<script>` inline).
  Uji SSR lokal: mock CMS + `npx wrangler dev --port 4323 --var PAYLOAD_URL:... --var
  INVITATION_INTERNAL_SECRET:... --var SITE_SLUG:main` di `apps/web-kala`.

### 10.2 Header keamanan & CSP (dipasang middleware)

`public/_headers` Cloudflare **tidak berlaku** untuk respons SSR (bukti laporan Fase 0),
jadi `apps/web-kala/src/middleware.ts` memasang header langsung pada respons `/undangan*`
melalui `src/lib/invitations/headers.ts`:

| Header | Nilai |
|---|---|
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains; preload` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `no-referrer` |
| `X-Robots-Tag` | `noindex, nofollow` |
| `Permissions-Policy` | `geolocation=(), camera=(), microphone=()` |
| `X-Frame-Options` | `DENY` |
| `Content-Security-Policy` | `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: <origin-media>; font-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'self'; object-src 'none'` |

- `<origin-media>` = origin dari `MEDIA_CDN_URL` → `PUBLIC_MEDIA_URL` → `PAYLOAD_URL` →
  fallback `https://admin.kalababyspa.com`.
- Bila `PUBLIC_TURNSTILE_SITE_KEY` diisi (Fase 4), CSP halaman publik menambah
  `https://challenges.cloudflare.com` di `script-src`, `connect-src`, dan `frame-src`.
  CSP editor/404/410 tidak menambah Turnstile.
- `Cache-Control` (strategi pasca-review C-3):
  - halaman dasar 1 segmen `/undangan/<slug>` `200` → `public, max-age=0, s-maxage=60, stale-while-revalidate=300` (di-purge URL saat edit/publish/hapus/RSVP); CSP tetap sama;
  - halaman publik dengan segmen nama tamu `/undangan/<slug>/<nama-tamu>` `200` → **`no-store`**
    (URL per tamu adalah cache key terpisah dan tidak di-purge satu per satu; selalu SSR segar
    sehingga edit/hapus RSVP/410 langsung terlihat; CSP/header keamanan sama dengan halaman publik);
  - editor/API, `404`, `410`, `503`, error → `no-store`.
- `_headers` global situs lama tidak diubah. Pages `/undangan/*` tidak memuat tracker
  (GTM/GA/Meta/TikTok/Clarity/`tracker.js`) atau `BaseLayout`.
- Error tak terduga di route undangan ditangkap middleware → `500` generik tanpa stack.
- Catatan: bila layer aset Cloudflare menolak URL dengan pola tertentu sebelum Worker
  berjalan (mis. path ter-encode mengandung `<img src=x`), respons yang keluar adalah
  `404.html` statis situs; payload tidak pernah direfleksikan. Route undangan valid
  selalu melewati middleware.

### 10.3 Multi-site guard

- Semua `/undangan` & `/undangan/*` hanya dilayani bila `SITE_SLUG` (env runtime Worker,
  fallback `import.meta.env`/`process.env`, default `main`) bernilai `main`.
- Site lain → `404` generik (minimal HTML, `no-store`, header keamanan) dari middleware;
  route lain tidak terpengaruh.
- `astro.config.mjs`: `undangan` ditambahkan ke daftar prune site non-main dan filter
  sitemap mengecualikan `!page.includes('/undangan')`. `robots.txt` tidak memblokir
  `/undangan` (noindex lewat header/meta).

### 10.4 Environment variables tambahan (Worker)

| Nama | Wajib | Keterangan |
|---|---|---|
| `INVITATION_INTERNAL_SECRET` | Ya | Sama persis dengan CMS; kosong → halaman 503 ramah (tidak memanggil CMS). |
| `PAYLOAD_URL` | Ya (fallback `https://admin.kalababyspa.com`) | Basis URL CMS untuk fetch internal. |
| `MEDIA_CDN_URL` / `PUBLIC_MEDIA_URL` | Opsional | Origin media untuk resolusi URL foto & CSP `img-src`. |
| `PUBLIC_UNDANGAN_CTA_URL` | Opsional | Link CTA footer; harus `https://`; fallback `https://kalababyspa.com/`. |
| `PUBLIC_TURNSTILE_SITE_KEY` | Opsional (Fase 4) | Bila diisi, CSP publik mengizinkan domain Turnstile. |
| `SITE_SLUG` | Opsional (default `main`) | Bukan `main` → semua `/undangan*` 404. |

Jangan menulis nilai secret asli ke repo/`.env.example`; set lewat dashboard/secret store.

### 10.5 Font self-host

- File di `apps/web-kala/public/fonts/`: `cormorant-garamond-latin.woff2` (serif display,
  weight 500–600, fallback `Georgia, serif`), `pinyon-script-latin.woff2` (aksen script OFL untuk Kala Romantis), `fredoka-latin.woff2`,
  `fredoka-latin-ext.woff2`, `nunito-latin.woff2`, `nunito-latin-ext.woff2`, lisensi
  `OFL-CormorantGaramond.txt`, `OFL-Fredoka.txt`, `OFL-Nunito.txt`, `OFL-PinyonScript.txt`, dan catatan sumber di
  `README.md`.
- `@font-face` ada di `src/styles/invitation.css`; preload 3 file latin (Cormorant
  Garamond, Fredoka, Nunito) di `InvitationLayout.astro`. Tidak ada permintaan ke Google
  Fonts. Judul/serif memakai Cormorant Garamond; body, label kecil, dan tombol tetap
  Nunito/Fredoka.
- Menambah/mengganti font: letakkan WOFF2 di `public/fonts/`, perbarui `@font-face` &
  daftar `preload`, sertakan file lisensi, lalu jalankan unit test + build.

### 10.6 Cara uji lokal

1. Unit test helper (tanpa DB/CMS):
   ```powershell
   npm run test:invitations:web
   ```
2. Uji SSR dengan mock CMS lokal + Astro dev:
   - Jalankan server HTTP lokal yang melayani `GET /api/invitations/public/by-slug?slug=...`
     dengan header `X-Kala-Proxy-Key` (200 `{ status:'ok', invitation }`, 404 `not_found`,
     410 `gone`).
   - Buat `apps/web-kala/.dev.vars` sementara (jangan di-commit):
     ```dotenv
     PAYLOAD_URL=http://127.0.0.1:4311
     INVITATION_INTERNAL_SECRET=test-secret
     SITE_SLUG=main
     ```
   - `npm run dev --workspace=web-kala -- --port 4322 --host 127.0.0.1` lalu `curl`:
     `/undangan/<slug>`, `/undangan/<slug>/<tamu>`, slug draft/unknown (404), tombstone (410),
     `/undangan/edit` (404), dan ubah `SITE_SLUG=ads` untuk menguji guard (404).
   - Hapus `.dev.vars` setelah selesai.
3. Alternatif mendekati produksi: setelah build, `npx wrangler dev --port 4323 --ip 127.0.0.1
   --var PAYLOAD_URL:http://127.0.0.1:4311 --var INVITATION_INTERNAL_SECRET:test-secret
   --var SITE_SLUG:main` dari `apps/web-kala` (tanpa deploy).
4. Cek header (`curl -i`): HSTS, CSP tanpa tracker, `Referrer-Policy: no-referrer`,
   `X-Robots-Tag: noindex, nofollow`, `Cache-Control` sesuai status; cek HTML tidak memuat
   `<script>`/`<style>` inline, OG absolut, canonical tanpa nama tamu.

### 10.7 Batasan & catatan

- Preview WhatsApp memerlukan deploy ke domain publik/staging; pengujian lokal hanya
  memverifikasi tag `og:title`, `og:description`, `og:image` absolut, `og:url` canonical,
  `og:type=website`, dan `twitter:card`. Crawler WhatsApp melakukan cache agresif; setelah
  perubahan konten, cache crawler bisa tertunda (invalidasi URL Cloudflare tidak
  mengosongkan cache crawler).
- `/undangan/edit`, proxy `/undangan/api/*`, upload media, RSVP, analytics/counter, dan
  cron purge sudah diimplementasikan pada Fase 3–5 (lihat §11–§13). Cache halaman tamu
  `/undangan/<slug>/<tamu>` memakai `no-store` (pasca-review C-3).
- Build `web-kala` pada saat Fase 2 dijalankan terhenti pada prerender halaman blog lama
  karena data artikel CMS produksi (`keywords` berupa string) tidak cocok dengan kode lama
  yang mengharapkan array; kegagalan ini terbukti pre-existing (terjadi juga tanpa seluruh
  perubahan Fase 2) dan di luar cakupan Fase 2.

---

## 11. Fase 3 — Editor pelanggan, token fragmen, media & publish

> **Status:** Fase 3 selesai di kode. RSVP publik + rekap/hapus RSVP (FR-E8) baru
> dikerjakan di **Fase 4**; cron purge otomatis/backup/analytics di **Fase 5**.
> Foto disimpan di **disk VPS** (`apps/cms/public/media`, volume Docker `cms_media`);
> **R2 tidak dipakai** untuk undangan.

### 11.1 Alur editor pelanggan

1. Admin membuat/regenerate link edit → `https://<domain>/undangan/edit#<token>`.
   Token **hanya di fragmen URL** (43 karakter base64url = 32 byte acak); fragmen tidak
   dikirim ke server pada request halaman sehingga tidak masuk access log/Referer.
2. `GET /undangan/edit` (SSR, `prerender = false`) mengembalikan **shell kosong** tanpa
   data undangan/token di HTML awal. Layout `EditorLayout.astro` + CSS `editor.css`
   (font self-host, mobile-first, tanpa `BaseLayout`/tracker/Navbar/Footer situs/WA/ConsentBanner).
3. Skrip terbundel Astro (`src/scripts/undangan-editor.ts`) membaca `location.hash.slice(1)`,
   memvalidasi format token (`^[A-Za-z0-9_-]{43}$`):
   - format kosong/salah → tampilkan **"Link edit tidak berlaku"** tanpa request API;
   - token salah/kedaluwarsa/di-regenerate (401/404) → pesan sama;
   - token hanya disimpan di variabel modul, **tidak** di localStorage/sessionStorage/cookie/DOM
     dan tidak pernah masuk URL/query/log.
4. Klien memanggil API same-origin `/undangan/api/editor/*` dengan header
   `Authorization: Bearer <token>`, `credentials: 'omit'`, `cache: 'no-store'`,
   `referrerPolicy: 'no-referrer'`.
5. Form mengedit field: template (8 kartu pilihan `kala-01`..`kala-08`; ganti kartu otomatis PATCH `template_id` tanpa mereset isian form), judul acara (120), nama dirayakan (80),
   tanggal (wajib saat publish, tidak boleh tanggal lampau WIB), jam (`HH.mm` opsional),
   nama lokasi (120), URL Google Maps (allowlist `https://`), teks pembuka/ucapan/penutup
   (1000), field opsional tagline (100), kutipan (300), sumber kutipan (80), dress code (120). Batas ditegakkan di UI **dan** server. `min` input tanggal dari `session.today` (WIB).
6. Tombol: **Simpan draft** (saat published berubah label "Simpan perubahan"),
   **Publish** (draft → validasi wajib → simpan field → publish), **Pratinjau Live**
   (iframe same-origin `/undangan/edit/pratinjau/` yang merender komponen template asli
   `InvitationSections` dalam mode `preview`, diperbarui real-time lewat `postMessage`
   `kala-preview:update` tanpa memanggil API/CMS; di mobile membuka overlay layar penuh),
   dan **Buka halaman publik** (hanya aktif/ber-link bila status `published`).
7. Info status, `purge_at` (published) dan `draft_expires_at` (draft) ditampilkan.
8. Bagian **"Link untuk tamu"**: input nama → `slugifyGuest` → tampilkan
   `https://<domain>/undangan/<slug>/<tamu>` + tombol salin; nama tamu **tidak** dikirim
   ke API dan tidak disimpan. Tersedia juga salin link dasar `/undangan/<slug>`.
9. Setelah publish, perubahan tersimpan langsung berlaku di halaman publik:
   endpoint memanggil `purgeInvitationCache(slug)`; bila Cloudflare purge tidak tersedia,
   TTL `s-maxage=60` + `stale-while-revalidate=300` menjadi fallback.

### 11.2 Kontrak upload foto (JSON base64, teruji)

`POST /undangan/api/editor/media` → CMS `POST /api/invitations/editor/media`

```json
{
  "filename": "foto.webp",
  "content_type": "image/jpeg | image/png | image/webp",
  "data_base64": "<base64 tanpa data: prefix>",
  "alt": "opsional, maks 120 karakter"
}
```

- Klien (`src/scripts/undangan-image.ts`): validasi MIME awal (JPEG/PNG/WebP; `image/jpg`
  dinormalkan), tolak file mentah > 15 MB, decode via `createImageBitmap`/Image, Canvas
  resize sisi terpanjang maks 1600 px, encode **WebP 0.85** (fallback JPEG 0.85 bila
  browser tidak mendukung), hentikan bila hasil > 5 MB, konversi base64. Tidak ada upload
  paralel dari UI (file diproses berurutan); server tetap memvalidasi semuanya.
- Server (`apps/cms/src/lib/invitations/media.ts` + `endpoints/invitationsEditorMedia.ts`):
  - header `X-Kala-Proxy-Key` wajib + token → hash token → invitation (bukan id dari klien);
  - batas string base64 ≤ 7.500.000 karakter, hasil decode ≤ 5 MB (413 bila lewat);
  - magic bytes wajib: JPEG `FF D8 FF`, PNG `89 50 4E 47 0D 0A 1A 0A`, WebP `RIFF....WEBP`;
    `sharp(buf, { failOn: 'error', limitInputPixels: 40MP }).metadata()`; tolak format
    selain jpeg/png/webp, animasi (`pages > 1`), dimensi ekstrem (>12000 px);
    PDF/SVG/HTML/GIF yang diberi nama `.jpg` ditolak 400;
  - `sharp(...).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 })`; hasil **diverifikasi ulang**: format webp, `exif`/`icc`/`iptc`/`xmp`
    tidak ada, orientasi 1/undefined;
  - simpan via Payload Local API `payload.create({ collection:'media', data:{ alt, invitation }, file:{ data, mimetype:'image/webp', name:'<acak 32 hex>.webp', size }, overrideAccess: true })`
    **setelah** otorisasi token; varian `thumbnail` (400×300) & `hero` (1200×630) dihasilkan
    koleksi `Media`; server memverifikasi kedua `filename` varian ada;
  - tautkan ke `invitations.photos` (maks 6); bila attach gagal / varian tidak lengkap →
    media baru dihapus (rollback) + respons 500 generik;
  - batas `MAX_INVITATION_PHOTOS = 6` dicek **sebelum dan sesudah** `pg_advisory_lock` per undangan
    (`withMediaAdvisoryLock`; bila pool Postgres tidak tersedia, pengecekan ulang tetap
    dijalankan — risiko dua upload paralel sangat kecil dan ditutup pengecekan ulang);
  - audit `media_added` (hanya `photos_count` + `source`, tanpa token/PII).

`DELETE /undangan/api/editor/media/:id`

- id route divalidasi `^[A-Za-z0-9_-]{1,64}$`; media harus milik undangan dari token
  (`media.invitation === invitation.id`), selain itu **404 generik** (anti-IDOR).
- Lepas dari `invitations.photos` → hapus media doc (`overrideAccess: true`) → verifikasi &
  hapus residu file **original + `thumbnail` + `hero`** di `apps/cms/public/media` (proteksi
  path traversal; nama file dengan `/`, `\`, `..` diabaikan) → `purgeMediaCache` URL media →
  audit `media_deleted` → purge cache halaman bila published.
- Bila doc sudah tidak ada (404) residu tetap dibersihkan. Kegagalan purge/residu dicatat
  (tanpa token) dan ditandai gagal, tidak dianggap sukses; pembersihan ulang menyusul job
  purge Fase 5.

`PATCH /undangan/api/editor/photos`

- Body `{ "photo_ids": [...] }`: array, unik, maks 6, semua id wajib milik undangan dari
  token (404 generik bila bukan), dan harus memuat **semua** foto undangan saat ini
  (reorder; pengurangan foto lewat DELETE). Urutan dipertahankan; audit `photos_reordered`;
  purge cache halaman bila published.

### 11.3 Endpoint internal CMS baru (Fase 3)

Semua memakai `X-Kala-Proxy-Key` + `Authorization: Bearer <token>`, respons `no-store`,
`no-referrer`, `noindex, nofollow`. Field terlarang (`customer_slug`, `status`,
`edit_token_hash`, field sistem) tetap ditolak 400 oleh `PATCH session`.

| Endpoint CMS | Method | Fungsi |
|---|---|---|
| `/api/invitations/editor/session` | GET | Sesi editor (sudah ada Fase 1); DTO `photos` memuat `id, url, thumbnail_url, hero_url, alt, width, height` |
| `/api/invitations/editor/session` | PATCH | Update field editor; draft boleh tanpa `event_date` (menggeser `draft_expires_at`), tetapi bila diisi tidak boleh tanggal lampau (pasca-review H-4); published: ubah tanggal hanya ≥ hari ini WIB, acara sudah lewat → pesan hubungi admin; purge cache bila published |
| `/api/invitations/editor/publish` | POST | Validasi wajib + `event_date >= todayWib()`; `published_at` sekali, `purge_at = event + 60 hari 23:59:59.999 WIB`, `draft_expires_at` null; purge cache |
| `/api/invitations/editor/media` | POST | Upload 1 foto (JSON base64) sesuai §11.2 |
| `/api/invitations/editor/media/:id` | DELETE | Hapus foto + varian + cache (owning check) |
| `/api/invitations/editor/photos` | PATCH | Atur urutan foto (maks 6) |

`GET /api/invitations/editor/rsvps` & `DELETE /api/invitations/editor/rsvps/:id`
(**FR-E8**) sudah tersedia di §12 (Fase 4). Endpoint `DELETE /api/invitations/editor/media/:id`
memakai parameter dinamis `:id` (`req.routeParams.id`).

Catatan media pasca-review (H-1): `DELETE media/:id` dan `PATCH photos` menerima media
pustaka/admin yang `media.invitation`-nya masih kosong asalkan id-nya tercantum di
`invitation.photos`; media milik undangan lain tetap 404 (IDOR). Hook `Invitations`
menolak foto milik undangan lain saat attach dan mengambil kepemilikan media pustaka
(`media.invitation = id undangan`) setelah tersimpan; purge/hapus undangan menghapus
gabungan media dari `invitation.photos` + query `media.invitation` (dedup, sekali hapus).

### 11.4 Proxy Worker same-origin `/undangan/api/editor/*`

File: `apps/web-kala/src/pages/undangan/api/editor/[...path].ts` + `src/lib/invitations/editor-proxy.ts`.

- Whitelist: `session` (GET/PATCH), `publish` (POST), `media` (POST), `media/:id` (DELETE,
  id aman), `photos` (PATCH). Path lain → 404; method lain → 405.
- **CSRF/cross-origin:** bila header `Origin` ada dan ≠ origin request → 403; bila
  `Sec-Fetch-Site` ada dan ≠ `same-origin` → 403.
- Batas body **8 MB** (cek `Content-Length` + hitung byte aktual saat streaming) → 413.
- Meneruskan ke `{PAYLOAD_URL}/api/invitations/editor/<path>` dengan method + body JSON,
  `Authorization` klien (hanya format `Bearer`), `X-Kala-Proxy-Key` dari env Worker
  **menimpa** header klien; `Cookie`, `X-Forwarded-For`, dan proxy key klien tidak pernah
  diteruskan. Timeout 10 detik (upload media 20 detik).
- Mapping error: jaringan/timeout → 503 JSON generik; CMS non-JSON/rusak/redirect → 502
  generik; status & JSON CMS diteruskan apa adanya. Tidak pernah membocorkan URL CMS,
  stack, atau secret. Semua respons: `Cache-Control: no-store`, `Referrer-Policy: no-referrer`,
  `X-Robots-Tag: noindex, nofollow`, `X-Content-Type-Options: nosniff`.
- Middleware Fase 2 sudah mengenali `/undangan/edit` & `/undangan/api/*` sebagai
  editor/API (`editorHeaders`: no-store + CSP ketat tanpa Turnstile).

### 11.5 Cache purge Cloudflare (opsional, non-fatal)

- Env CMS: `CLOUDFLARE_API_TOKEN` (butuh izin **Cache Purge**) + `CLOUDFLARE_ZONE_ID`
  (nama ditambahkan ke `apps/cms/.env.example`, nilai kosong). Tidak ada nilai rahasia di repo.
- `apps/cms/src/lib/invitations/cache.ts`:
  - `buildInvitationPurgeUrls(slug)` → `https://<base>/undangan/<slug>` dan versi trailing slash;
    URL tamu (`/undangan/<slug>/<tamu>`) tidak perlu di-purge karena responsnya `no-store`;
  - `collectMediaPurgeUrls(media)` → URL absolut original + `thumbnail` + `hero`
    (`MEDIA_CDN_URL` → `MEDIA_PUBLIC_URL` + path `/media/<file>`);
  - `purgeCloudflareUrls` POST `/client/v4/zones/<zone>/purge_cache` body `{ files }`.
- Bila salah satu env kosong: purge **dilewati** tanpa error fatal (`reason: config_missing`).
  Token/zone ID tidak pernah dilog; error hanya status/nama error.
- Dipanggil dari: `PATCH session` (published), `POST publish`, upload/hapus/urut foto
  (published), `purgeInvitation` (hapus admin/purge), dan `deleteInvitationMedia` (cache media).
- Catatan: `purgeInvitation` Fase 1 kini memakai helper `deleteInvitationMedia` (hapus doc +
  residu varian + purge media) tanpa mengubah tombstone/audit. Hook `beforeDelete` fallback
  juga memakai helper yang sama.

### 11.6 Environment variables tambahan (Fase 3)

| Lokasi | Nama | Wajib | Keterangan |
|---|---|---|---|
| CMS | `CLOUDFLARE_ZONE_ID` | Opsional | Zone ID Cloudflare domain publik untuk purge URL. Dipasangkan dengan `CLOUDFLARE_API_TOKEN` (izin Cache Purge). Kosong → purge dilewati, TTL fallback. |
| CMS | `MEDIA_PUBLIC_URL` / `MEDIA_CDN_URL` | Opsional | Basis URL media untuk purge cache media (sudah ada). |
| CMS | `INVITATION_MEDIA_DIR` | Opsional | Override folder media lokal (mis. `/app/public/media` di Docker). Kosong → fallback relatif `apps/cms/public/media` (volume `cms_media`). Dipakai juga oleh test dengan folder sementara. |
| Worker | `INVITATION_INTERNAL_SECRET`, `PAYLOAD_URL`, `SITE_SLUG` | Sudah ada Fase 1/2 | Dipakai proxy editor. Tidak ada env baru di Worker untuk Fase 3. |

### 11.7 Pengujian Fase 3

- Unit CMS (tanpa DB; integrasi DB di-skip jujur bila PostgreSQL lokal tidak aktif):
  ```powershell
  npm run test:invitations:phase3 --workspace=cms-kala
  ```
  Cakupan: pipeline `sharp` (JPEG ber-EXIF/GPS + orientation → WebP ≤1600 px, metadata
  exif/icc/iptc/xmp kosong, orientasi normal), magic bytes PDF/SVG/HTML/GIF/rusak ditolak,
  batas ukuran base64/hasil decode, builder URL & purge Cloudflare (mock fetch, token tidak
  dilog), helper hapus media (residu 3 varian, path traversal, purge gagal tidak crash,
  doc 404 tetap bersihkan residu), endpoint media mock (auth, IDOR, limit 6, upload paralel
  dengan advisory lock palsu, rollback attach/varian gagal), PATCH photos (termasuk media
  pustaka di photos), publish tanggal kemarin ditolak / hari ini WIB diterima, ubah tanggal
  published hitung ulang `purge_at`, PATCH draft tanggal lampau ditolak, field terlarang,
  draft tanpa tanggal, DTO `photos`. FR-E8 diuji di test Fase 4.
- Unit web (tanpa DB/CMS):
  ```powershell
  npm run test:invitations:web
  ```
  Menjalankan `helpers.test.ts` (Fase 2) **dan** `editor.test.ts`: token fragmen,
  validasi form, link tamu, normalisasi sesi, mapping error, klien API (token hanya di
  header, `credentials: omit`, tidak masuk URL/log/storage), proxy unit (whitelist
  path/method, Origin/Sec-Fetch-Site 403, batas body 413, proxy key ditimpa, cookie
  dihapus, non-JSON 502, network 503 tanpa bocor), helper gambar non-DOM, header editor,
  dan pemeriksaan statis (tanpa `set:html`/`innerHTML`/tracker/Google Fonts/`BaseLayout`/
  script inline).
- Verifikasi SSR + proxy dengan mock CMS lokal:
  1. Jalankan mock HTTP CMS (endpoint `/api/invitations/editor/session` memeriksa
     `X-Kala-Proxy-Key` + Bearer token) di `127.0.0.1:4311`.
  2. Buat `apps/web-kala/.dev.vars` sementara (jangan di-commit):
     `PAYLOAD_URL=http://127.0.0.1:4311`, `INVITATION_INTERNAL_SECRET=<test>`, `SITE_SLUG=main`.
  3. `npm run dev --workspace=web-kala -- --port 4322 --host 127.0.0.1` (atau `npx wrangler dev`
     memakai hasil `npm run build --workspace=web-kala` untuk menguji artefak produksi).
  4. Cek: `GET /undangan/edit` 200 + `no-store`/`no-referrer`/`noindex`/CSP ketat tanpa
     tracker; HTML tanpa token; build produksi tanpa `<script>`/`<style>` inline; proxy
     menolak `Origin` salah 403 tanpa memanggil CMS; request ke CMS memuat token hanya di
     header `Authorization`, `X-Kala-Proxy-Key` ditimpa secret Worker, cookie tidak diteruskan,
     dan URL request CMS tidak pernah memuat token.
  5. Hapus `.dev.vars` setelah selesai.
  Catatan: `astro dev` menyuntikkan Vite HMR `<script>`/`<style>` (artefak dev); artefak
  build produksi (`wrangler dev`) terbukti tanpa script/style inline.
- Build & tipe:
  ```powershell
  npm run build --workspace=web-kala
  npx tsc --noEmit -p apps/cms/tsconfig.json
  npm run test:invitations:phase1 --workspace=cms-kala
  npm run test:role --workspace=cms-kala
  npm run test:htmlblock-layout
  ```

### 11.8 Batasan & catatan Fase 3

- RSVP publik, daftar RSVP, rekap & hapus entri (FR-E8) sudah tersedia di §12 (Fase 4).
- Cron purge otomatis draft 30 hari/published `purge_at`, retry residu media, backup media
  volume `cms_media`, dan counter/analytics sudah tersedia di §13 (Fase 5).
- **R2 tidak dipakai** untuk undangan (keputusan produk: disk VPS). `resolveMediaDir`
  mendukung `INVITATION_MEDIA_DIR` (mis. `/app/public/media` di Docker). Bila keempat env
  `R2_*` lengkap (topologi R2 global situs lama), helper hapus melakukan penghapusan objek
  R2 best-effort (original/`thumbnail`/`hero` + versi) dan health melaporkan
  `mediaStorage: 'r2'`; operator wajib memverifikasi `GET /api/invitations/internal/health`
  menunjukkan `mediaStorage: 'local'` sebelum mengaktifkan undangan di produksi.
- Advisory lock memakai koneksi pool Postgres; bila `payload.db.pool` tidak tersedia,
  pengecekan ulang batas 3 tetap berjalan tanpa lock (risiko didokumentasikan di §11.2).
- **Pratinjau live visual** sudah tersedia: panel iframe same-origin di editor
  (`/undangan/edit/pratinjau/`) merender template asli dengan mode preview (cover tidak
  mengunci scroll, tombol "Buka Undangan" diganti lencana pratinjau, RSVP nonaktif/tanpa
  form). Lihat A§11.9; route publik sebenarnya tetap baru bisa dibuka setelah publish.
- Verifikasi DB nyata (upload + varian + hapus) dan migrasi tetap perlu dijalankan di
  lingkungan dengan PostgreSQL lokal/staging saat tersedia.

### 11.9 Pratinjau live visual (live preview)

- **Route iframe** `GET /undangan/edit/pratinjau/` (`src/pages/undangan/edit/pratinjau.astro`,
  `prerender = false`): SSR template asli (`InvitationTemplate` + `InvitationSections` mode
  `preview`) dengan view model placeholder **tanpa** panggilan CMS/token/data undangan.
  Header middleware: `Cache-Control: no-store`, `Referrer-Policy: no-referrer`,
  `X-Robots-Tag: noindex, nofollow`, CSP ketat tanpa `unsafe-inline`/Turnstile, tetapi
  `frame-ancestors 'self'` + `X-Frame-Options: SAMEORIGIN` khusus route ini agar boleh
  di-iframe same-origin oleh halaman editor (`previewHeaders` di `headers.ts`,
  `isInvitationPreviewPath` di `routing.ts`). Route editor tetap `frame-ancestors 'none'`
  dan `X-Frame-Options: DENY`.
- **Editor** (`edit.astro` + `undangan-editor.ts` + `editor.css`): iframe
  `#live-preview-frame` (`sandbox="allow-scripts allow-same-origin"`, tanpa izin form/top
  navigation) di panel **Pratinjau Langsung**. Desktop (≥1024px): 2 kolom, panel kanan
  sticky dengan bingkai ponsel. Mobile: overlay layar penuh dibuka tombol **Pratinjau Live**,
  tombol **Tutup**, kunci scroll body, Escape menutup, fokus ke tombol tutup; label
  `#live-preview-template` menampilkan nama template aktif.
- **Pengiriman data**: `buildPreviewPayload` (`src/lib/invitations/preview.ts`) hanya
  memuat field tampilan (template, judul, nama, tanggal/jam, lokasi, maps, teks, tagline,
  kutipan, dress code, `photos`, `guest_display`; tanpa token/customer_name/hash).
  Dikirim dengan `iframe.contentWindow.postMessage({ type: 'kala-preview:update', payload },
  window.location.origin)` saat iframe load + sesi pertama, saat input/change form
  (debounce ~150 ms), ganti template (langsung), setelah upload/hapus/urut foto, dan saat
  nama tamu diisi. Tidak memengaruhi dirty/save/publish dan tidak mengubah nilai form.
- **Penerima** (`src/scripts/undangan-preview.ts`, bundled eksternal): hanya menerima
  `event.origin === window.location.origin` dan tipe `kala-preview:update` yang lolos
  `parsePreviewPayload` (whitelist template, batas teks, URL foto hanya `http(s)`/path
  internal). DOM diperbarui via `textContent`/atribut (tanpa `innerHTML`/`set:html`):
  tema `data-template` + kelas `inv--kala-0X`, teks/cover/profil/galeri/lightbox,
  tombol Maps show/hide, section opsional show/hide, countdown dihitung ulang (timer lama
  dihentikan lewat `initCountdown` bersama di `undangan-invitation.ts`). Tidak ada
  storage/network/server.
- **Test**: `editor.test.ts` (payload/parse/display/view model, header preview vs editor,
  pemeriksaan statis iframe/script/CSS/route) dan `ui.test.ts` (mode preview template +
  CSS cover relatif). Catatan: verifikasi browser nyata (interaksi postMessage/overlay
  mobile) tetap dilakukan manual saat QA rilis.


---

## 12. Fase 4 — RSVP publik, persetujuan privasi, rekap & hard delete

> **Status:** Fase 4 selesai di kode. Cron purge otomatis/backup/analytics/counter ada di
> §13 (Fase 5). Tidak ada tracker pihak ketiga di halaman undangan/editor. Ucapan RSVP
> berisi tautan/URL jelas ditolak 400 di server & klien (`Ucapan tidak boleh berisi tautan.`).

### 12.1 Alur RSVP publik

1. Tamu membuka `/undangan/<slug>` (SSR). Template terpilih (8 template Kala; default `kala-01`) menampilkan bagian
   **RSVP & Ucapan**: form (`RsvpForm.astro`) + daftar RSVP (`RsvpList.astro`) dari DTO
   `rsvps` (maks 200, terbaru dulu).
2. Form memuat: nama (wajib, maks 80), radio **Hadir / Tidak Hadir** (wajib), ucapan
   (opsional, maks 500, textarea), **checkbox persetujuan privasi wajib** dengan kalimat
   *"Saya setuju nama, status kehadiran, dan ucapan saya ditampilkan publik di halaman ini
   dan dihapus otomatis paling lambat <tanggal purge>."* + tautan `/kebijakan-privasi`,
   honeypot tersembunyi (`name="website"`), tombol **Kirim RSVP**, area status
   `role="status"` / `aria-live`, loading state, dan (hanya bila `PUBLIC_TURNSTILE_SITE_KEY`
   runtime diset) widget Turnstile.
3. Skrip terbundel `src/scripts/undangan-rsvp.ts` memvalidasi ringan lalu `POST
   /undangan/api/rsvp` (same-origin, JSON, `credentials: 'omit'`, `cache: 'no-store'`).
   Sukses → reset form, pesan terima kasih, reload agar daftar SSR terbaru tampil (tanpa
   approval manual).
4. Semua teks (nama/ucapan) dirender lewat ekspresi Astro / `textContent` (auto-escape,
   tanpa `set:html`/`innerHTML`), tidak dijadikan tautan.

### 12.2 Kontrak endpoint CMS (baru Fase 4)

Semua endpoint memakai `X-Kala-Proxy-Key` (constant-time; env kosong → 503) dan selalu
`Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`.
Didaftarkan di `apps/cms/src/endpoints/invitationsRsvp.ts` (via `payload.config.ts`).

| Endpoint CMS | Auth | Perilaku |
|---|---|---|
| `POST /api/invitations/public/rsvp` | proxy key | Body ketat `{ slug, guest_name, attendance, message?, consent, website?, turnstile_token? }`; field asing/tipe salah → 400; slug invalid → 404; consent bukan `true` → 400; teks disanitasi (tanpa HTML/karakter kontrol) & dibatasi; honeypot `website` terisi → **sukses palsu 200** tanpa simpan; tombstone/`purge_at` lewat → 410; draft/tidak ada → 404; Turnstile diverifikasi bila `TURNSTILE_SECRET_KEY` diset (gagal → 400); rate limit slug 30/menit → 429 + `Retry-After`; simpan via Local API `overrideAccess: true` dengan `consentAt = now`; tidak menyimpan IP/email/telepon; purge cache halaman; respons `201 { status:'ok', rsvp: { guest_name, attendance, message, created_at } }` (tanpa id/consent_at/IP). |
| `GET /api/invitations/public/rsvps?slug=` | proxy key | Hanya published & belum purge (404/410); daftar DTO publik maks 200, urut `createdAt` desc, tanpa id internal/consent_at/IP. |
| `GET /api/invitations/editor/rsvps` | proxy key + Bearer token | Rekap lengkap milik undangan dari token: `{ status:'ok', rsvps: [{ id, guest_name, attendance, message, consent_at, created_at }], counts: { hadir, tidak_hadir, total } }`. |
| `DELETE /api/invitations/editor/rsvps/:id` | proxy key + Bearer token | Cek RSVP milik undangan dari token (selain itu 404 generik / anti-IDOR); **hard delete** via Local API `overrideAccess: true` (tanpa `deleted_at`/soft delete); audit `rsvp_deleted` tanpa nama/ucapan; purge cache halaman; `200 { status:'ok', deleted: true }`. |

`GET /api/invitations/public/by-slug?slug=...` kini ikut mengembalikan
`invitation.rsvps` (DTO publik aman, maks 200 terbaru dulu) untuk SSR.

### 12.3 Proxy Worker same-origin `/undangan/api/rsvp`

File: `apps/web-kala/src/pages/undangan/api/rsvp.ts` + `src/lib/invitations/rsvp-proxy.ts`
(+ helper murni `src/lib/invitations/rsvp.ts`). Middleware Fase 2 sudah mengenali
`/undangan/api/*` sebagai editor/API (`no-store`, CSP ketat).

- **POST**: cek `Origin`/`Sec-Fetch-Site` (403), batas body **32 KB** (413), parse JSON aman,
  honeypot terisi → **200 palsu tanpa memanggil CMS**, validasi bentuk minimal (termasuk
  consent wajib `true` → 400), rate limit in-memory **5/menit per IP** (hash SHA-256 dari
  `salt + tanggal + CF-Connecting-IP`; tanpa IP mentah di Map/log) dan **30/menit per slug**
  → 429 + `Retry-After`. Meneruskan ke `POST {PAYLOAD_URL}/api/invitations/public/rsvp`
  dengan `X-Kala-Proxy-Key` dari env Worker; cookie/Authorization/IP klien tidak diteruskan;
  timeout 10 detik; body/isi RSVP tidak dilog.
- **GET**: validasi slug, panggil `GET /api/invitations/public/rsvps?slug=` dengan proxy key,
  kembalikan `{ status:'ok', rsvps }` aman; 404/410/503 generik; `no-store`.
- **Produksi:** lapisan utama anti-spam sebaiknya **Cloudflare WAF / Rate Limiting rules**
  untuk `/undangan/api/rsvp` (mis. 5 req/menit/IP) + Turnstile bila diaktifkan; rate limit
  Worker bersifat fallback per-isolate (tidak terdistribusi antar-POP).

### 12.4 Rekap RSVP di editor (FR-E8)

- `edit.astro` memuat kartu **Rekap RSVP** (jumlah Hadir / Tidak Hadir / Total, daftar kartu
  nama, status, ucapan, waktu WIB, tombol **Hapus** dengan konfirmasi).
- `editor-client.ts`: `editorGetRsvps()` → `GET /undangan/api/editor/rsvps`;
  `editorDeleteRsvp(id)` → `DELETE /undangan/api/editor/rsvps/<id>`.
- `editor-proxy.ts`: whitelist `rsvps` (GET) dan `rsvps/:id` (DELETE, id aman); method lain
  405; Origin/CSRF/body limit/header tetap sama dengan Fase 3.
- Setelah hapus: entri hilang dari daftar editor & halaman publik (cache di-purge), audit
  `rsvp_deleted` tercatat, tanpa soft delete.

### 12.5 Environment variables tambahan (Fase 4)

| Lokasi | Nama | Wajib | Keterangan |
|---|---|---|---|
| CMS | `TURNSTILE_SECRET_KEY` | Opsional | Bila diisi, `POST /api/invitations/public/rsvp` mewajibkan & memverifikasi token Turnstile ke Cloudflare `siteverify` (timeout 5 dtk). Kosong → dilewati (honeypot + rate limit tetap aktif). |
| Worker | `PUBLIC_TURNSTILE_SITE_KEY` | Opsional | Bila diisi, form publik memuat widget Turnstile (`challenges.cloudflare.com`) dan CSP publik mengizinkan domain tersebut. Kosong → tanpa request ke Cloudflare. |
| Worker | `RSVP_RATE_SALT` | Opsional (disarankan) | Salt hash IP untuk rate limiter Worker. Kosong → salt fallback non-rahasia + tanggal. Tidak pernah dikirim ke browser. |

Jangan menulis nilai secret asli ke repo/`.env.example`; set lewat dashboard/secret store.
Persetujuan privasi: draf teks bagian undangan ada di
`docs/undangan-kebijakan-privasi-draft.md`; **admin** yang menambahkan & publish ke halaman
CMS `/kebijakan-privasi` (jangan mengubah data produksi dari kode).

### 12.6 Pengujian Fase 4

```powershell
npm run test:invitations:phase4 --workspace=cms-kala   # unit CMS (non-DB) + skip DB jujur
npm run test:invitations:web                           # helper + editor + rsvp web
npm run test:invitations:phase3 --workspace=cms-kala
npm run test:invitations:phase1 --workspace=cms-kala
npm run test:role --workspace=cms-kala
npm run test:htmlblock-layout
npm run build --workspace=web-kala
npx tsc --noEmit -p apps/cms/tsconfig.json
```

Cakupan CMS non-DB: validasi consent/nama/kehadiran/ucapan/batas/field asing, sanitasi
HTML/karakter kontrol, honeypot sukses palsu tanpa `payload.create`, Turnstile mock
(secret ada token valid/invalid, secret kosong skip), slug draft/tombstone/expired →
404/410, `consentAt` tersimpan + `overrideAccess: true`, DTO publik tanpa id/consent_at/IP,
GET daftar publik, by-slug memuat `rsvps`, GET rekap editor + counts, DELETE IDOR → 404
tanpa delete, hard delete + audit tanpa nama/ucapan + purge cache, rate limit slug 429,
skema `invitation-rsvps` tanpa `deleted_at`/IP. Cakupan web: validasi & normalisasi DTO,
honeypot, rate limiter (mock waktu/IP hash, limit, 429 Retry-After, TTL, tanpa IP mentah),
proxy (Origin 403, body 413, consent 400, honeypot 200 tanpa fetch, header/secret tidak
bocor, GET list), whitelist editor `rsvps`, dan pemeriksaan statis template (checkbox
required, kalimat consent, link `/kebijakan-privasi`, honeypot, tanpa `set:html`).

**Integrasi DB nyata** (submit RSVP → tampil publik → hard delete) di-skip jujur pada test
DB-dependent bila PostgreSQL lokal tidak aktif; jalankan ulang di lingkungan dengan DB
lokal/staging saat tersedia. Tidak ada hasil palsu.

### 12.7 Batasan & catatan Fase 4

- **Tidak ada tracker/analytics** yang ditambahkan (statistik buka halaman/klik footer final
  di Fase 5). Fase 4 tidak menulis DB per view.
- Rate limit Worker in-memory tidak terdistribusi antar-POP; Cloudflare WAF/Rate Limiting
  tetap lapisan utama produksi.
- Cron purge otomatis draft 30 hari/published `purge_at`, backup media/log rotation,
  counter agregat, dan E2E lengkap sudah tersedia di §13 (Fase 5). Data RSVP ikut terhapus
  saat `purgeInvitation` (FK cascade) dan hard delete manual oleh pelanggan sudah aktif.
- Tidak ada perubahan skema/migrasi baru di Fase 4 (tabel `invitation_rsvps` sudah dibuat
  Fase 1; tanpa kolom `deleted_at`).

---

## 13. Fase 5 — Purge otomatis, backup/log, counter & rilis

> **Status:** Fase 5 selesai di kode dan lulus test non-DB/mock/build. Langkah yang
> membutuhkan lingkungan nyata (migrasi produksi, pemasangan systemd timer di VPS,
> dry-run/nyata terhadap DB test/produksi, backup volume `cms_media`, Turnstile live,
> WhatsApp in-app, Playwright E2E) **belum dijalankan** dari repo — ikuti checklist §13.12.

### 13.1 Arsitektur purge otomatis

```
systemd timer (02:00 WIB, Persistent=true)
  -> apps/cms/scripts/invitations-purge.sh
       (secret dari /etc/kala/invitations-purge.env, dikirim via curl --config -)
  -> POST https://admin.kalababyspa.com/api/invitations/internal/purge
       Authorization: Bearer <INVITATION_CRON_SECRET>
  -> apps/cms/src/endpoints/invitationsCron.ts -> purgeExpired() (purge.ts)
```

`purgeExpired({ payload, now, dryRun })` (`apps/cms/src/lib/invitations/purge.ts`):

1. **Advisory lock** Postgres `pg_try_advisory_lock(kala-invitations-purge)` pada satu
   koneksi pool. Bila lock sedang dipegang proses lain → `{ busy: true }` tanpa memproses
   (respons 200 `status: 'busy'`, script exit 0; retry otomatis jadwal berikutnya). Bila pool
   tidak tersedia (mock/unit test) → lanjut tanpa lock; bila query lock error → fail-open
   dengan log (purge idempoten).
2. **Draft kedaluwarsa**: `status = 'draft'` dan (`draft_expires_at <= now` ATAU
   `updated_at < now - 30 hari`) → `purgeInvitation` hard delete tanpa tombstone (media doc +
   file original/`thumbnail`/`hero` + cache media + RSVP cascade + counter ikut terhapus).
3. **Published kedaluwarsa**: `status = 'published'` dan `purge_at <= now`
   (`event_date + 60 hari` 23:59:59.999 WIB) → `purgeInvitation` + tombstone
   `{customerSlug, purgedAt, reason: 'expired'}` + purge cache halaman + audit
   (`action: 'purge'`, `meta.source: 'cron_purge'`, aktor `system`, tanpa PII/token).
4. **Orphan media**: media dengan relasi `invitation` menunjuk undangan yang sudah tidak ada
   (query SQL `LEFT JOIN`, fallback Payload `exists`) → `deleteInvitationMedia` (maks 500
   per run, retry harian).
5. **Audit log > 90 hari**: `created_at < now - 90 hari` → hard delete (maks 500 per run).
6. **Error per item** ditangkap, dicatat di `failures` (tipe + id + pesan ringkas), item lain
   tetap diproses, retry hari berikutnya. Ringkasan jumlah dicatat ke log
   `[invitations-purge] dry_run=... draft_due=... draft_purged=... published_due=...
   published_purged=... orphan_media_due=... orphan_media_deleted=... audit_due=...
   audit_deleted=... failures=...` (tanpa PII/token/isi RSVP).
7. **Idempoten**: undangan yang sudah hilang + tombstone sudah ada → sukses tanpa duplikat;
   tombstone tidak dibuat dua kali; `purge_at` belum lewat tidak disentuh; draft tanpa
   tombstone.
8. **Dry-run** (`?dry_run=1`): hanya menghitung `draftDue`, `publishedDue`, `orphanMediaDue`,
   `auditDue`; tidak ada delete/create/update.

Endpoint terkait (`apps/cms/src/endpoints/invitationsCron.ts`):

| Endpoint | Auth | Perilaku |
|---|---|---|
| `POST /api/invitations/internal/purge` | `Authorization: Bearer <INVITATION_CRON_SECRET>` (constant-time) | 200 JSON ringkasan (`dryRun`, `busy`, `locked`, `*Due`, `*Purged/*Deleted`, `failures`); **HTTP 500** dengan JSON ringkasan yang sama (`status: 'error'`) bila `failures > 0` pada purge nyata (pasca-review H-3; dry-run tetap 200); `Cache-Control: no-store`. `?dry_run=1` → dry-run. |
| `GET/PUT/PATCH/DELETE /api/invitations/internal/purge` | — | 405 `Allow: POST`. |
| `GET /api/invitations/internal/health` | Bearer secret sama | 200 `{status:'ok', service:'invitations-purge', time, mediaStorage}`; `mediaStorage` = `'local'` (disk VPS, sesuai keputusan produk) atau `'r2'` bila keempat env `R2_*` lengkap. Tidak pernah membocorkan nilai env/secret. |

Auth: env `INVITATION_CRON_SECRET` kosong → **503** (tidak membuka akses); secret salah/kosong
→ **401** generik; error server → **500** generik tanpa stack.

### 13.2 Environment variables lengkap (tanpa nilai asli di repo)

**CMS (`apps/cms/.env`):**

| Nama | Wajib | Keterangan |
|---|---|---|
| `DATABASE_URI` | Ya | PostgreSQL CMS. |
| `PAYLOAD_SECRET` | Ya (produksi) | Secret Payload. |
| `INVITATION_INTERNAL_SECRET` | Ya | `X-Kala-Proxy-Key` dari Worker → CMS. Sama persis dengan Worker. |
| `INVITATION_CRON_SECRET` | Ya (Fase 5) | Bearer endpoint internal purge/health; minimal 32 karakter acak. Disimpan juga di `/etc/kala/invitations-purge.env` VPS (mode 600). |
| `INVITATION_TOKEN_PEPPER` | Ya (produksi) | Pepper HMAC-SHA256 token edit; minimal 32 karakter acak. |
| `INVITATION_PUBLIC_BASE_URL` | Opsional | Base URL link edit/publik (fallback `https://kalababyspa.com`). |
| `CLOUDFLARE_API_TOKEN` | Opsional | Izin Cache Purge (bersama `CLOUDFLARE_ZONE_ID`); jangan pernah dilog. |
| `CLOUDFLARE_ZONE_ID` | Opsional | Zone ID domain publik untuk purge URL halaman/media. |
| `TURNSTILE_SECRET_KEY` | Opsional | Bila diisi, RSVP wajib token Turnstile; kosong → dilewati. |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ADMIN_CHAT_ID` | Opsional | Notifikasi ringkas job purge (tanpa PII/secret; gagal tidak menggagalkan job). |
| `MEDIA_PUBLIC_URL` / `MEDIA_CDN_URL` | Opsional | Origin media untuk purge cache & CSP (Worker juga). |
| `INVITATION_MEDIA_DIR` | Opsional | Override folder media lokal undangan (mis. `/app/public/media` di Docker); kosong → fallback `apps/cms/public/media` (volume `cms_media`). |
| `R2_BUCKET`, `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Opsional (global situs) | Bila keempatnya lengkap, `s3Storage` global aktif dan health melaporkan `mediaStorage: 'r2'`. **Jangan aktifkan undangan di produksi sebelum health menunjukkan `local`** atau operasi memastikan objek R2 terhapus/diperiksa; penghapusan objek R2 undangan dilakukan best-effort oleh helper media. |

**Worker (`apps/web-kala` — dashboard/secret Cloudflare atau `.dev.vars`):**

| Nama | Wajib | Keterangan |
|---|---|---|
| `INVITATION_INTERNAL_SECRET` | Ya | Sama persis dengan CMS. |
| `PAYLOAD_URL` | Ya (fallback `https://admin.kalababyspa.com`) | Basis API CMS. |
| `MEDIA_CDN_URL` / `PUBLIC_MEDIA_URL` | Opsional | Origin media untuk gambar & CSP. |
| `PUBLIC_UNDANGAN_CTA_URL` | Opsional | CTA footer; harus `https://`; fallback `https://kalababyspa.com/`. |
| `PUBLIC_TURNSTILE_SITE_KEY` | Opsional | Site key Turnstile; kosong → tanpa widget/domain Turnstile di CSP. |
| `RSVP_RATE_SALT` | Opsional (disarankan) | Salt hash IP rate limiter RSVP. |
| `SITE_SLUG` / `PUBLIC_SITE_URL` | Opsional | Multi-site: hanya `main` melayani `/undangan*`. |

### 13.3 Pemasangan systemd timer / cron di VPS

Template di repo:
- `apps/cms/ops/systemd/kala-invitations-purge.service`
- `apps/cms/ops/systemd/kala-invitations-purge.timer`
- `apps/cms/scripts/invitations-purge.sh` (dipanggil service)
- `apps/cms/ops/logrotate/kala-invitations` (opsional bila memakai file log crontab)

Langkah (VPS, dengan akses yang diizinkan pemilik):

```bash
# 1. Pastikan kode tersedia di /opt/kalaweb (path sesuai template service)
sudo mkdir -p /etc/kala
sudo tee /etc/kala/invitations-purge.env >/dev/null <<'EOF'
INVITATION_CRON_SECRET=GANTI_DENGAN_SECRET_CRON_MINIMAL_32_KARAKTER
PURGE_URL=https://admin.kalababyspa.com/api/invitations/internal/purge
EOF
sudo chown root:root /etc/kala/invitations-purge.env
sudo chmod 600 /etc/kala/invitations-purge.env

# 2. Pasang unit & timer
sudo cp /opt/kalaweb/apps/cms/ops/systemd/kala-invitations-purge.service /etc/systemd/system/
sudo cp /opt/kalaweb/apps/cms/ops/systemd/kala-invitations-purge.timer /etc/systemd/system/
sudo chmod +x /opt/kalaweb/apps/cms/scripts/invitations-purge.sh
sudo systemctl daemon-reload
sudo systemctl enable --now kala-invitations-purge.timer

# 3. Verifikasi jadwal & uji sekali (dry-run manual)
systemctl list-timers kala-invitations-purge.timer --all
sudo systemctl start kala-invitations-purge.service
journalctl -u kala-invitations-purge.service -n 50 --no-pager
```

Catatan timezone: `OnCalendar=*-*-* 02:00:00 Asia/Jakarta` membutuhkan systemd ≥ 252. Bila
tidak didukung, pakai fallback di komentar unit: `OnCalendar=*-*-* 19:00:00 UTC` (02:00 WIB),
atau `Timezone=Asia/Jakarta`, atau crontab:

```cron
# crontab -e (root) — CRON_TZ didukung cron modern (cronie/systemd-cron)
CRON_TZ=Asia/Jakarta
0 2 * * * . /etc/kala/invitations-purge.env && /opt/kalaweb/apps/cms/scripts/invitations-purge.sh >> /var/log/kala-invitations-purge.log 2>&1
```

Jika memakai file log (bukan journald), pasang `apps/cms/ops/logrotate/kala-invitations` ke
`/etc/logrotate.d/kala-invitations` (rotasi harian, `maxage 30`,`rotate 30`).

**Jangan** memakai `.github/workflows/scheduled-build.yml` untuk purge; workflow itu hanya
deploy hook Cloudflare Pages.

### 13.4 Dry-run & purge nyata (manual)

Hindari menulis secret di shell history/argumen proses. Contoh memakai env file (mode 600):

```bash
sudo bash -c 'set -a; . /etc/kala/invitations-purge.env; set +a; /opt/kalaweb/apps/cms/scripts/invitations-purge.sh --dry-run'
```

Atau curl dengan header dari stdin (`--config -`) agar secret tidak tampak di `ps`:

```bash
sudo bash -c 'set -a; . /etc/kala/invitations-purge.env; set +a; \
  curl --fail --silent --show-error --max-time 120 -X POST \
  --config - "https://admin.kalababyspa.com/api/invitations/internal/purge?dry_run=1" <<EOF
header = "Authorization: Bearer ${INVITATION_CRON_SECRET}"
EOF'
```

- Dry-run **tidak mengubah data**; periksa angka `draftDue`, `publishedDue`, `orphanMediaDue`,
  `auditDue` sebelum purge nyata.
- Purge nyata: jalankan `invitations-purge.sh` tanpa `--dry-run` atau systemd:
  `sudo systemctl start kala-invitations-purge.service`.
- Retry: item yang gagal tercantum di `failures` dan otomatis dicoba lagi jadwal harian
  berikutnya; bisa juga jalankan manual setelah penyebab (mis. file terkunci) diperbaiki.
- Healthcheck: `curl` ke `/api/invitations/internal/health` dengan secret Bearer sama;
  pastikan `mediaStorage: "local"` di produksi (bila `"r2"`, lihat §13.2 & jangan aktifkan
  undangan sebelum env diubah/objek R2 dipastikan terhapus).
- Monitoring: `journalctl -u kala-invitations-purge.service -f` atau `syslog` identifier
  `kala-invitations-purge`. Endpoint purge mengembalikan **HTTP 500** bila `failures > 0`
  sehingga `curl --fail` membuat script exit nonzero, systemd menandai unit `failed`, dan
  script mencetak body error ke journal. Pantau `systemctl --failed` /
  `journalctl -u kala-invitations-purge.service -p err`; tangani `failures` lalu jalankan
  ulang. Notifikasi Telegram opsional memakai `TELEGRAM_BOT_TOKEN` + `TELEGRAM_ADMIN_CHAT_ID`.
  Lock advisory tetap fail-open (log error, purge lanjut karena idempoten) — pantau log
  `[invitations-purge] Gagal mengambil advisory lock`.

### 13.5 Backup Postgres, media & rotasi log (≤30 hari)

- **Postgres**: `apps/cms/scripts/backup-postgres.sh` — dump `gzip` ke
  `/var/backups/kala-postgres`, retensi `RETENTION_DAYS=30` (`find ... -mtime +30 -delete`),
  opsional unggah R2/S3. Pastikan cron harian aktif.
- **Media**: `apps/cms/scripts/backup-media.sh` — backup volume Docker `cms_media`
  (`docker run --rm -v cms_media:/data:ro -v "$BACKUP_DIR":/backup alpine tar czf ... -C /data .`)
  atau fallback `apps/cms/public/media`; default `BACKUP_DIR=/var/backups/kala-media`,
  retensi `RETENTION_DAYS=30`. Bukan path host lama.
- **R2/S3 (bila dipakai)**: lifecycle bucket maksimal 30 hari untuk prefix backup.
- **Restore (hanya disaster recovery)**: hentikan CMS → `restore-postgres.sh <file.sql.gz>`
  → restore media `tar xzf` ke volume `cms_media` → nyalakan CMS → **jalankan purge ulang**
  (`POST /api/invitations/internal/purge`) karena backup dapat memuat undangan/RSVP yang
  sudah dihapus. Jangan memakai backup untuk menghidupkan kembali undangan yang sudah
  berakhir.
- **Rotasi log akses/aplikasi (langkah operasional VPS, di luar repo)**:
  - Access log Caddy/Cloudflare: pastikan rotasi ≤30 hari (Caddy: blok `log` dengan
    `roll_size`/`roll_keep`/`roll_keep_for 720h`; atau logrotate untuk file log). **Jangan
    mengubah kode `wa-clinic-bot`/WAHA**; bila Caddyfile berada di `/opt/wa-clinic-bot`,
    koordinasikan sebagai langkah operasional terpisah dan jangan hapus blok
    `admin.kalababyspa.com`.
  - Docker container logs: set `logging: { driver: json-file, options: { max-size: "50m",
    max-file: "3" } }` atau rotasi logrotate; pastikan retensi efektif ≤30 hari.
  - Log aplikasi CMS/Worker: pastikan tidak memuat token edit, isi RSVP, atau header
    `Authorization`/`X-Kala-Proxy-Key`; error log hanya status/pesan generik. Rotasi ≤30 hari.
  - Log job purge: journald (`journalctl --vacuum-time=30d` bila perlu) atau logrotate
    `maxage 30` untuk file crontab.
- Dokumentasikan keterbatasan backup ke pengguna di kebijakan privasi
  (`docs/undangan-kebijakan-privasi-draft.md` §4: data terhapus dapat tersisa sementara di
  backup ≤30 hari; restore hanya disaster recovery lalu purge diulang).

### 13.6 Counter & analytics

- **Tidak ada tracker pihak ketiga** (GTM/GA4/Meta/TikTok/Clarity/`tracker.js`) di halaman
  undangan/editor; `InvitationLayout` tidak memuat script analytics. Cloudflare Web Analytics
  (cookieless) boleh diaktifkan di dashboard zone sebagai data terpisah **tanpa** menambah
  script ke layout undangan; counter aplikasi tetap dipakai untuk `view_count`/`cta_click_count`.
- **Counter batch** (`apps/web-kala/src/lib/invitations/counter.ts`):
  - `recordView(slug, runtimeEnv, waitUntil)` dipanggil di `[...slug].astro` hanya saat
    undangan tampil (200); tidak untuk draft/404/410/error.
  - `recordClick` dipanggil oleh route klik footer `/undangan/klik/<slug>` hanya setelah
    verifikasi undangan published & belum `purge_at`.
  - Buffer in-memory per isolate (`Map<slug,{views,clicks}>`) tanpa `setInterval`; flush
    dipicu saat total ≥10 event **atau** ≥60 detik sejak flush terakhir pada panggilan
    berikutnya, memakai `waitUntil` Worker bila ada (fallback fire-and-forget).
  - Flush = `POST {PAYLOAD_URL}/api/invitations/public/counter` dengan header
    `X-Kala-Proxy-Key` dari env Worker; body hanya `{ slug, views, clicks }` (tanpa IP/cookie/
    UA); timeout 5 detik; error di-swallow dan buffer direset best-effort (batch gagal
    dibuang agar memori isolate aman). Tidak pernah mengganggu render halaman.
  - Endpoint CMS (`apps/cms/src/endpoints/invitationsCounter.ts`): validasi ketat integer
    0..1000/field, minimal salah satu >0, tolak field asing/slug invalid (400); undangan
    tidak ada/draft/expired → 200 `{status:'ignored'}`; update atomik `UPDATE "invitations"
    SET view_count = COALESCE(view_count,0)+$1, cta_click_count = COALESCE(cta_click_count,0)+$2`
    (fallback `payload.update` untuk mock; risiko lost update terdokumentasi). Counter ikut
    terhapus bersama baris undangan saat purge.
- **Klik footer**: link di `InvitationTemplate.astro` → `/undangan/klik/<slug>` (same-origin,
  `rel="noopener noreferrer"`). Route `src/pages/undangan/klik/[slug].ts` → handler
  `click-route.ts`: slug invalid/draft/tidak ada → 404; tombstone/expired → 410; CMS error →
  503; valid → catat klik + redirect **302** ke `resolveCtaUrl(runtimeEnv)`
  (`PUBLIC_UNDANGAN_CTA_URL` https tervalidasi, fallback `https://kalababyspa.com/`).
  Tidak memakai query/input pengguna → tidak ada open redirect. Header respons:
  `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`
  (middleware juga memaksa no-store untuk status 302). Slug `klik` direservasi agar tidak
  bentrok dengan `/undangan/klik/*`.
- **Keterbatasan**: buffer per-isolate Worker tidak terdistribusi; saat isolate dingin/evicted
  atau request terakhir tidak diikuti request lain ≥60 detik, sebagian event dapat belum
  ter-flush/hilang (best-effort). Angka adalah perkiraan agregat tanpa identitas; bukan
  analitik unik/pengunjung.
- **Cloudflare WAF / Rate Limiting** tetap direkomendasikan untuk `/undangan/api/rsvp`
  (mis. 5 req/menit/IP) dan `/undangan/klik/*` (opsional), serta Turnstile bila diaktifkan.

### 13.7 Rotasi secret & pepper

- `INVITATION_CRON_SECRET`: perbarui `/etc/kala/invitations-purge.env` (mode 600) dan env CMS
  (restart/redeploy CMS). Tidak perlu mengubah Worker.
- `INVITATION_INTERNAL_SECRET`: rotasi bersamaan di CMS dan Worker (deploy Worker dengan
  secret baru dan CMS dengan secret baru; saat transisi satu sisi masih lama → endpoint
  internal 401 / halaman 503 sementara). Lakukan di jendela sepi.
- `INVITATION_TOKEN_PEPPER`: **mengganti pepper membuat semua link edit lama tidak berlaku**
  (hash lama tidak cocok). Setelah rotasi, admin harus `regenerate-token` untuk pelanggan
  yang masih membutuhkan link edit. Umumkan/koordinasikan sebelum rotasi.
- `CLOUDFLARE_API_TOKEN`: rotasi token dengan izin Cache Purge minimal; jangan log token.
- `TELEGRAM_BOT_TOKEN`: rotasi bot token bila bocor; tidak memengaruhi data undangan.

### 13.8 Audit log cleanup >90 hari

- Otomatis oleh purge harian (`buildAuditPurgeWhere`: `created_at < now - 90 hari`,
  maks 500/run). Audit log tidak memiliki FK ke undangan agar riwayat operasional tetap ada.
- Cek manual (VPS/DB): hitung baris audit lebih dari 90 hari; jalankan purge dry-run dan lihat
  `auditDue`/`auditDeleted`. Audit tidak berisi token asli, nama/ucapan tamu, atau IP.

### 13.9 Troubleshooting 404 / 410 / 503 / cache / OG / redirect

| Gejala | Kemungkinan penyebab & tindakan |
|---|---|
| URL publik 404 | Slug tidak ada/draft, segmen invalid/terlalu banyak, site bukan `main`, `INVITATION_INTERNAL_SECRET`/`PAYLOAD_URL` salah. Cek log Worker/CMS; pastikan undangan `published` & `purge_at` belum lewat. |
| URL publik 410 | Tombstone (pernah publish lalu dihapus/expired) atau `purge_at <= now`. Ini perilaku benar; slug terkunci permanen. Bila belum waktunya: cek `event_date`/`purge_at` di admin. |
| Halaman 503 | CMS tidak dapat dihubungi/timeout, secret internal berbeda/ kosong, atau server error. Cek health endpoint & log. |
| Edit link 401/"tidak berlaku" | Token salah/terhapus/di-regenerate, undangan sudah dihapus, atau pepper berubah. Admin regenerate token. |
| Perubahan konten belum terlihat | Halaman dasar `/undangan/<slug>` memakai cache Cloudflare (`s-maxage=60` + SWR) / cache crawler WhatsApp; URL tamu `/undangan/<slug>/<tamu>` `no-store` sehingga harus selalu segar. Pastikan `CLOUDFLARE_API_TOKEN` & `CLOUDFLARE_ZONE_ID` terpasang (purge URL dasar saat publish/edit/hapus); tunggu ≤1 menit untuk halaman dasar; OG WhatsApp cache bisa lebih lama. |
| Foto lama masih tampil / 404 setelah hapus | Pastikan file semua varian terhapus (`public/media`/volume `cms_media`) & purge cache media berjalan (`MEDIA_PUBLIC_URL`/`MEDIA_CDN_URL` + token Cloudflare). Orphan media dibersihkan job purge harian. |
| Purge `busy` | Proses lain memegang advisory lock (mis. dry-run/purge paralel). Tunggu selesai; jadwal berikutnya otomatis retry. |
| Purge gagal sebagian | Endpoint mengembalikan HTTP 500 + `failures` (script exit nonzero, systemd failed, body error tercetak di journal). Lihat `failures` di respons/log `[invitations-purge]`, perbaiki penyebab (file terkunci, DB), job retry harian atau jalankan manual. |
| Klik footer tidak redirect/404 | Pastikan route `/undangan/klik/<slug>` ter-deploy (SSR), undangan published & belum `purge_at`; slug invalid → 404, expired → 410. Cek `PUBLIC_UNDANGAN_CTA_URL` harus `https://` (selain itu fallback). |
| `/undangan/klik/<slug>` redirect ke situs aneh | Cek env `PUBLIC_UNDANGAN_CTA_URL` di Worker; hanya operator yang bisa mengubahnya (tidak pernah dari query/path). |
| Counter tidak bertambah | Buffer belum mencapai ambang (≥10 event atau ≥60 dtk pada panggilan berikutnya), Worker isolate baru, secret internal salah, atau undangan belum published/expired. Cek log `[undangan-counter]` tanpa body. |
| OG WhatsApp tidak berubah | Cache crawler WhatsApp; gunakan gambar stabil, verifikasi `og:title`/`og:description`/`og:image` absolut di HTML SSR, canonical tanpa nama tamu. |

### 13.10 Pengujian Fase 5

```powershell
npm run test:invitations:phase5 --workspace=cms-kala   # purge, cron, counter, ops (non-DB) + skip DB jujur
npm run test:invitations:phase4 --workspace=cms-kala
npm run test:invitations:phase3 --workspace=cms-kala
npm run test:invitations:phase1 --workspace=cms-kala
npm run test:role --workspace=cms-kala
npm run test:invitations:web                           # helpers + editor + rsvp + counter/klik
npm run test:htmlblock-layout
npm run build --workspace=web-kala
npx tsc --noEmit -p apps/cms/tsconfig.json
```

Cakupan Fase 5 non-DB: seleksi draft 30 hari/published/tombstone, orphan media, audit >90,
dry-run tidak mengubah data, lock busy/acquired/release, error lanjut + retry, idempotensi
`purgeInvitation`, hapus file varian media (temp dir), audit tanpa PII/token, endpoint
purge/health auth 503/401/200/405 + `no-store`, counter validasi ketat & update atomik
(1 UPDATE batch), notifikasi Telegram opsional, teks systemd/timer/script/backup/logrotate,
plus web: buffer counter (ambang 10 / 60 dtk, multi-slug, error swallow, tanpa
cookie/IP/UA), route klik (302/404/410/503, fallback CTA, tanpa open redirect, header),
dan pemeriksaan statis tanpa tracker/`setInterval`/`set:html`.

Test integrasi DB nyata (purge draft/published + tombstone, counter SQL) otomatis di-skip
jujur bila PostgreSQL lokal tidak aktif. Jalankan ulang di lingkungan dengan DB test lokal.

**E2E Playwright** (`tests/e2e/undangan.spec.ts`) default **skip** agar tidak gagal tanpa
lingkungan nyata. Jalankan dengan CMS + web lokal (DB test, Turnstile dimatikan) dan env:

```powershell
$env:UNDANGAN_E2E="1"
$env:UNDANGAN_E2E_BASE_URL="http://127.0.0.1:4321"
$env:UNDANGAN_E2E_CMS_URL="http://127.0.0.1:3005"
$env:UNDANGAN_E2E_CRON_SECRET="<INVITATION_CRON_SECRET CMS test>"
$env:UNDANGAN_E2E_ADMIN_EMAIL="admin@test.local"
$env:UNDANGAN_E2E_ADMIN_PASSWORD="<password admin test>"
# opsional fixture expired untuk purge nyata:
# $env:UNDANGAN_E2E_EXPIRED_SLUG="slug-expired-test"
npx playwright test tests/e2e/undangan.spec.ts
```

Alur spec: admin create → token → editor patch/publish (proxy Worker) → publik 200 + header
noindex + tanpa tracker + link klik → sapaan tamu → RSVP → tampil publik → rekap → hapus
RSVP → purge dry_run tidak mengubah data → (fixture opsional) purge nyata + 410 + idempoten
→ admin delete → URL 410 & link edit 401. Checklist adversarial lengkap ada di
`docs/undangan-qa-checklist.md` (status jujur: teruji non-DB/mock vs belum bisa diuji lokal).

### 13.11 Format log & monitoring

- Job purge: baris `[invitations-purge] dry_run=... draft_due=... ... failures=...` di
  stdout/journald (`SyslogIdentifier=kala-invitations-purge`). Tidak memuat PII/token.
- Error per item tidak menghentikan job; detail pesan generik di `failures` respons JSON
  (tanpa isi RSVP/token). Bila `failures > 0`, endpoint mengembalikan HTTP 500 sehingga
  `curl --fail`/script exit nonzero dan unit systemd `failed` (alert).
- Healthcheck: `GET /api/invitations/internal/health` dengan secret yang sama; berisi
  `mediaStorage` (`local`/`r2`) untuk verifikasi topologi media tanpa membocorkan env.
- Alert sederhana: systemd mencatat exit nonzero bila curl gagal/HTTP non-2xx (termasuk
  purge gagal sebagian 500); pantau `journalctl -u kala-invitations-purge.service`/
  `systemctl --failed`. Opsional notifikasi Telegram ringkasan harian (jika env tersedia;
  tidak menggagalkan job).

### 13.12 Checklist rilis produksi

- [ ] Review diff & persetujuan pengguna; tidak ada perubahan di luar Undangan Digital Kala.
- [ ] **Backup pra-migrasi**: `backup-postgres.sh` (dan snapshot manual) + `backup-media.sh`
      berhasil; verifikasi file backup ada & berumur baru.
- [ ] Env CMS terpasang: `DATABASE_URI`, `PAYLOAD_SECRET`, `INVITATION_INTERNAL_SECRET`,
      `INVITATION_CRON_SECRET`, `INVITATION_TOKEN_PEPPER`, `INVITATION_PUBLIC_BASE_URL`,
      `INVITATION_MEDIA_DIR` (mis. `/app/public/media` bila Docker), `CLOUDFLARE_API_TOKEN`,
      `CLOUDFLARE_ZONE_ID`, `TURNSTILE_SECRET_KEY` (bila dipakai), opsional Telegram.
      Tidak ada secret asli di repo/`.env.example`.
- [ ] Verifikasi health produksi: `GET /api/invitations/internal/health` → `mediaStorage: "local"`
      (bukan `"r2"`); bila `"r2"`, ubah env R2/putuskan objek R2 sebelum undangan diaktifkan.
- [ ] Verifikasi cache: `/undangan/<slug>/<tamu>` → `Cache-Control: no-store`; `/undangan/<slug>`
      → cache publik pendek + purge URL; CSP/header keamanan tetap sama.
- [ ] Env Worker terpasang: `INVITATION_INTERNAL_SECRET` (sama), `PAYLOAD_URL`,
      `MEDIA_CDN_URL`/`PUBLIC_MEDIA_URL`, `PUBLIC_UNDANGAN_CTA_URL`,
      `PUBLIC_TURNSTILE_SITE_KEY` (bila dipakai), `RSVP_RATE_SALT`, `SITE_SLUG=main`.
- [ ] Jalankan `npx payload migrate` di produksi **setelah** backup sukses (migrasi
      `20261227_120000_add_invitations`); verifikasi tabel/kolom `invitations`, `invitation_*`,
      `media.invitation_id`, `view_count`, `cta_click_count`.
- [ ] Deploy CMS lalu Worker web (tanpa mengubah `wa-clinic-bot`/WAHA). Verifikasi Worker
      secret sama dengan CMS.
- [ ] Dry-run purge produksi: `POST /api/invitations/internal/purge?dry_run=1` (secret Bearer);
      catat angka due; pastikan tidak ada perubahan.
- [ ] Smoke test manual: admin login → buat undangan → link edit → editor isi pilih foto →
      publish → buka `/undangan/<slug>` & `/undangan/<slug>/<tamu>` (200, header CSP/noindex,
      tanpa tracker) → RSVP (Turnstile bila aktif) → rekap & hapus RSVP → klik footer
      `/undangan/klik/<slug>` redirect CTA benar → admin hapus → URL 410 & link edit invalid.
- [ ] Pasang systemd timer di VPS (`/etc/kala/invitations-purge.env` mode 600), enable,
      `systemctl list-timers`, jalankan sekali, cek journal/log `[invitations-purge]`.
- [ ] Backup rutin: cron `backup-postgres.sh` & `backup-media.sh` aktif, retensi ≤30 hari,
      log rotasi Caddy/Docker/akses ≤30 hari (termasuk nama tamu di path) & log aplikasi tanpa
      token/RSVP/Authorization.
- [ ] Halaman Kebijakan Privasi CMS `/kebijakan-privasi` diperbarui dengan bagian Undangan
      Digital Kala (`docs/undangan-kebijakan-privasi-draft.md`) dan dipublikasikan admin.
- [ ] Cloudflare WAF/Rate Limiting rule untuk `/undangan/api/rsvp` (dan `/undangan/klik/*`
      bila perlu) + Turnstile (bila dipakai) aktif; `PUBLIC_UNDANGAN_CTA_URL` benar.
- [ ] Monitoring: cek log job purge & healthcheck; cek `draft_due`/`published_due` harian.
- [ ] Verifikasi WhatsApp in-app browser (Android/iOS) & OG preview setelah deploy (manual).
- [ ] Setelah rilis: pantau 1–2 siklus purge harian; bila ada `failures`, tangani & retry.


---

## 14. Pembaruan 2026-12-28 — 8 template orisinal Kala, field opsional & foto maks 6

> **Status:** selesai di kode + test lokal (belum deploy/push). Revisi keputusan PRD #6 (lihat PRD v1.2).

### 14.1 8 template orisinal Kala

Registry di `apps/web-kala/src/lib/invitations/templates.ts` (ID, nama, deskripsi) + `components/invitations/InvitationTemplate.astro` (pemilih komponen; fallback `kala-01`). Semua template memakai komponen bersama `components/invitations/templates/InvitationSections.astro` dan file tema `templates/Kala*.astro`; perbedaan visual lewat variabel/aturan CSS `[data-template]`/ `.inv--kala-0X` di `src/styles/invitation.css`.

| ID | Nama | Ciri visual |
|---|---|---|
| `kala-01` | Kala Lembut | Baseline cream/peach, Fredoka/Nunito + serif, cover gate, kartu lembut |
| `kala-02` | Kala Malam | Gelap sinematik, serif besar cream/emas, overlay lembut |
| `kala-03` | Kala Klasik | Formal simetris, cream/olive/gold tipis, kartu berbingkai, ornamen garis |
| `kala-04` | Kala Editorial | Modern asimetris, monogram inisial, tipografi besar, blok kontras |
| `kala-05` | Kala Botanikal | Sage/cream, ornamen daun CSS, lembut & lapang |
| `kala-06` | Kala Atelier | Beige/espresso, layout album majalah, garis tipis, grid galeri rapat, label uppercase |
| `kala-07` | Kala Romantis | Blush/cream, serif + aksen script Pinyon Script (OFL self-host), kutipan, ornamen lembut |
| `kala-08` | Kala Sinematik | Maroon/cream rustic, storytelling bab bernomor, serif tegas |

Semua template tetap mendukung: cover gate terkunci sampai **Buka Undangan** (CSS `:has` + JS bundled; fallback no-JS `#konten-undangan`), sapaan tamu Title Case ter-escape, meta OG/canonical tanpa nama tamu, countdown WIB + fallback statis, detail acara + **Buka Lokasi** https-only, teks pembuka/ucapan/penutup, kutipan & dress code (bila diisi), galeri + lightbox `<dialog>`, RSVP (`RsvpForm`/`RsvpList` tidak berubah kontrak), footer Kala + `ctaClickPath`, `noindex`. Tanpa audio/video/iframe/tracker/`BaseLayout`/`set:html`/inline script-style. Font self-host: Cormorant Garamond, Fredoka, Nunito, + Pinyon Script (maks 1 font OFL tambahan; lisensi `OFL-PinyonScript.txt` + README).

### 14.2 Field opsional baru & foto maks 6

- Field opsional (tidak wajib saat draft/publish): `tagline` (100), `quote_text` (300), `quote_source` (80), `dress_code` (120). Tersedia di koleksi `Invitations`, validators, sanitasi, DTO publik/editor, PATCH whitelist editor, form editor, pratinjau, dan template.
- Migrasi baru: `apps/cms/src/migrations/20261228_120000_add_invitation_fields.ts` (`up`: tambah kolom nullable `tagline`, `quote_text`, `quote_source`, `dress_code`; `down`: drop kolom; terdaftar di `migrations/index.ts`). Jalankan `npx payload migrate` di staging/produksi saat rilis (setelah backup).
- Foto maksimum `MAX_INVITATION_PHOTOS = 6` (CMS & web): validasi koleksi/publish, endpoint media (`409` bila sudah 6; `PATCH photos` maks 6), editor (label "Maksimal 6 foto"), DTO/view (`slice 6`), template (cover = foto pertama; galeri = sisa ≤5; bila hanya 1 foto tampil di cover + galeri).
- `Invitations.templateId` kini `select` 8 opsi (admin bisa ubah); editor memakai kartu radio 8 template dan PATCH otomatis `{ template_id }` saat kartu diganti (data form tidak di-reset; status "Template tersimpan." / error ditampilkan; invalidasi cache published lewat PATCH existing).
- Regenerate tipe: `npm run generate:types --workspace=cms-kala`.

### 14.3 Pengujian lokal terkait

- `npm run test:invitations:web` — registry 8 template + fallback, field baru, max foto 6, kartu template editor, pemeriksaan statis 8 file template/CSS/font, ganti template via PATCH client.
- `npm run test:invitations:phase1 --workspace=cms-kala` — 8 template ID valid/asing ditolak, validasi & sanitasi field baru, DTO publik/editor memuat field baru, PATCH template switch, foto ke-7 ditolak, max 6.
- `npm run test:invitations:phase3 --workspace=cms-kala` — limit upload 6 (upload ke-7 `409`), upload paralel, `PATCH photos > 6` ditolak.
- `npm run test:invitations:phase4` / `phase5` tetap lulus (tanpa regresi).

## 15. Pembaruan 2026-12-28 - Upgrade visual editorial & animasi lightweight 8 template

- Cakupan: pps/web-kala saja (komponen bersama 	emplates/InvitationSections.astro, styles/invitation.css, scripts/undangan-invitation.ts, modul baru scripts/undangan-motion.ts, scripts/undangan-preview.ts) + test lib/invitations/ui.test.ts. Tidak ada dependensi baru, tidak menyentuh CMS/DB, bot/WAHA, atau WeddingPress.
- Visual editorial (berlaku 8 template via [data-template]/.inv--kala-0X): heading serif lebih besar, label uppercase ber-letter-spacing, nomor bab 01-09, garis judul yang menggambar, kutipan editorial, drop cap (kala-04/06), grid 12 kolom untuk profil/detail/galeri di desktop (kala-04/06), bingkai foto offset (kala-04), galeri berirama (kala-05), bab bernomor sinematik (kala-08), strip ticker editorial di bawah nav.
- Sistem gerak tanpa library (target bundle kecil; hasil build: chunk InvitationSections 7,01 kB / gzip 2,59 kB):
  1. **Reveal/stagger** — IntersectionObserver + kelas is-visible; CSS hide hanya di bawah html.has-motion yang ditambahkan JS. Tanpa JS / prefers-reduced-motion: reduce konten tetap terlihat.
  2. **Parallax ringan** — satu listener scroll/resize pasif + equestAnimationFrame, rect di-cache saat init/resize, hanya elemen dalam viewport, --inv-parallax via properti 	ranslate (terpisah dari 	ransform), berhenti saat document.hidden.
  3. **Cover gate** — transisi opacity/scale/translate + inner fade (total ~360 ms, JS fallback instan untuk reduced-motion); fallback no-JS :target tetap utuh; scroll tetap terkunci sampai Buka Undangan.
  4. **Sticky nav** — progress bar tipis (--inv-progress) + highlight link aktif via IntersectionObserver.
  5. **Ticker editorial** — CSS @keyframes inv-marquee translate3d; seluruh strip ria-hidden (duplikat dekoratif), teks dari field yang ada; dijeda/dimatikan saat reduced-motion.
  6. **Micro-interactions** — arrow/hover tombol, zoom galeri 1.03 + overlay, underline nav, lightbox buka/tutup (`<dialog>` + animasi scale/fade), transisi digit countdown via Web Animations API ringan, ornamen ambient per tema (float daun/heart/drift cover background).
  7. **Aksesibilitas/performa** — fokus terlihat, tanpa innerHTML/set:html/inline style/script, CSP tetap ketat (script-src 'self'), animasi hanya transform/opacity, will-change dilepas setelah reveal.
- Pratinjau live (/undangan/edit/pratinjau/): animasi tampil tanpa cover lock; update postMessage memperbarui ticker (semua salinan), galeri baru dipasangi data-reveal/data-parallax, lalu efreshInvitationMotion() memindai elemen baru tanpa listener ganda.
- Verifikasi lokal (bukti nyata): 
pm run test:invitations:web (61 assertion UI termasuk 11 assertion motion baru, total semua suite lulus), 
pm run test:htmlblock-layout 13 lulus, 
pm run build --workspace=web-kala sukses (script undangan eksternal /_astro/*.js, tanpa script inline; CSS memuat aturan motion + reduced-motion), 
pm run test:invitations:phase5 --workspace=cms-kala 122 lulus (DB skip), 
pm run test:role --workspace=cms-kala lulus, wrangler dev --local: /undangan/edit/pratinjau/ 200 dengan CSP ketat, HTML memuat data-reveal/data-parallax/ticker/progress, dua script module eksternal, tanpa inline script/style. Halaman publik lokal /undangan/tes-undangan/budi-santoso/ mengembalikan 503 karena CMS tidak tersedia di lingkungan lokal (bukan regresi kode); verifikasi live dilakukan setelah push.
- Batas yang belum teruji: interaksi visual nyata di HP kelas menengah/in-app browser WhatsApp, rasio scroll nyata parallax, dan uji visual 8 template secara manual.

## 16. Pembaruan 2026-12-28 - Efek GSAP selektif (hybrid progressive enhancement)

- Cakupan: `apps/web-kala` saja (`templates/InvitationSections.astro`, `styles/invitation.css`, `scripts/undangan-invitation.ts`, `scripts/undangan-motion.ts`, `scripts/undangan-motion-pro.ts` baru, `scripts/undangan-preview.ts`, `package.json` + `package-lock.json` root) + test `ui.test.ts`. Tidak menyentuh CMS/DB, `tes-undangan`, `wa-clinic-bot`/WAHA, atau WeddingPress.
- Dependensi baru: `gsap@^3.15.1` (lisensi standar GreenSock no-charge) di workspace `web-kala`. Plugin yang dipakai: `ScrollTrigger` dan `SplitText`. Tidak memakai Lenis/ScrollSmoother/scroll-jacking, tanpa CDN, tanpa audio/video/iframe/tracker.

### 16.1 Arsitektur hybrid (baseline + enhancement lazy)

1. **Baseline tetap `undangan-motion.ts` (tanpa library)**: reveal IntersectionObserver, parallax rAF pasif, nav progress, ticker CSS, countdown/lightbox/RSVP, cover gate. Tanpa JS/GSAP/reduced-motion semua konten terlihat dan interaksi wajib tetap jalan.
2. **Enhancement `undangan-motion-pro.ts` (dynamic chunk `/_astro/undangan-motion-pro.*.js`)**: diimpor dinamis oleh `undangan-invitation.ts` hanya setelah `load` + `requestIdleCallback` (fallback `setTimeout` 180 ms), tidak memblokir first paint. Entry tidak pernah static-import `gsap`.
3. **Syarat skip (tidak memuat/menginisialisasi GSAP)**:
   - `prefers-reduced-motion: reduce` (dicek sebelum load, sebelum `initMotionPro`, dan saat media query berubah → teardown + hapus `has-gsap`);
   - `navigator.connection.saveData === true` atau `effectiveType` 2g (`2g`/`slow-2g`);
   - atribut opt-out `data-inv-motion="off"` pada `<html>` atau `<article class="inv">` (mis. disetel sebelum halaman dimuat);
   - import chunk gagal/offline/CSP → `.catch()` diabaikan, baseline tetap berjalan tanpa error.
4. **Fallback visible & cleanup**: kelas `html.has-gsap` baru ditambahkan setelah modul siap; hanya di bawah kelas itu CSS baseline menyerahkan transform/transisi ke GSAP. Bila inisialisasi error, `pagehide`, atau reduced-motion diaktifkan, `teardownMotionPro()` me-revert SplitText, mematikan ScrollTrigger, menghapus seluruh inline style yang dikelola, dan menghapus `has-gsap`. Elemen dekoratif `aria-hidden`, pointer tilt hanya pointer fine, `will-change` tidak dipasang massal, animasi hanya transform/opacity/clip-path.
5. **CSP & keamanan**: semua script tetap bundled `/_astro/*.js` eksternal (`script-src 'self'`), tanpa inline script/style, tanpa `'unsafe-inline'`/`eval`, tanpa `innerHTML`/`set:html` untuk data pengguna, tanpa CDN.

### 16.2 Efek & atribut deklaratif (berlaku 8 template via komponen bersama)

| Efek | Atribut / selector | Catatan |
|---|---|---|
| 1. Cover intro timeline | `[data-scene="cover"]`, `[data-cover-intro]`, `[data-intro-item="eyebrow\|title\|names\|date\|card\|cta"]` | Zoom bg 1.12→1 + drift, ornamen, eyebrow, judul (SplitText lines/words mask di publik), nama/tanggal, kartu tamu, tombol Buka Undangan berurutan; total ±1.6 dtk; tombol hanya opacity/transform sehingga tetap bisa diklik; `aria: 'auto'` menjaga teks screen reader. |
| 2. Split heading scroll reveal | `[data-split-heading]` (h2 section + blockquote) | `ScrollTrigger.batch`, `start: 'top 82%'`, sekali; line mask + naik/rotateX; fallback terlihat; dilewati di preview. |
| 3. Sticky scene galeri (efek utama) | `#galeri[data-scene="gallery"]`, `[data-gallery-card]` | Hanya desktop `(min-width: 768px) and (pointer: fine)`, bukan preview: `pin: true`, `pinSpacing: true`, `end: () => '+=' + Math.round(innerHeight * 0.75)`, `scrub: 0.6`, `anticipatePin: 1`, kartu stack/offset/rotate kecil + `clip-path` + scale + parallax internal gambar. Mobile/preview/reduced-motion = grid normal tanpa pin. |
| 4. Layered parallax | Preview cover: `.inv-cover__media`, `.inv-cover__scrim`, `[data-gsap-parallax]`, `[data-intro-item="card"]`; konten: scrub per section | Cover publik fixed/terkunci sehingga layer parallax cover aktif di pratinjau (relatif scroll); publik mendapat kedalaman dari intro cover + scrub chapter/divider + parallax internal galeri. Tidak menabrak `--inv-parallax` baseline (wrapper/anak berbeda; baseline memakai properti `translate`, GSAP memakai `transform`). |
| 5. Image mask reveal | `[data-mask-reveal]` (frame profil + item galeri non-pin) | `clip-path: inset(... round radius)` → 0 + gambar scale 1.12→1 saat masuk viewport (sekali); dilewati untuk kartu galeri yang di-pin/di preview; tanpa layout shift. |
| 6. Chapter number & divider scrub | `[data-chapter-num]`, `[data-divider]` | Satu ScrollTrigger scrub per section: angka bab bergeser/rotate halus, garis divider `scaleX` menggambar; dekoratif `aria-hidden`. |
| 7. Pointer tilt 3D | `[data-gsap-tilt]` (frame profil + kartu galeri) | Hanya `(pointer: fine)`, bukan preview/touch; `gsap.quickTo` rotateX/rotateY ±3° + `transformPerspective`, kembali 0 saat pointer leave. |
| 8. Ticker scroll-aware | `[data-gsap-ticker]` | Parent `.inv-ticker` diberi skew halus (±2.2°) dari `ScrollTrigger` velocity scroll; animasi marquee CSS baseline tidak berubah/dirusak. |
| 9. Ambient particles | `[data-ambient]` + 8× `[data-ambient-dot]` | 8 titik/daun dekoratif per tema, float/rotate sangat halus via GSAP, `aria-hidden`, `pointer-events: none`. |
| 10. Cover gate exit | `[data-cover-open]` → bridge `setCoverExitAnimator` / `runCoverExit` di `undangan-motion.ts` | Timeline GSAP cover opacity/scale/blur ringan/clip + stagger judul/kartu/isi keluar, total ≤ ~500 ms; `.is-opened` tetap meng-unlock scroll seketika; fokus ke `#konten-undangan` tetap; fallback transisi CSS 360 ms bila pro belum termuat; tidak ada listener klik ganda. |

### 16.3 Pratinjau live (`/undangan/edit/pratinjau/`)

- Mode `inv--preview`/`data-preview` melewati **SplitText, pin galeri, pointer tilt**, dan mask galeri dinamis; cover tetap relatif tanpa kunci scroll.
- Setiap `postMessage` tetap memanggil `refreshInvitationMotion()` lalu `undangan-preview.ts` memanggil `refreshMotionProIfActive()`: hanya bila `html.has-gsap` aktif, modul pro diimpor dinamis dan `refreshMotionPro()` me-revert SplitText publik (bila ada), mengikat elemen mask baru tanpa duplikasi, lalu `ScrollTrigger.refresh()`. Field live tidak pernah dipecah SplitText.

### 16.4 Ukuran chunk & verifikasi

- Hasil build `npm run build --workspace=web-kala`: entry `InvitationSections.astro_*.js` **9.25 kB (gzip 3.51 kB)**; chunk GSAP terpisah `undangan-motion-pro.*.js` **135.37 kB (gzip 52.53 kB)** (core + ScrollTrigger + SplitText, dynamic chunk); tidak ada `SplitText`/`ScrollTrigger`/`registerPlugin` di chunk entry; tidak ada script inline di HTML.
- Verifikasi lokal: `test:invitations:web` lulus (73 assertion UI termasuk 13 assertion GSAP lazy), `test:htmlblock-layout`, build web-kala, `test:invitations:phase5` (122 lulus, DB skip), `test:role`, wrangler lokal halaman pratinjau 200 + CSP ketat + script eksternal.
- Risiko/catatan: pinning ScrollTrigger di dalam kolom `.inv-content` (flex column, max-width 480px) perlu diuji visual di Safari iOS/desktop nyata; SplitText dihitung setelah load/idle (font self-host preload) sehingga perubahan font sangat lambat bisa menggeser pemenggalan baris; animasi ambient/ticker/pin tetap berjalan di perangkat menengah dan perlu diuji performa nyata di HP/in-app browser WhatsApp; teardown `pagehide` mengembalikan baseline untuk back-forward cache; perilaku pointer tilt dan sticky galeri belum diuji di perangkat sentuh/desktop nyata.
