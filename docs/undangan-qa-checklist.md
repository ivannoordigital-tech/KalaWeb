# Checklist QA Adversarial — Undangan Digital Kala (PRD §15)

| Item | Nilai |
|---|---|
| Tanggal | 2026-12-28 |
| Acuan | `docs/plans/PRD_UNDANGAN_DIGITAL_KALA_2026-12-27.md` v1.2 §13 & §15 (8 template, field opsional, foto maks 6), rencana implementasi Fase 1–5 |
| Status | **Sebagian terverifikasi lokal (non-DB/mock/build/test statis)**; item bertanda ⏳ **belum bisa diuji lokal** dan wajib diuji saat rilis di lingkungan nyata |

Legenda:
- ✅ Teruji otomatis lokal (non-DB/mock/test statis) — lihat perintah/bukti di kolom.
- ⏳ Belum bisa diuji di environment ini (PostgreSQL lokal mati, Docker tidak tersedia, tidak ada akses VPS/Cloudflare/WhatsApp nyata). **Bukan klaim lulus.**

Perintah test lokal utama:

```powershell
npm run test:invitations:phase5 --workspace=cms-kala   # purge/cron/counter/ops non-DB
npm run test:invitations:phase4 --workspace=cms-kala   # RSVP non-DB
npm run test:invitations:phase3 --workspace=cms-kala   # media/editor/publish non-DB
npm run test:invitations:phase1 --workspace=cms-kala   # token/slug/admin non-DB
npm run test:role --workspace=cms-kala
npm run test:invitations:web                           # termasuk counter.test.ts (Fase 5)
npm run test:htmlblock-layout
npm run build --workspace=web-kala
npx tsc --noEmit -p apps/cms/tsconfig.json
```

## 1. Routing & SSR

| Skenario | Status | Bukti / catatan |
|---|---|---|
| GET langsung `/undangan/<slug>` & `/undangan/<slug>/<tamu>` HTML SSR | ✅ (unit parser/view) / ⏳ (HTTP nyata Worker+CRM) | `helpers.test.ts` (parse path, view model, sapaan tamu); SSR live diuji manual §10.6 runbook. |
| Draft 404, slug tidak dikenal 404, tombstone/expired 410 | ✅ (logika CMS/mock) / ⏳ (HTTP nyata) | `test-invitations-phase4` (`by-slug` 404/410), `test-invitations-phase5` (tombstone/expired/klik); `counter.test.ts` (klik 404/410). |
| `/undangan/edit` tidak tertangkap `[slug]` | ✅ statis/unit | `helpers.test.ts` (`parseInvitationPath`), `editor.test.ts`; route file `edit.astro`. |
| Route `/undangan/*` tidak muncul di build site non-main | ✅ statis | `astro.config.mjs` prune `undangan`; `helpers.test.ts` (`isMainSite`). Build multi-site nyata ⏳. |
| Halaman KalaWeb lain tidak berubah | ✅ build & `test:htmlblock-layout` | `npm run build --workspace=web-kala`; halaman lama tidak disentuh. |
| Route klik `/undangan/klik/<slug>` menang atas `[slug]` & slug `klik` direservasi | ✅ unit/statis | `counter.test.ts` (`isInvitationClickPath`, reserved `klik`), `test-invitations-phase5` (reserved CMS). HTTP live ⏳. |

## 2. Header & layout

| Skenario | Status | Bukti / catatan |
|---|---|---|
| Tanpa GTM/GA/Meta/TikTok/Clarity/`tracker.js`/Navbar/Footer situs/WA floating di undangan/editor | ✅ statis | `rsvp.test.ts`, `counter.test.ts` (layout/template tanpa tracker), `editor.test.ts`; `InvitationLayout`/`EditorLayout` terpisah. |
| CSP tanpa domain tracker; `X-Robots-Tag: noindex, nofollow`; editor `no-store`, `no-referrer` | ✅ unit | `helpers.test.ts` (header/CSP builder, `guestHeaders` no-store CSP sama tanpa `unsafe-inline`, base 200 cache publik, guest 200 no-store, Turnstile tetap), `counter.test.ts` (redirect 302 no-store, CSP). `curl -I` live ⏳. |
| `_headers` global tidak diandalkan untuk SSR | ✅ desain + unit | Middleware `src/middleware.ts`; `public/_headers` tidak diubah. |
| Route iframe pratinjau `/undangan/edit/pratinjau/` tidak membocorkan data CMS/token; header `no-store`/`no-referrer`/`noindex` + CSP ketat; `frame-ancestors 'self'`/`X-Frame-Options: SAMEORIGIN` hanya untuk route ini; editor tetap `DENY`/`'none'` | ✅ unit/statis | `editor.test.ts` (`resolveInvitationHeaders` preview vs editor, pemeriksaan statis route/script/iframe); HTTP live ⏳ |

## 3. Slug & admin

| Skenario | Status | Bukti / catatan |
|---|---|---|
| Slug kosong/spasi/huruf besar/karakter aneh/panjang/duplikat/reserved/tombstone ditolak | ✅ unit/mock | `test-invitations-phase1` (slug/tombstone/duplikat), `test-invitations-phase5` (klik reserved), `helpers.test.ts`. |
| Slug tidak bisa diubah setelah publish | ✅ unit/mock | `test-invitations-phase1` (hook `assertSlugMutable`). |
| Role non-superadmin/operator ditolak 403; tanpa login 401 | ✅ unit/mock | `test-invitations-phase1`, `test:role`; endpoint admin `invitationsAdmin.ts`. |
| Satu slug = satu undangan | ✅ unit/mock + unique index migrasi | `test-invitations-phase1`, migrasi `20261227_120000_add_invitations.ts`. DB nyata ⏳. |

## 4. Token edit

| Skenario | Status | Bukti / catatan |
|---|---|---|
| Token acak valid, salah, kosong, sangat panjang, regenerate, dipakai setelah dihapus | ✅ unit/mock | `test-invitations-phase1` (generate/hash/verify/regenerate), `test-invitations-phase3` (auth 401, IDOR), `test-invitations-phase4`, `test-invitations-phase5` (tombstone). |
| Token hanya di fragmen URL; tidak di path/query/Referer/log | ✅ statis/unit | `editor.test.ts` (token dari hash, hanya header Authorization, URL tidak memuat token); template editor shell tanpa token. Access log nyata ⏳. |
| Endpoint editor menolak tanpa token / token undangan lain | ✅ mock | `test-invitations-phase3`, `test-invitations-phase4` (IDOR 404). |

## 5. Draft & tanggal

| Skenario | Status | Bukti / catatan |
|---|---|---|
| Draft <30 hari tetap; >30 hari terhapus tanpa tombstone | ✅ mock (seleksi/aksi) / ⏳ DB nyata | `test-invitations-phase5` (purgeExpired fixture draft 40 hari; dry-run/nyata). DB integration script disediakan, skip di lokal. |
| Draft diedit menggeser `draft_expires_at` | ✅ unit/mock | `test-invitations-phase1`/`phase3` (hook `deriveInvitationSchedule`). |
| Publish tanggal kemarin ditolak; hari ini (WIB) diterima; ubah tanggal published hitung ulang `purge_at`; pelanggan tidak bisa ke tanggal lampau **termasuk saat draft bila diisi (draft boleh kosong)** | ✅ unit/mock | `test-invitations-phase3` (publish/ubah tanggal + PATCH draft lampau 400), `test-invitations-phase1` (WIB + `checkCustomerEventDateChange` draft), `editor.test.ts` (validasi klien draft lampau ditolak). |
| Draft >30 hari tanpa tombstone, URL 404 (bukan 410) | ✅ mock/statis | `phase5` (draft purge tanpa tombstone), `phase4` (`by-slug` draft 404). |

## 6. Nama tamu di URL

| Skenario | Status | Bukti / catatan |
|---|---|---|
| Kosong (default), normal, kapital/spasi, karakter khusus, emoji, sangat panjang, `<script>`, `<img onerror>`, `"><svg onload>`, `..%2f`, `%00` | ✅ unit | `helpers.test.ts` (`slugifyGuest`, `titleCaseGuest`, `limitGuestInput`, `parseInvitationPath` menolak `..`, `%2F`, NUL), `buildInvitationViewModel` escaping (Astro auto-escape, tanpa `set:html`). |
| Hanya mengubah sapaan, tidak jadi atribut/properti | ✅ unit/statis | `view.ts` (normalisasi ulang, teks di `{view.greetingLine}`); `helpers.test.ts`. Browser nyata ⏳. |

## 7. Field undangan & Maps URL

| Skenario | Status | Bukti / catatan |
|---|---|---|
| Field kosong/panjang/karakter khusus/HTML/`set:html` tidak dipakai untuk input | ✅ unit/statis | `test-invitations-phase1` (validator), `test-invitations-phase3` (PATCH field terlarang), `helpers.test.ts` & `rsvp.test.ts` (tanpa `set:html` di komponen undangan). |
| Field opsional `tagline` (100), `quote_text` (300), `quote_source` (80), `dress_code` (120): kosong valid, >batas ditolak, disanitasi, masuk DTO publik/editor & PATCH | ✅ unit/mock | `test-invitations-phase1` (validator/sanitasi/hook/DTO/PATCH), `editor.test.ts` (maxlength & patch body), `helpers.test.ts` (normalisasi DTO/view). |
| 8 template `kala-01`..`kala-08`: ID asing ditolak/fallback `kala-01`, ganti template via PATCH, admin select 8 opsi | ✅ unit/mock | `test-invitations-phase1` (8 ID valid, asing 400, PATCH switch, field select), `helpers.test.ts`/`editor.test.ts` (registry, fallback, client PATCH), `ui.test.ts` (8 file template + CSS tema). |
| Maps `javascript:`, non-https, domain aneh ditolak; tombol `rel="noopener noreferrer"` | ✅ unit/statis | `test-invitations-phase1`/`phase3` (validators), `helpers.test.ts` (`sanitizeMapsUrl`), `rsvp.test.ts`/`counter.test.ts` (template rel). |
| Pratinjau live visual editor: iframe template asli, update real-time via `postMessage` same-origin (validasi origin/type/payload), ganti template langsung, upload/hapus/urut foto + nama tamu ikut update, tanpa token/API/CMS, tanpa `innerHTML`/`set:html`, mobile overlay + Escape | ✅ unit/statis (browser nyata ⏳) | `editor.test.ts` (`buildPreviewPayload`, `parsePreviewPayload`, `derivePreviewDisplay`, `buildPreviewViewModel`, header preview, statis `edit.astro`/`undangan-preview.ts`/`pratinjau.astro`/CSS), `ui.test.ts` (prop `preview` 8 template + CSS cover relatif). Interaksi DOM nyata diuji manual saat QA rilis. |

## 8. Foto / media

| Skenario | Status | Bukti / catatan |
|---|---|---|
| >6 foto (foto ke-7 ditolak), upload paralel, PDF/SVG/HTML berpura-pura gambar, file >batas, gambar rusak, EXIF/GPS dihapus | ✅ unit/mock | `test-invitations-phase3` (magic bytes, `sharp`, EXIF/GPS, batas, limit 6, advisory lock mock, rollback), `test-invitations-phase1` (hook menolak 7 foto, menerima 6), `editor.test.ts`/`helpers.test.ts` (normalize maks 6). `sharp` nyata dijalankan di test. |
| Upload tanpa token/token undangan lain ditolak | ✅ mock | `test-invitations-phase3` (auth/IDOR). |
| Ganti/hapus foto menghapus original + `thumbnail` + `hero` + cache CDN; orphan dibersihkan | ✅ mock (file temp dir + purge mock) / ⏳ storage/CDN nyata | `test-invitations-phase3` (`deleteInvitationMedia`, storage `local`), `test-invitations-phase5` (file 3 varian terhapus, orphan media). R2 tidak dipakai (disk VPS). Cloudflare purge live ⏳. |
| Media pustaka via `invitation.photos` (tanpa `media.invitation`): tetap terhapus saat purge, editor boleh hapus/reorder, hook ambil kepemilikan, media undangan lain ditolak | ✅ mock/unit | `test-invitations-phase1` (hook tolak media undangan lain, afterChange klaim kepemilikan), `test-invitations-phase3` (DELETE/PATCH media di photos diterima; IDOR tetap 404), `test-invitations-phase5` (purge gabungan photos+query, dedup, media undangan lain dilewati). DB nyata ⏳. |
| Topologi media: `INVITATION_MEDIA_DIR`, health `mediaStorage` (`local`/`r2`), R2 tidak diaktifkan untuk undangan | ✅ unit/mock / ⏳ R2 nyata | `test-invitations-phase3` (`resolveMediaDir`, `resolveInvitationMediaStorage`, `isR2MediaStorageConfigured`), `test-invitations-phase5` (health `local` & `r2` tanpa bocor secret). Penghapusan objek R2 nyata & health VPS ⏳. |

## 9. RSVP

| Skenario | Status | Bukti / catatan |
|---|---|---|
| Nama/ucapan kosong, sangat panjang, HTML/script, **ucapan berisi URL/tautan jelas** (`http(s)://`, `www.`, `wa.me/`, `t.me/`, `bit.ly/`, domain TLD umum) ditolak `Ucapan tidak boleh berisi tautan.`; teks biasa bertitik tetap diterima; tanpa consent, field asing, IP/email ditolak | ✅ unit/mock | `test-invitations-phase4` (validasi/sanitasi/schema ketat + link ditolak 400 di validasi & endpoint), `rsvp.test.ts` (klien & proxy menolak tautan, teks biasa bertitik diterima). |
| `consent_at` tersimpan; hard delete tanpa `deleted_at` | ✅ mock / ⏳ DB nyata | `test-invitations-phase4` (mock consentAt, `payload.delete`; skema tanpa `deleted_at`), DB test skip jujur. |
| Rate limit, honeypot, Turnstile, CSRF/cross-origin | ✅ unit/mock (Turnstile mock) / ⏳ Turnstile live | `test-invitations-phase4`, `rsvp.test.ts`; live Turnstile & WAF ⏳. |
| Submit ke draft/expired/tombstone ditolak | ✅ mock | `test-invitations-phase4` (404/410), `phase5` (tombstone). |
| Pelanggan hapus entri → hilang permanen dari DB & daftar publik | ✅ mock / ⏳ DB nyata | `test-invitations-phase4` (hard delete + purge cache), E2E spec (opt-in). |

## 10. Akses & privasi

| Skenario | Status | Bukti / catatan |
|---|---|---|
| Halaman admin tanpa login/role salah ditolak | ✅ mock | `test-invitations-phase1`/`test:role`. |
| Halaman publik tidak membaca token admin; cookie admin tidak dikirim ke endpoint publik | ✅ statis/unit | `cms.ts` (hanya proxy key header, `cache:no-store`), `editor-client.ts` (`credentials: omit`), `rsvp-proxy.ts`. |
| Log tidak memuat token/RSVP/Authorization; tanpa raw IP permanen | ✅ statis/mock | `test-invitations-phase4` (static check endpoint/lib tanpa IP/console.log), `test-invitations-phase5` (audit tanpa PII/token, log ringkas), `rsvp.test.ts` (hash IP sementara). Log server nyata ⏳ (audit operasional VPS). |
| Backup/log retensi ≤30 hari; prosedur restore + purge ulang terdokumentasi | ✅ statis/dok | `test-invitations-phase5` (script backup-media/postgres/logrotate), runbook §13.5; eksekusi backup VPS ⏳. |
| Audit log >90 hari dibersihkan | ✅ mock / ⏳ DB nyata | `test-invitations-phase5` (`auditDue`/`auditDeleted`), endpoint purge. |

## 11. Cache & purge

| Skenario | Status | Bukti / catatan |
|---|---|---|
| Edit setelah publish lalu hard-refresh (<1 menit) | ⏳ (halaman dasar) / ✅ unit (guest URL) | Butuh Cloudflare token/zone nyata + Worker live; TTL `s-maxage=60` fallback terpasang (`headers.ts`), `purgeInvitationCache` diuji mock (`phase3`). URL tamu `/undangan/<slug>/<tamu>` `no-store` (unit `helpers.test.ts`; live ⏳) sehingga selalu SSR segar. |
| Link tamu tidak basi setelah edit/RSVP/hapus RSVP/purge | ✅ unit / ⏳ live | `helpers.test.ts`: guest 200 → `no-store`, CSP/security header sama; base 200 → cache publik; `isInvitationGuestPath` mengecualikan edit/api/klik. |
| Setelah purge 410; tombstone ada; data/foto/RSVP/counter hilang | ✅ mock (kecuali tombstone DB) / ⏳ DB nyata | `test-invitations-phase5` (published purge: tombstone + hapus media/varian/RSVP/counter via baris; dry-run; idempoten), E2E spec (opt-in, butuh DB test). |
| Cron dua kali idempoten & ber-lock | ✅ mock | `test-invitations-phase5` (run kedua due=0; lock busy tanpa proses; lock acquired release). Advisory lock Postgres nyata ⏳. |
| Undangan belum `purge_at` tidak terhapus; draft tidak membuat tombstone; slug tombstone ditolak | ✅ mock | `test-invitations-phase5` (future tetap, draft tanpa tombstone), `test-invitations-phase1` (tombstone slug). |
| Cron gagal sebagian dicatat & dicoba ulang; endpoint mengembalikan HTTP 500 sehingga script/systemd gagal (alert) | ✅ mock/statis | `test-invitations-phase5` (failOnce draft → failures + retry run berikut sukses; endpoint failures > 0 → 500 + JSON ringkasan, dry-run tetap 200; script `--fail` + cetak body error). Systemd/journal live ⏳. |
| Backup retention/log rotation terverifikasi | ✅ statis / ⏳ VPS | `test-invitations-phase5` (teks script/systemd/logrotate), jalankan di VPS ⏳. |
| Dry-run tidak mengubah data | ✅ mock | `test-invitations-phase5` (dry-run: counts, tidak ada delete/create, file tetap). |

## 12. Counter

| Skenario | Status | Bukti / catatan |
|---|---|---|
| View/klik tidak menghasilkan UPDATE DB per request | ✅ unit/mock | `counter.test.ts` (buffer ambang 10/60 dtk), `test-invitations-phase5` (1 UPDATE batch per slug `COALESCE(view_count...)`; fallback mock). Live Worker/DB ⏳. |
| Batch/edge flush benar; kegagalan tidak mengganggu halaman; tanpa cookie/IP/UA | ✅ unit | `counter.test.ts` (payload hanya slug/views/clicks; error swallow; secret kosong; waitUntil). |
| Counter nol/hilang setelah purge | ✅ mock | `test-invitations-phase5` (baris undangan dengan viewCount/ctaClickCount terhapus). DB nyata ⏳. |
| Klik footer lewat `/undangan/klik/<slug>` redirect CTA tetap, tanpa open redirect, hanya undangan published | ✅ unit/mock | `counter.test.ts` (302 CTA env/fallback, invalid/http fallback, query ditolak, 404/410/503, header no-store). HTTP live ⏳. |
| Tidak ada tracker pihak ketiga di halaman/editor | ✅ statis | `counter.test.ts`/`rsvp.test.ts` (template/layout tanpa tracker/script), CSP tanpa domain tracker. |

## 13. Multi-site

| Skenario | Status | Bukti / catatan |
|---|---|---|
| Build site non-main tanpa route undangan; site utama tetap | ✅ statis / ⏳ build multi-site nyata | `astro.config.mjs` prune `undangan`, `middleware.ts` guard `SITE_SLUG`; `helpers.test.ts`. Build dengan env `SITE_SLUG=<iklan>` + CMS ⏳. |

## 14. Performa mobile & WhatsApp in-app

| Skenario | Status | Bukti / catatan |
|---|---|---|
| Berfungsi di in-app browser WhatsApp Android/iOS, layar 360px, jaringan lambat | ⏳ | Tidak ada perangkat/WhatsApp nyata di environment ini. Layout mobile-first & CSS ringan sudah ada; wajib uji manual saat rilis (checklist §13.12 runbook). |
| Preview OG WhatsApp (title/description/image absolut) | ✅ unit (tag OG absolut, canonical tanpa tamu) / ⏳ preview live | `helpers.test.ts` (`buildInvitationMeta`), `meta.ts`; crawler WhatsApp nyata ⏳. |
| Font self-host, tanpa Google Fonts | ✅ statis | `public/fonts/` (Cormorant Garamond, Fredoka, Nunito, Pinyon Script + lisensi OFL & README), `invitation.css`, `InvitationLayout.astro` preload; `ui.test.ts`/`helpers.test.ts`/`rsvp.test.ts`. |
| 8 template: cover gate terkunci, countdown WIB, galeri≤5/lightbox, RSVP, tanpa audio/video/iframe/`set:html`/inline script/tracker | ✅ statis/unit | `ui.test.ts` (8 file `templates/Kala*.astro`, `InvitationSections.astro`, CSS `.inv--kala-0X`, font), `rsvp.test.ts` (RsvpForm/RsvpList), `counter.test.ts` (footer `ctaClickPath`); render SSR live di 8 template ⏳ (uji mock/dev manual saat rilis). |

## 15. E2E Playwright & integrasi DB

| Skenario | Status | Bukti / catatan |
|---|---|---|
| Alur admin create → token → editor isi/publish → publik → RSVP → rekap → hapus → purge dry_run/nyata | ⏳ (spec ada, default skip) | `tests/e2e/undangan.spec.ts` ditulis dengan guard env (`UNDANGAN_E2E=1`, URL CMS/web, secret cron, kredensial admin, opsional fixture `UNDANGAN_E2E_EXPIRED_SLUG`). Tidak dijalankan di sini karena PostgreSQL lokal tidak aktif & server CMS/Worker test tidak berjalan. Cara menjalankan ada di runbook §13.10. |
| Integrasi DB nyata (purge/migrasi/counter SQL/advisory lock) | ⏳ | Test DB di `test-invitations-phase5` (+ phase1/3/4) otomatis skip jujur saat `127.0.0.1:5432` refused. Jalankan ulang di DB lokal/staging. |
| Migrasi naik/turun | ⏳ | `npx payload migrate` / `migrate:down` butuh DB; belum dijalankan. |

## 16. Kesimpulan jujur

- **Terverifikasi lokal (non-DB/mock/build/statis):** validasi field/slug/token, header/CSP,
  cache guest `no-store` & base cache publik, pipeline `sharp` & hapus varian media, media
  pustaka via `invitation.photos` (hook/purge/editor), `INVITATION_MEDIA_DIR` & health
  `mediaStorage`, RSVP + tolak tautan + hard delete (mock), seleksi & eksekusi purge
  (mock), lock busy/acquired (mock), dry-run, error lanjut/retry, purge gagal parsial HTTP
  500, idempotensi, endpoint auth 503/401/200/405, counter validasi & 1 UPDATE batch (mock),
  buffer counter & route klik (unit/mock), script/systemd/backup/logrotate (statis),
  `bash -n` bila bash tersedia.

## 17. Status perbaikan pasca-review (2026-12-28)

| Temuan | Perbaikan | Status lokal |
|---|---|---|
| C-3 cache URL tamu basi | Guest URL (`/undangan/<slug>/<tamu>`) `no-store` via `guestHeaders`/`resolveInvitationHeaders`; base URL tetap cache pendek + purge; CSP/header keamanan sama; test builder/parsing + docs | ✅ unit (`helpers.test.ts`), build web; live Cloudflare/Worker ⏳ |
| H-1 media `invitation.photos` | `purgeInvitation`/`beforeDelete` gabung photos + query `media.invitation` (dedup, sekali hapus); hook tolak media undangan lain & klaim media pustaka; editor izinkan media di photos walau `invitation` kosong, IDOR tetap 404; test mock + runbook | ✅ mock/unit (`phase1`/`phase3`/`phase5`); DB/Cloudflare ⏳ |
| C-1/H-2 topologi media & health | `INVITATION_MEDIA_DIR` (sudah ada di kode + `.env.example`), health `mediaStorage: 'local'|'r2'`, hapus objek R2 best-effort bila SDK tersedia (original/thumbnail/hero + versi), runbook teknis konsisten | ✅ unit (`phase3`/`phase5`); R2/VPS nyata ⏳ |
| H-3 purge gagal parsial tidak terlihat | Endpoint `POST /internal/purge` → HTTP 500 + JSON ringkasan bila `failures > 0` (dry-run 200); script `--fail` exit nonzero + cetak body error ke journal; monitoring didokumentasikan; test endpoint | ✅ mock/statis (`phase5`); systemd/curl live ⏳ |
| H-4 tanggal lampau pelanggan pada draft | `checkCustomerEventDateChange` tolak tanggal lampau saat draft (kosong/null tetap boleh); validasi klien mode simpan draft; test CMS & web; admin UI tidak dibatasi | ✅ unit/mock (`phase1`/`phase3`/`editor.test.ts`); admin UI live ⏳ |
| L-1 ucapan RSVP berisi URL | Validator CMS & klien/proxy menolak URL/tautan jelas dengan pesan `Ucapan tidak boleh berisi tautan.`; teks biasa bertitik tetap diterima; test | ✅ unit/mock (`phase4`/`rsvp.test.ts`) |
| L-2/L-3/L-6 komentar counter & docs stale | Komentar retry counter jujur (batch gagal dibuang best-effort); pernyataan "belum ada Fase 3–5" di runbook diperbarui; checklist & runbook teknis diperbarui | ✅ dokumentasi/unit (`counter.test.ts`) |
- **Belum bisa diverifikasi lokal:** PostgreSQL nyata (migrasi, purge SQL, advisory lock,
  counter SQL, cascade), Cloudflare Cache Purge & WAF/Turnstile live, VPS systemd timer &
  backup volume `cms_media`, log Caddy/Docker nyata, Playwright E2E live, preview OG &
  in-app browser WhatsApp, backup/restore rehearsal. Semua item ini wajib dijalankan pada
  gate rilis (runbook §13.12) — **tidak ada klaim lulus tanpa bukti.**

## 18. Pembaruan 2026-12-28 — 8 template, field opsional, foto maks 6

| Item | Status lokal | Bukti / catatan |
|---|---|---|
| 8 template orisinal Kala (`kala-01`..`kala-08`) + pemilih kartu di editor + fallback `kala-01` | ✅ unit/statis/build | `templates.ts`, `InvitationTemplate.astro`, `templates/InvitationSections.astro`, 8 file `templates/Kala*.astro`, CSS tema di `invitation.css`, `test:invitations:web`, build `web-kala`; uji visual live 8 template ⏳. |
| Field opsional `tagline`/`quote_text`/`quote_source`/`dress_code` + migrasi `20261228_120000_add_invitation_fields.ts` | ✅ unit/mock / ⏳ migrasi DB | `test-invitations:phase1` (validasi/sanitasi/DTO/PATCH), `tsc --noEmit`, `generate:types`; `npx payload migrate` naik/turun di DB lokal/staging ⏳ (PostgreSQL lokal tidak aktif). |
| Foto maks 6 (sebelumnya 3) di CMS, endpoint media, editor, DTO, template, test | ✅ unit/mock | `test-invitations:phase1` (hook 6/7 foto), `phase3` (upload ke-7 409, paralel, `PATCH photos > 6`), `test:invitations:web` (normalize/view max 6, label editor). |
| Ganti template via PATCH tanpa reset isian form + status simpan/error; invalidasi cache published lewat PATCH | ✅ unit/mock | `editor.test.ts`, `test-invitations:phase1` (PATCH `template_id`), script `undangan-editor.ts` (`syncForm: false`). Browser nyata ⏳. |

## 19. Pembaruan 2026-12-28 - Upgrade visual editorial & animasi lightweight 8 template

| Item | Status lokal | Bukti / catatan |
|---|---|---|
| 8 template: visual editorial (tipografi, nomor bab, grid 12 kolom desktop, ticker, ornamen per tema) | OK statis/build/wrangler lokal | InvitationSections.astro, invitation.css, wrangler dev --local /undangan/edit/pratinjau/ 200; uji visual manual 8 template di HP nyata belum. |
| Modul gerak lightweight undangan-motion.ts (reveal IO, parallax rAF pasif, progress nav, active section; tanpa library) | OK unit/statis/build | 	est:invitations:web (11 assertion motion baru), chunk InvitationSections 7,01 kB / gzip 2,59 kB, tanpa script inline; CSP script-src 'self' tetap. |
| Cover gate, countdown WIB, lightbox, ticker, reduced-motion, fallback tanpa JS | OK statis/unit; perilaku interaksi nyata sebagian | CSS hide hanya di .has-motion (JS), @media (prefers-reduced-motion: reduce) mematikan parallax/float/ticker/transisi; cover gate lock + #konten-undangan:target tetap; uji keyboard/HP/WhatsApp nyata belum. |
| Pratinjau live: update ticker/galeri beranimasi + refresh motion | OK statis/wrangler lokal | undangan-preview.ts update data-inv-ticker-item, set data-reveal/data-parallax item galeri, panggil efreshInvitationMotion(); postMessage/validasi origin tetap; uji interaksi iframe nyata di browser belum. |
| Regresi keamanan/test existing | OK | 	est:invitations:web, 	est:htmlblock-layout, 	est:invitations:phase5 (122 lulus, DB skip), 	est:role, build web-kala; tanpa dependensi baru; CMS/DB/bot/WeddingPress tidak disentuh. |

## 20. Pembaruan 2026-12-28 - Efek GSAP selektif (hybrid progressive enhancement)

| Item | Status lokal | Bukti / catatan |
|---|---|---|
| Dependensi `gsap@^3.15.1` + modul lazy `undangan-motion-pro.ts` (ScrollTrigger + SplitText) | OK unit/statis/build | `apps/web-kala/package.json`, `package-lock.json`; entry `InvitationSections` 9.25 kB (gzip 3.51 kB) tanpa SplitText/ScrollTrigger; chunk pro terpisah 135.37 kB (gzip 52.53 kB); loader dynamic import setelah load + requestIdleCallback. |
| Loader skip reduced-motion / saveData / 2g / `data-inv-motion="off"`; fallback error & teardown | OK unit/statis | `undangan-invitation.ts` (`connectionIsConstrained`, `motionProDisabled`, `.catch()`), `undangan-motion-pro.ts` (`teardownMotionPro`, `pagehide`, reduce change, hapus inline style + `has-gsap`); `test:invitations:web` 13 assertion GSAP lazy. |
| 10 efek deklaratif via `data-*` (intro cover, split heading, pin galeri, layered parallax, mask reveal, chapter/divider scrub, tilt, ticker, ambient, exit cover) | OK statis/build; perilaku visual nyata sebagian | `InvitationSections.astro` (data-scene cover/gallery, data-cover-intro, data-intro-item, data-split-heading, data-gallery-card, data-mask-reveal, data-gsap-tilt, data-chapter-num, data-divider, data-gsap-parallax, data-gsap-ticker, data-ambient-dot), `invitation.css` aturan `.has-gsap` + `.inv-ambient` + `.is-gsap-opening`; uji pin/tilt/scroll di perangkat nyata belum. |
| Preview aman: tanpa SplitText/pin/tilt; `refreshMotionPro()` via postMessage hanya bila `has-gsap` | OK statis/build/wrangler lokal | `undangan-preview.ts` (`refreshMotionProIfActive`), `refreshMotionPro()` revert SplitText/refresh ScrollTrigger; field live tidak dipecah; uji interaksi iframe di browser nyata belum. |
| Fallback tanpa JS/GSAP/reduced-motion/preview/mobile: konten terlihat, baseline utuh, CSP ketat | OK unit/statis/lokal | CSS hide GSAP hanya di `.has-gsap`; baseline `has-motion` + IO tetap; cover gate `:target` tetap; tanpa inline script/style/CDN; `test:invitations:web`, `test:htmlblock-layout`, `test:invitations:phase5`, `test:role`, build web-kala lulus; verifikasi live setelah push. |
| Batas belum teruji | - | Performa pin/ScrollTrigger di HP kelas menengah & in-app browser WhatsApp, geser baris SplitText setelah font lambat, pointer tilt nyata, bfcache `pagehide`, dan uji visual manual 8 template di perangkat nyata. |
