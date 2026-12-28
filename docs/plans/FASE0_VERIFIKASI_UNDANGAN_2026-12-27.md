# Laporan Fase 0 — Verifikasi Read-Only Undangan Digital Kala

| Item | Nilai |
|---|---|
| Tanggal | 2026-12-27 |
| Sifat | Read-only: hanya baca repo, file konfigurasi lokal (nama key saja), dan GET/HEAD publik ke domain; **tidak ada perubahan kode/DB/data** |
| Acuan | `docs/plans/PRD_UNDANGAN_DIGITAL_KALA_2026-12-27.md`, `docs/plans/RENCANA_IMPLEMENTASI_UNDANGAN_DIGITAL_KALA_2026-12-27.md` |
| Hasil | Arsitektur SSR saat ini dapat dipakai untuk `/undangan/*`; beberapa item operasional (dashboard Cloudflare, VPS, log) diverifikasi saat implementasi karena tidak dapat diakses dari lingkungan lokal |

---

## 1. Ringkasan

1. **SSR sudah aktif di produksi.** Route SSR `editor-view` merespons 401 (tanpa token) dan `/api/preview-health/` merespons JSON `cmsReachable: true`. Artinya frontend Astro + adapter Cloudflare yang sekarang **sudah bisa** menjalankan route `/undangan/*` dengan `export const prerender = false` tanpa mengganti arsitektur/deploy.
2. **`_headers` tidak berlaku untuk respons SSR.** Halaman statis `/` membawa CSP global + HSTS dari `_headers`, sedangkan respons SSR 401 dari `/editor-view/healthcheck/` **tidak** membawa CSP/HSTS. Header keamanan `/undangan/*` wajib dipasang di respons Worker/Astro (middleware atau `Astro.response.headers`).
3. **Route `/undangan/` masih kosong (404).** Tidak ada konflik dengan route KalaWeb saat ini; `/kebijakan-privasi` sudah hidup (200).
4. **CMS dapat dihubungi dari Worker.** `https://admin.kalababyspa.com` merespons (401 untuk token preview salah = perilaku benar). Worker → CMS internal API layak dipakai.
5. **Keputusan penyimpanan foto: disk VPS.** Tanpa R2; file akan dikompres (WebP ≤1600 px) dan dihapus original + `thumbnail` + `hero` saat ganti/hapus/purge. Payload lokal sudah menghapus file asli + semua `sizes`; volume Docker `cms_media` perlu strategi backup khusus.
6. **Gap operasional utama:** backup media otomatis belum ada (script hanya backup Postgres), log Docker/Caddy di VPS belum diverifikasi, izin token Cloudflare untuk cache purge/analytics/Turnstile belum dicek dari dashboard. Semua dijadwalkan saat fase implementasi/operasional (Fase 5) dan tidak menghalangi Fase 1.

---

## 2. Bukti verifikasi

### 2.1 Frontend & SSR (publik, GET/HEAD)

| Pemeriksaan | Hasil |
|---|---|
| `HEAD https://kalababyspa.com/` | `200`, `CF-Cache-Status: HIT`, `Cache-Control: public, max-age=0, must-revalidate`, ada CSP global (mengizinkan GTM/GA/Clarity/Meta/TikTok/`app.kalababyspa.online`), HSTS, Referrer-Policy `strict-origin-when-cross-origin` |
| `GET https://kalababyspa.com/editor-view/healthcheck` | `301` → `/editor-view/healthcheck/` (trailing slash) |
| `GET https://kalababyspa.com/editor-view/healthcheck/` | `401 Unauthorized`, body teks "Akses pratinjau ditolak: Token tidak disertakan…" → **SSR berjalan**; **tanpa** CSP/HSTS/Referrer-Policy dari `_headers` |
| `GET https://kalababyspa.com/api/preview-health/` | `200`, JSON `{"mode":"cms-proxy","cmsUrl":"https://admin.kalababyspa.com","cmsReachable":true,"cmsStatus":401,...}`, `Cache-Control: no-store`, `x-robots-tag: noindex, nofollow` |
| `GET https://kalababyspa.com/undangan/` (follow redirect) | `404 text/html` → belum ada route undangan; aman dipakai |
| `GET https://kalababyspa.com/kebijakan-privasi` | `200 text/html` (halaman CMS/fallback ada) |
| `HEAD https://admin.kalababyspa.com/api/preview-draft?token=healthcheck` | `401 Unauthorized` + `Cache-Control: no-store` → CMS hidup dan menolak token palsu dengan benar |

**Interpretasi arsitektur (dipakai sebagai acuan):**
- Frontend tetap Astro `output: 'static'` + adapter Cloudflare; halaman publik lama tetap statis di edge; hanya route `/undangan/*` dan `/undangan/edit` yang SSR (`export const prerender = false`), mengikuti pola `editor-view`/`preview-health` yang sudah terbukti.
- Mekanisme build/deploy yang tepat (Cloudflare Pages dengan `_worker.js` vs Workers + Assets via `wrangler deploy`) belum dapat dipastikan hanya dari header publik; **tidak perlu diputuskan sekarang** karena route SSR yang ada sudah berjalan. Saat implementasi, ikuti pipeline deploy yang sekarang dipakai tim; jangan mengubah situs statis menjadi SSR penuh.
- Route dinamis dengan trailing slash: respons SSR 401 tidak di-redirect; route `[...slug]` perlu menangani path `/undangan/<slug>` dan `/undangan/<slug>/` (Astro `params.slug` mengabaikan trailing slash; verifikasi di test Fase 2). Untuk `/undangan/edit` (tanpa slash) vs `/undangan/edit/` — pastikan keduanya menuju shell editor atau redirect yang aman.
- Karena `_headers` tidak berlaku untuk SSR, CSP ketat, `X-Robots-Tag`, `Referrer-Policy: no-referrer`, `Cache-Control` dipasang di kode route/middleware. Untuk halaman publik SSR, header HSTS/nosniff juga disetel eksplisit (tidak terlihat pada respons SSR saat ini).

### 2.2 CMS, Docker, media & penghapusan file

| Pemeriksaan | Hasil |
|---|---|
| `apps/cms/package.json` | Payload `3.91.0`, Next `15.4.11`, `@payloadcms/db-postgres`, `sharp ^0.34.5`, `@payloadcms/storage-s3`; `next.config.mjs` `output: 'standalone'` |
| `apps/cms/docker-compose.yml` | Container `kala-cms-app`; media di volume Docker bernama `cms_media:/app/public/media`; jaringan eksternal `wa-clinic-bot_default` (jangan mengubah jaringan/container bot); env via `.env` |
| `apps/cms/Dockerfile` | Runtime user `nextjs`; `/app/public/media` dibuat & di-`chown`; build standalone |
| Env lokal (`apps/cms/.env`, hanya nama key yang dibaca) | `DATABASE_URI`, `PAYLOAD_SECRET`, `NEXT_PUBLIC_SERVER_URL` — **tidak ada** key R2/Cloudflare di env lokal; env produksi ada di VPS/dashboard dan akan dicek saat eksekusi |
| `apps/web-kala/.env` (nama key) | `PAYLOAD_URL`, `PUBLIC_GTM_ID`, `ALLOW_FALLBACK` |
| `apps/cms/src/collections/Media.ts` | `staticDir: apps/cms/public/media`; `imageSizes` `thumbnail` 400×300 & `hero` 1200×630 (WebP); `delete` hanya `superadmin`/`operator`; `create` semua user login (endpoint undangan wajib membatasi sendiri) |
| Penghapusan file Payload lokal | `node_modules/payload/dist/uploads/deleteAssociatedFiles.js`: menghapus `doc.filename` **dan** seluruh `doc.sizes` (`thumbnail`, `hero`) dari `staticDir` (path traversal dijaga) |
| Penghapusan file adapter S3 | `node_modules/@payloadcms/storage-s3/dist/adapter.js` → `handleDelete` → `deleteFile.js` `deleteObject` per file; karena keputusan **disk VPS**, adapter R2 tidak dipakai untuk undangan |
| Lokasi media produksi | Karena Docker volume `cms_media`, file tidak berada di path host `/var/www/kalaweb/apps/cms/public/media`; backup/cleanup harus lewat volume Docker (atau `docker cp`), bukan path runbook lama |
| `_worker.js` & aset | `apps/web-kala/scripts/ensure-assetsignore.mjs` menulis `dist/.assetsignore` (kecualikan `_worker.js`); sesuai `wrangler.jsonc` |

### 2.3 Backup, log, scheduler

| Pemeriksaan | Hasil |
|---|---|
| `apps/cms/scripts/backup-postgres.sh` | Dump `pg_dump | gzip` harian; retensi lokal 30 hari (`find ... -mtime +30 -delete`); sinkron R2 opsional bila `aws` CLI + `R2_BUCKET_NAME` tersedia; **tidak** membackup media |
| `docs/runbook-teknis.md` | Menyarankan cron Postgres `0 2 * * *`; backup media hanya prosedur manual `tar` ke path host (perlu disesuaikan ke volume Docker); restore Postgres lewat script; Caddy admin ada di `/opt/wa-clinic-bot/Caddyfile` (di luar repo KalaWeb — jangan diubah tanpa koordinasi) |
| `.github/workflows/scheduled-build.yml` | Hanya rebuild/deploy hook harian 00:00 UTC (07:00 WIB); bukan purge data |
| Log aplikasi | CMS menulis ke stdout container → Docker logs; konfigurasi rotasi Docker/Caddy (access log) belum ada di repo — perlu cek/atur di VPS Fase 5 agar access log ≤30 hari dan log aplikasi tidak memuat token/RSVP/Authorization |
| Systemd/cron VPS | Belum ada file timer di repo; akan ditambahkan template `apps/cms/ops/systemd/` di Fase 5 |

### 2.4 Desain, aset, legal

| Pemeriksaan | Hasil |
|---|---|
| Palet Kala (`apps/web-kala/tailwind.config.mjs`, `global.css`) | peach `#FFBE9C`, peach-2 `#FFD9C4`, peach-3 `#FFEFE5`, cream `#FFF9F4`, ink `#4B2E22`, muted `#86675A`, accent `#B3471E`, line `#F6DCCD`, WA `#0E733D` |
| Font | Tailwind: `Fredoka` (brand), `Nunito` (sans); situs saat ini memuat dari Google Fonts; **tidak ada file font di `apps/web-kala/public`** → unduhan font OFL untuk self-host dilakukan Fase 2/3 |
| Logo & OG | `public/images/logo-kala.svg|png|webp`, `logo-icon.*`, `og-kala-homecare.png` tersedia; dipakai untuk favicon/OG fallback undangan |
| Legal | `/kebijakan-privasi` hidup (200); fallback konten di `apps/web-kala/src/pages/[slug].astro` dan seed CMS; draf tambahan undangan disiapkan di Fase 4, admin yang publish |

### 2.5 Cloudflare / analytics / anti-bot

- Key `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_PROJECT_NAME` ada di `apps/cms/.env.example` (untuk cek status deploy), tetapi tidak ada di env lokal; izin aktual token (cache purge, Web Analytics, Turnstile) dicek saat implementasi dengan akses dashboard yang diberikan.
- `public/_headers` CSP mengizinkan `static.cloudflareinsights.com` + `*.cloudflareinsights.com` (Cloudflare Web Analytics) — halaman statis lama sudah siap; untuk halaman undangan SSR, CSP ketat dibuat sendiri dan Web Analytics **cookieless** dapat dipakai lewat beacon tanpa tracker pihak ketiga (verifikasi konfigurasi di dashboard). Bila tidak aktif → fallback counter batch sesuai rencana.

---

## 3. Keputusan pemilik produk yang dikunci

1. URL: `/undangan/<slug ditulis admin>/<nama penerima undangan>`; slug ditentukan admin, segmen tamu dari URL.
2. Arsitektur: ikuti yang sekarang (Astro + adapter Cloudflare, SSR per-route); tidak mengganti pipeline deploy.
3. Foto: disk VPS; kompres WebP ≤1600 px kualitas ±80–82 + `thumbnail`/`hero`; batas ukuran; backup media ≤30 hari.
4. Cache purge Cloudflare: diizinkan; fallback TTL pendek bila izin belum tersedia.
5. Anti-bot RSVP: honeypot + rate limit dulu; Turnstile bila tersedia.
6. Statistik: Cloudflare Web Analytics (cookieless); fallback counter batch.
7. Desain: aset Kala yang ada + font Fredoka/Nunito self-host; desain awal dibuat, tim Kala approve.
8. Akses VPS: diizinkan untuk cron/systemd/log/backup.
9. Kebijakan privasi: draf disiapkan, admin yang publish.
10. Pengujian: lokal (tanpa staging); produksi hanya dry-run.
11. Admin dapat mengedit semuanya, termasuk tanggal acara lampau (peringatan + audit log); pelanggan tidak bisa ke tanggal lampau.
12. Eksekusi: Fase 0 selesai → menunggu persetujuan Fase 1.

---

## 4. Gap yang dibawa ke fase berikutnya

| Item | Fase | Catatan |
|---|---|---|
| Konfirmasi pipeline deploy aktual & lokasi env produksi Worker | Fase 1/2 (saat siap deploy) | SSR terbukti jalan; ikuti cara deploy yang ada; jangan ubah statis |
| Middleware/response headers SSR (`/undangan/*`) | Fase 2 | Terbukti `_headers` tidak berlaku untuk SSR |
| Verifikasi izin Cloudflare purge cache/Web Analytics/Turnstile | Fase 1/2/5 (butuh akses dashboard) | User sudah menyetujui |
| Self-host font Fredoka/Nunito | Fase 2/3 | Unduh file OFL, simpan di `public/fonts`, tanpa Google Fonts di halaman undangan |
| Backup media volume Docker `cms_media` + retensi ≤30 hari | Fase 5 | Script baru; path runbook lama perlu dikoreksi |
| Rotasi log Docker/Caddy ≤30 hari & pastikan log tanpa token/RSVP | Fase 5 (butuh VPS) | Caddy config ada di `/opt/wa-clinic-bot/` — koordinasi, jangan mengubah repo bot |
| Cron/systemd purge di VPS | Fase 5 | User mengizinkan akses VPS |
| Halaman privacy: tambah bagian undangan | Fase 4 | Draf disiapkan; publish oleh admin |
| Uji build SSR lokal + production smoke test | Fase 2+ | Fase 0 tidak menjalankan build (menulis `dist/`, di luar sifat read-only) |

---

## 5. Rekomendasi gate

Fase 0 selesai tanpa perubahan kode. **Rekomendasi: setujui Fase 1** (koleksi Payload + migrasi + endpoint admin/token + test). Kode mulai ditulis hanya setelah persetujuan Fase 1 dari pemilik produk.
