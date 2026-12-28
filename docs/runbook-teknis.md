# Runbook Teknis KalaWeb (Astro SSG & Payload CMS)

Dokumen panduan operasional teknis, pemulihan bencana (disaster recovery), rotasi rahasia (*secrets*), dan prosedur *deployment* untuk platform Kala Moms and Baby Spa.

---

## 1. Arsitektur Sistem

```
[Pengunjung Web] ΓöÇΓöÇ> [Cloudflare Pages CDN] (Astro SSG - Statis Murni)
                             Γû▓ (Build Hook saat Publish)
[Admin/Bidan]    ΓöÇΓöÇ> [Cloudflare Access / HTTPS]
                             Γöé
                             Γû╝
                    [Payload CMS - VPS Ubuntu]
                             Γöé
                  ΓöîΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓö┤ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÉ
                  Γû╝                     Γû╝
          [PostgreSQL DB]       [Cloudflare R2]
          (kala_cms_db)         (Media & Aset Gambar)
```

- **Frontend:** Astro 5 SSG di Cloudflare Pages / Workers.
- **CMS:** Payload CMS 3.x (Next.js 15) di VPS Linux via Docker (`kala-cms-app`).
- **Database:** PostgreSQL di VPS (`kala_cms_db` dengan user `kala_cms_user`).
- **Media Storage:** Cloudflare R2 via S3 Storage Adapter.
- **Deploy Trigger:** Debounced Deploy Hook (60s cooldown, 2.5s DB safety delay).

---

## 2. Backup & Restore Database PostgreSQL

### 2.1 Backup Otomatis Harian
Script backup otomatis terletak di:
`apps/cms/scripts/backup-postgres.sh`

Karakteristik:
- Dump terkompresi `gzip` disimpan secara lokal di `/var/backups/kala-postgres`.
- Rotasi lokal otomatis: menghapus backup yang lebih tua dari 30 hari.
- Diunggah ke bucket Cloudflare R2 (`s3cmd` / `aws cli` atau `rclone`).
- Penjadwalan via cron harian:
  ```bash
  # crontab -e
  0 2 * * * /var/www/kalaweb/apps/cms/scripts/backup-postgres.sh >> /var/log/kala-backup.log 2>&1
  ```

### 2.2 Prosedur Restore Database (Uji Terverifikasi)
Script restore terletak di:
`apps/cms/scripts/restore-postgres.sh`

Langkah-langkah:
1. Pastikan layanan Payload dihentikan sementara:
   ```bash
   cd /var/www/kalaweb/apps/cms && docker compose stop cms
   ```
2. Jalankan perintah restore dengan menentukan file backup:
   ```bash
   /var/www/kalaweb/apps/cms/scripts/restore-postgres.sh /var/backups/kala-postgres/kala_cms_db_20261020_020000.sql.gz
   ```
3. Verifikasi data:
   ```bash
   sudo -u postgres psql -d kala_cms_db -c "SELECT count(*) FROM articles;"
   sudo -u postgres psql -d kala_cms_db -c "SELECT count(*) FROM services;"
   ```
4. Nyalakan kembali layanan Payload CMS:
   ```bash
   cd /var/www/kalaweb/apps/cms && docker compose start cms
   ```

### 2.3 Prosedur Snapshot Pra-Perubahan & Rollback Checklist (FIX-013)
Sebelum melakukan rilis kode, migrasi skema database, atau perubahan konfigurasi besar (Phase 0 / Tier 1):
1. **Buat Snapshot Database On-Demand:**
   ```bash
   TIMESTAMP=$(date +%Y%m%d_%H%M%S)
   docker exec -t kala-postgres pg_dump -U kala_cms_user -d kala_cms_db | gzip > /var/backups/kala-postgres/pre_release_${TIMESTAMP}.sql.gz
   ```
2. **Backup Media & Uploads Lokal:**
   ```bash
   tar -czf /var/backups/kala-media/media_pre_release_${TIMESTAMP}.tar.gz -C /var/www/kalaweb/apps/cms/public/media .
   ```
3. **Uji Simulasi Restore di Staging:**
   - Jalankan restore dump snapshot ke container DB staging (`kala_cms_staging_db`).
   - Pastikan count tabel `articles`, `services`, `pages`, `users`, `testimonials` cocok 100%.
4. **Rollback Checklist:**
   - Jika CMS gagal boot: pulihkan commit git sebelumnya via `git checkout HEAD~1`.
   - Jika integritas DB rusak: jalankan `restore-postgres.sh /var/backups/kala-postgres/pre_release_${TIMESTAMP}.sql.gz`.
   - Jika akun admin terkunci: jalankan darurat `npm run set:superadmin admin@kalababyspa.com`.

---

## 3. Rotasi Rahasia (*Secrets*) & Kunci Akses

Lakukan rotasi minimal setiap 6 bulan atau saat pergantian tim teknis:

### 3.1 Database Password
1. Ganti password di PostgreSQL:
   ```sql
   ALTER USER kala_cms_user WITH PASSWORD 'PasswordBaruYangSangatKuatDanPanjang123!';
   ```
2. Perbarui `DATABASE_URI` di file `apps/cms/.env`:
   ```env
   CMS_DB_PASSWORD=PasswordBaruYangSangatKuatDanPanjang123%21
   DATABASE_URI=postgresql://kala_cms_user:PasswordBaruYangSangatKuatDanPanjang123%21@postgres:5432/kala_cms_db
   ```
3. Restart CMS:
   ```bash
   cd /var/www/kalaweb/apps/cms && docker compose restart cms
   ```

### 3.2 Payload CMS Secret
1. Generate token baru:
   ```bash
   openssl rand -hex 32
   ```
2. Perbarui `PAYLOAD_SECRET` di `apps/cms/.env`.
3. Restart CMS. *(Catatan: Sesi login admin aktif akan ter-logout otomatis).*

### 3.3 Cloudflare Pages Deploy Hook
1. Masuk ke Dashboard Cloudflare Pages > KalaWeb > Settings > Builds & Deployments > Deploy hooks.
2. Buat deploy hook baru, catat URL-nya, lalu hapus hook lama.
3. Perbarui `CLOUDFLARE_DEPLOY_HOOK_URL` di `apps/cms/.env`.
4. Uji publish artikel di CMS untuk memverifikasi pemicuan build baru.

---

## 4. Rollback & Penanganan Kegagalan Build

### 4.1 Fail-Safe Build Protection
- Pada `apps/web-kala/src/lib/payload.ts`, di mode production (`ALLOW_FALLBACK=false`), jika CMS mati/tidak bisa diakses saat build, proses build **sengaja digagalkan (exit 1)**.
- **Hasil:** Cloudflare Pages otomatis mempertahankan versi situs sebelumnya yang masih sehat. Pengunjung tidak akan pernah melihat situs rusak (*white screen* / data kosong).

### 4.2 Rollback Manual Cloudflare Pages
1. Buka Cloudflare Dashboard > Pages > `kala-web`.
2. Klik tab **Deployments**.
3. Cari deployment sukses terakhir sebelum masalah terjadi.
4. Klik tombol **Manage Deployment** > **Rollback to this deployment**.
5. Situs langsung aktif kembali dalam hitungan detik.

### 4.3 Backup & Smoke Test Landing Page
- **Backup harian** Page 11 + Template 1:
  ```bash
  # Di VPS (host tidak memiliki Node.js): jalankan lewat container
  cd /opt/kalaweb && bash scripts/backup-landing-docker.sh

  # Di mesin dengan Node.js terpasang:
  npm run backup:landing
  ```
  File JSON ditulis ke `backups/pages/` dan `backups/page-templates/`; maksimal 30 file per jenis. Cron yang disarankan:
  ```cron
  0 3 * * * cd /opt/kalaweb && bash scripts/backup-landing-docker.sh >> backups/landing-backup.log 2>&1
  ```
  Cron ini sudah terpasang di `klinik-server-baru` (20 November 2026).
- **Restore** konten: ambil file JSON terbaru, lalu PATCH `layout` ke CMS (lihat `backups/README.md`) atau pulihkan versi dokumen dari Payload.
- **Smoke test** sebelum/sesudah rilis:
  ```bash
  npm run build --workspace=web-kala
  npm run test:smoke
  ```
  Test memakai Chrome terpasang (`channel: chrome`), tanpa download browser.
- **Pemeriksaan tambahan:** `npm run check:landing-css` (drift CSS CMS) dan `npm run check:landing-links` (link/CTA).
- **CI:** `.github/workflows/landing-smoke.yml` menjalankan build + smoke test otomatis.

---

## 5. Integrasi Database Bersama (PostgreSQL VPS Γåö WA Clinic Bot)

### 5.1 Isolasi Multi-Database
PostgreSQL di VPS melayani dua sistem secara independen dalam 1 Docker network (`wa-clinic-bot_default`):
- `wa_clinic_db` (Milik Bot WA: Pasien, Chat, Booking, Penugasan Bidan)
- `kala_cms_db` (Milik CMS: Master Katalog Layanan, Artikel E-E-A-T, Testimoni, Settings)

User `kala_cms_user` hanya memiliki hak akses ke `kala_cms_db` dan schema `public`-nya, tidak bisa mengakses tabel percakapan/medis bot.

### 5.2 Referensi Kunci Alami (Natural Keys)
- **Layanan:** `services.refCode` (unik, misal: `KALA-SRV-DUO`)
- **Bidan:** `midwives.strNumber` (unik, nomor STR Kemenkes RI)
- **Area Layanan:** `service-areas.slug` (unik, misal: `surabaya-barat`)
- **Jam Kerja:** `site-settings.operationalSchedule` (format JSON terstruktur)

### 5.3 Akses Bot ke API CMS
Bot WA memanggil CMS via internal Docker URL:
- Header: `Authorization: users API-Key <CMS_BOT_API_KEY>`
- Ambil Katalog: `GET http://kala-cms-app:3000/api/services?where[active][equals]=true&sort=order&depth=0&limit=100`
- Kirim Feedback Pasien: `POST http://kala-cms-app:3000/api/testimonials` (status otomatis `active: false` untuk di-review admin)

---

## 6. Proteksi & Hardening VPS

1. **Firewall (UFW):**
   - Hanya buka port `22` (SSH, disarankan non-standar), `80` (HTTP), dan `443` (HTTPS).
   - Port `5432` (Postgres) **dilarang dibuka ke publik** (bind ke internal docker / `127.0.0.1`).
2. **Cloudflare Zero Trust / Access:**
   - Pasang proteksi Cloudflare Access di depan `admin.kalababyspa.com` (OTP via email/2FA).
3. **Fail2ban:**
   - Aktifkan perlindungan terhadap brute force SSH dan rate limit login admin.
4. **Monitoring Uptime:**
   - Pasang UptimeRobot atau Better Stack pada:
     - `https://kalababyspa.com` (Target respons < 300ms)
     - `https://admin.kalababyspa.com/admin` (Portal Admin CMS)
     - `https://admin.kalababyspa.com/api/deploy-status` (Wajib Header `Authorization: users API-Key <API_KEY>`)
   - Integrasikan alert langsung ke WhatsApp/Telegram PIC.
5. **Routing CMS di Caddy:**
   - `admin.kalababyspa.com` dilayani Caddy dari `/opt/wa-clinic-bot/Caddyfile` dengan target `kala-cms-app:3000`.
   - **Jangan hapus blok `admin.kalababyspa.com`** saat merapikan Caddyfile. Jika blok hilang, Cloudflare menampilkan **525 SSL Handshake Failed**.
   - Setelah mengubah Caddyfile, **restart** container Caddy (`docker restart wa-clinic-bot-caddy-1`). `caddy reload` saja tidak cukup karena bind-mount file bisa masih memakai inode lama.
   - Verifikasi cepat: `npm run test:admin-domain` (harus 200/redirect, bukan 525).

---

## 7. Matriks Kontak & Eskalasi Darurat

| Peran | Tanggung Jawab | Jalur Komunikasi |
| :--- | :--- | :--- |
| **Lead Developer** | Infrastruktur, VPS, DB, Cloudflare | WA Tim Darurat & Email |
| **Ops Admin** | Jadwal Bidan, Verifikasi Order WA | Grup WA Operasional |
| **Bidan Koordinator** | Validasi Konten Medis & STR | WA Medis |
| **Marketing Lead** | Kampanye Ads, GTM, Meta Pixel | WA Marketing |

---

## 8. Audit Cepat Keamanan, Preview & Deploy (T0.7 ΓÇö 10 Des 2026)

| Item Audit | Hasil Pemeriksaan Repo & `.env.example` | Tindak Lanjut |
| :--- | :--- | :--- |
| **Secret di Git** | Hanya `apps/cms/.env.example` dan `apps/web-kala/.env.example` yang ter-track (`git ls-files "*.env*"`); tidak ada `.env` produksi di repo. | Tetap rotasi `PAYLOAD_SECRET`, `PREVIEW_SECRET`, `CMS_BOT_API_KEY`, dan password DB pada jadwal maintenance. |
| **Preview Token & URL** | `PREVIEW_BASE_URL` dan `PREVIEW_SECRET` terdokumentasi di `apps/cms/.env.example` dan `apps/web-kala/.env.example`; `endpoints/preview.ts` mewajibkan `PREVIEW_SECRET` dan memakai `PREVIEW_BASE_URL`. | Pastikan `PREVIEW_BASE_URL` dan `PREVIEW_SECRET` identik antara CMS dan Cloudflare Pages production. |
| **Unpublish & Delete Deploy** | `Articles`, `Pages`, `LandingPages`, `Services`, `ServiceAreas`, `Midwives`, `Testimonials`, `FAQ`, `Redirects`, `BlockTemplates`, dan `SiteHomeSettings` seluruhnya memanggil `triggerCloudflareDeploy` di `afterChange` (termasuk `unpublish`) dan `afterDelete`. | Terverifikasi di kode; uji E2E unpublish setelah deploy berikutnya. |
| **Single Source Artikel** | `ARTICLES_CMS_ONLY` ditambahkan di `apps/web-kala/.env.example` (default `false` untuk transisi). | Jalankan `npm run import:articles --workspace=cms-kala` di CMS, lalu set `ARTICLES_CMS_ONLY=true` di Cloudflare Pages production. |

---

## 9. Konsolidasi Landing & Media (T4.1ΓÇôT4.6 ΓÇö 10 Des 2026)

### 9.1 Satu sumber landing page

`LandingPages` legacy sudah dipensiunkan. Semua halaman promosi sekarang hidup di koleksi **Pages** dengan `pageType = landing` dan URL `/sales/[slug]`.

| Langkah | Perintah | Catatan |
| :--- | :--- | :--- |
| Simulasi migrasi | `npm run migrate:landing:dry --workspace=cms-kala` | Read-only. Jika DB tidak aktif, memakai data sampel dan **bukan** verifikasi data nyata. |
| Eksekusi migrasi | `npm run migrate:landing --workspace=cms-kala` | Idempotent, matching `(site, slug)`. Tidak menimpa halaman non-landing. |
| Cutover produksi | `npm run migrate:landing:publish --workspace=cms-kala` | Seperti migrasi live, tetapi menerbitkan (`_status: published`) agar halaman legacy yang sebelumnya tampil lewat fallback tidak hilang. |
| Verifikasi pasca-migrasi | `npm run migrate:landing:verify --workspace=cms-kala` | Gagal (exit 1) jika ada slug legacy yang belum ada atau duplikat. |
| Regression kontrak | `npm run test:landing-consolidation --workspace=cms-kala` | 45 assertion: mapping blok, status, site, Media, flag. |

Catatan operasional:

- Script migrasi menyalakan `LANDING_PAGES_LEGACY=true` untuk prosesnya sendiri, jadi tetap bisa membaca arsip meskipun produksi sudah mematikan legacy.
- Tiga halaman legacy produksi (`bayi-kolik`, `pijat-newborn`, `reservasi-online`) tercatat `_status: draft` tetapi sudah live lewat fallback hardcoded. Karena itu cutover produksi **wajib** memakai `--publish`; verifikasi ulang dengan `migrate:landing:verify` setelahnya.
- Tabel `landing_pages` **tidak dihapus**. Tabel disimpan sebagai arsip minimal 1 rilis; migrasi destruktif dilakukan terpisah setelah rollback tidak lagi dibutuhkan.
- Jangan menjalankan migrasi langsung ke produksi. Urutan: staging ΓåÆ site `ads` ΓåÆ `main`.

### 9.2 Feature flag & rollback

Hanya ada **satu** flag: `LANDING_PAGES_LEGACY`.

| Nilai | Efek |
| :--- | :--- |
| `false` (default) | Koleksi `landing-pages` tidak terdaftar di CMS; `/sales/*` hanya membaca Pages. |
| `true` | Koleksi legacy terdaftar kembali; `/sales/*` memberi prioritas pada data legacy (rollback darurat). |

Rollback darurat:

1. Set `LANDING_PAGES_LEGACY=true` di environment **cms-kala** dan **web-kala** (nilainya harus sama).
2. Deploy ulang CMS + web.
3. Jalankan smoke test `/sales/bayi-kolik`, `/sales/pijat-newborn`, `/sales/reservasi-online`.
4. Setelah pulih, kembalikan ke `false` dan jalankan `migrate:landing:verify`.

### 9.3 Media: alt, folder, crop, WebP

- `Media.alt` wajib dan minimal 3 karakter (divalidasi di server, bukan hanya UI).
- Folder media: `baby-newborn`, `moms-lactation`, `midwives-clinic`, `documents`, `banners-promo`, `general`.
- Crop + focal point aktif; upload baru otomatis dikonversi ke WebP (`quality 85`), thumbnail `400├ù300` WebP.

Audit:

| Perintah | Cakupan |
| :--- | :--- |
| `npm run audit:media --workspace=cms-kala` | Semua media (bukan hanya 50), alt gambar, URL 404. |
| `npm run audit:media:pages --workspace=cms-kala` | Audit halaman hasil build (hingga 50): `<img>` tanpa alt + aset 404. Tidak butuh DB. Tambahkan `--with-media` untuk sekaligus mengaudit pustaka media. |
| `npm run test:media` | Audit `dist/` tanpa network: URL media relatif bocor, aset lokal hilang, alt kosong. |

Pixel pelacakan 1├ù1 (Meta/GA/TikTok) otomatis dikecualikan dari kewajiban alt.

### 9.4 Visual regression `/sales/*`

```bash
npm run build --workspace=web-kala
npm run test:visual:sales          # Playwright test runner (Chrome sistem)
npm run screenshot:sales           # screenshot manual desktop + mobile
```

`test:visual:sales` memeriksa semua rute `/sales/*` yang ada di `dist/`: status < 400, H1 terlihat, tidak ada horizontal overflow, tidak ada error JavaScript, dan semua `<img>` konten punya `alt`. Screenshot dilampirkan ke test report.

### 9.5 Gate Fase 4

- [ ] `migrate:landing:verify` exit 0 (semua slug legacy ada tepat satu di Pages).
- [ ] `test:media` lulus (0 alt kosong, 0 aset hilang).
- [ ] `audit:media:pages` lulus pada 50 halaman teratas.
- [ ] `test:visual:sales` lulus desktop + mobile.
- [ ] Dashboard CMS tidak menampilkan menu Landing Page legacy.

---

## 10. Monitoring Scheduled Post (`payload_jobs` ΓÇö ED-004 lanjutan)

> **Status (Terakhir diperbarui: 18 Desember 2026; rujukan: commit `d9c64d5` / ┬º10.4):** rangkaian perubahan scheduled post tercatat pada commit `d9c64d5` (lihat catatan keputusan deploy ┬º10.4, 2026-12-18). Status deploy produksi/runner aktif tetap mengikuti catatan rilis dan `docs/progress-perbaikan-cms.md` (ED-004); jangan klaim production-ready tanpa verifikasi VPS/staging (H1 cron eksternal VPS, H2 job overdue produksi). Bagian ini panduan monitoring untuk operator berwenang.

### 10.1 Job runner bawaan (`autoRun`)

- Konfigurasi lokal berada di `apps/cms/src/payload.config.ts` (`jobs.autoRun`): queue `default`, cron `* * * * *` (tiap menit), limit 20.
- Runner internal ini hanya hidup di dalam proses server long-running (VPS/Docker). Akibatnya, jadwal terbit/turun tidak dieksekusi persis di menit `wait_until`, melainkan pada tick runner berikutnya (delay maksimal sekitar 1 menit sebelum tahap deploy/build ΓÇö lihat SOP editor).
- Status lokal ini belum membuktikan perilaku di VPS/staging; verifikasi H1 di atas tetap wajib.

### 10.2 Query monitoring `payload_jobs` (Fase 0)

Jalankan di database CMS (`kala_cms_db`) dengan kredensial operator. Kolom mengikuti skema `payload_jobs` di repo (`task_slug`, `wait_until`, `queue`, `completed_at`, `processing`, `has_error`, `total_tried`, `input` jsonb).

Query 1 ΓÇö daftar job `schedulePublish` yang belum selesai, urut waktu jadwal terdekat:

```sql
SELECT
  id,
  task_slug,
  queue,
  processing,
  completed_at,
  has_error,
  total_tried,
  wait_until,
  input -> 'doc' ->> 'relationTo' AS collection,
  input -> 'doc' ->> 'value'      AS doc_id,
  input ->> 'type'                AS type,
  created_at,
  updated_at
FROM payload_jobs
WHERE task_slug = 'schedulePublish'
  AND completed_at IS NULL
ORDER BY wait_until ASC;
```

Query 2 ΓÇö hitung overdue vs upcoming (pending = `completed_at IS NULL`):

```sql
SELECT
  count(*) FILTER (WHERE wait_until <= now() AND completed_at IS NULL) AS overdue_pending,
  count(*) FILTER (WHERE wait_until >  now() AND completed_at IS NULL) AS upcoming_pending,
  count(*) FILTER (WHERE completed_at IS NOT NULL)                      AS completed,
  count(*) FILTER (WHERE has_error)                                     AS has_error
FROM payload_jobs
WHERE task_slug = 'schedulePublish';
```

Catatan: `now()` adalah waktu server database; tafsirkan overdue relatif terhadap `wait_until` tersebut dan catat zona waktu server saat membaca hasil.

### 10.3 Fallback cron eksternal bila `autoRun` terbukti tidak jalan di staging

Fallback ini **hanya** dipasang bila staging membuktikan tick `autoRun` tidak mengeksekusi job `schedulePublish`. Jangan pasang keduanya secara membabi-buta tanpa verifikasi staging.

- Panggil endpoint runner Payload `GET /api/payload-jobs/run` dari cron eksternal VPS/server-side (bukan browser publik), misalnya tiap menit. Endpoint Payload ini memang `GET` (bukan `POST`; mis. `curl -H "Authorization: users API-Key <CMS_BOT_API_KEY>" https://<cms-host>/api/payload-jobs/run` tanpa `-X POST`).
- Gunakan header API key bot yang sudah dipakai bot untuk CMS (pola di ┬º5.3): `Authorization: users API-Key <CMS_BOT_API_KEY>`. Jangan menulis kunci asli di repo/dokumen ini; verifikasi format header di staging sebelum dijadwalkan.
- Setelah fallback aktif, ulangi Query 1ΓÇô2 untuk memastikan job overdue tidak menumpuk dan job upcoming benar-benar berkurang setelah `wait_until` lewat.

### 10.4 Keputusan nasib job overdue ΓÇö WAJIB sebelum deploy pertama

> **Tegaskan:** keputusan nasib job overdue harus diambil dan dicatat **SEBELUM deploy pertama** yang mengaktifkan runner terjadwal. Jangan deploy dulu lalu meneliti belakangan.

Urutan minimum:

1. Jalankan Query 1ΓÇô2 di lingkungan target (staging, lalu produksi oleh operator berwenang) dan simpan hasilnya sebagai bukti Fase 0 (H2).
2. Untuk setiap job overdue, putuskan secara eksplisit: batalkan/hapus, jadwalkan ulang, atau biarkan dieksekusi ΓÇö beserta alasan dan siapa yang menyetujui. Tanpa keputusan ini, job overdue berisiko langsung dieksekusi saat runner pertama kali aktif.
3. Catat keputusan dan hasil query di catatan rilis sebelum deploy; verifikasi H1 (cron eksternal VPS) pada saat yang sama.
4. Deploy hanya setelah langkah 1ΓÇô3 selesai. Pemantauan rutin setelah deploy cukup mengulang Query 2 secara berkala dan menindaklanjuti `overdue_pending > 0` atau `has_error > 0` yang baru.

#### Catatan keputusan deploy scheduled post ΓÇö 2026-12-18 (pilihan B)

- Tanggal keputusan: 2026-12-18.
- SHA fitur scheduled post: `d9c64d5` (`d9c64d55de626a262053b0de63af66357634905c`).
- Approver: pemilik proyek via chat. Pemilik proyek memilih pilihan **B** dari opsi A (biarkan semua) / B (batalkan job 1 saja, job 2ΓÇô6 biarkan) / C (batalkan semua, jadwalkan ulang), kemudian ΓÇö setelah diberitahu fakta material bahwa artikel 15 sudah published manual ΓÇö pemilik proyek secara eksplisit mengonfirmasi ulang: ΓÇ£ya b tetap jalanΓÇ¥.
- Status H1: tidak ada cron eksternal `payload-jobs/run` di VPS (crontab pengguna/root dan `/etc/cron*` diperiksa; tidak ditemukan panggilan endpoint tersebut). Runner yang akan aktif adalah `autoRun` internal Payload di dalam proses CMS.
- Fakta material: artikel 15 sudah `published` secara manual pada `2026-12-18T01:15:51Z` (jalur manual CMS, bukan oleh deploy/runner scheduled post; job 1 saat itu masih `total_tried=0`). Karena artikel 15 sudah terbit manual, job 1 dibatalkan untuk mencegah publish ganda; konfirmasi B diberikan setelah fakta tersebut diketahui. Artikel 16ΓÇô20 tetap `draft`.
- Snapshot database pra-deploy dibuat di server sebelum pembatalan job 1 dan sebelum deploy (file backup bertimestamp di `backups/` pada server, mengikuti pola ┬º2.3 dan `apps/cms/scripts/backup-postgres.sh`).

| ID job (`payload_jobs`) | Artikel | `wait_until` (WIB) | Disposisi |
| --- | --- | --- | --- |
| 1 | articles/15 | 2026-12-18 08:00 WIB (`2026-12-18T01:00:00Z`) | **DIBATALKAN** ΓÇö dihapus di produksi sebelum deploy (rujuk `d9c64d5` + ┬º10.4; verifikasi sesi deploy 18 Des 2026, HEAD server `a8dfda7`, container Up/HTTP 200) agar tidak publish ganda; artikel 15 sudah published manual |
| 2 | articles/16 | 2026-12-19 08:00 WIB (`2026-12-19T01:00:00Z`) | Dibiarkan sesuai jadwal |
| 3 | articles/19 | 2026-12-20 08:00 WIB (`2026-12-20T01:00:00Z`) | Dibiarkan sesuai jadwal |
| 4 | articles/20 | 2026-12-21 08:00 WIB (`2026-12-21T01:00:00Z`) | Dibiarkan sesuai jadwal |
| 5 | articles/18 | 2026-12-22 08:00 WIB (`2026-12-22T01:00:00Z`) | Dibiarkan sesuai jadwal |
| 6 | articles/17 | 2026-12-23 08:00 WIB (`2026-12-23T01:00:00Z`) | Dibiarkan sesuai jadwal |

---

## 11. Undangan Digital Kala (Fase 1-5)

Fitur undangan digital Kala terintegrasi di CMS (`apps/cms`) dan situs (`apps/web-kala`),
mengikuti `docs/plans/PRD_UNDANGAN_DIGITAL_KALA_2026-12-27.md` & rencana implementasi.
Runbook operasional lengkap ada di **`docs/runbook-undangan.md`** (arsitektur, env,
systemd purge, backup media `cms_media`, rotasi secret/pepper, troubleshooting, checklist rilis).

Ringkasan operasional:

- **Data**: koleksi `invitations`, `invitation-rsvps`, `invitation-tombstones`,
  `invitation-audit-logs` (migrasi `apps/cms/src/migrations/20261227_120000_add_invitations.ts`).
- **Media**: foto di disk VPS (`apps/cms/public/media` = volume Docker `cms_media`;
  override `INVITATION_MEDIA_DIR` mis. `/app/public/media`); hapus foto menghapus original +
  `thumbnail` + `hero` + cache CDN, termasuk media pustaka yang ditautkan admin lewat
  `invitation.photos` (kepemilikan `media.invitation` diambil saat attach; purge menghapus
  gabungan `photos` + query `media.invitation`, diduplikasi). Health internal melaporkan
  `mediaStorage: 'local' | 'r2'` (harus `local` di produksi; bila `r2`, objek R2 dihapus
  best-effort oleh helper dan operator memverifikasi). R2 global situs lama tidak diubah.
- **Purge otomatis**: systemd timer VPS 02:00 WIB memanggil endpoint internal
  `POST /api/invitations/internal/purge` (Bearer `INVITATION_CRON_SECRET`) ΓÇö draft 30 hari,
  published `purge_at` (event_date + 60 hari WIB), orphan media, audit >90 hari; tombstone
  untuk undangan yang pernah publish; slug terkunci & URL publik 410.
- **Backup**: Postgres (`backup-postgres.sh`) dan media (`backup-media.sh`, volume Docker
  `cms_media`) retensi Γëñ30 hari; restore hanya disaster recovery lalu jalankan purge ulang.
  Access log/Caddy/Docker dirotasi Γëñ30 hari (langkah operasional di runbook undangan).
- **Counter/analytics**: counter batch same-origin (view + klik footer via `/undangan/klik/<slug>`),
  flush berkala ke `POST /api/invitations/public/counter`, tanpa tracker pihak ketiga, tanpa
  IP/cookie, dan tanpa `UPDATE` DB per view. Counter terhapus bersama undangan saat purge.
- **Cache & purge**: URL tamu `/undangan/<slug>/<tamu>` `Cache-Control: no-store`; halaman
  dasar `/undangan/<slug>` cache publik pendek + purge URL. Endpoint purge mengembalikan HTTP
  500 bila `failures > 0` (dry-run tetap 200) sehingga systemd/alert menandai job gagal.
- **Aturan pelanggan**: tanggal acara lampau ditolak untuk pelanggan termasuk saat draft
  (draft tetap boleh tanpa tanggal); admin tetap bebas mengedit. Ucapan RSVP berisi tautan
  ditolak 400 di server & klien.
- **Pengujian**: `npm run test:invitations:phase1..phase5 --workspace=cms-kala`,
  `npm run test:invitations:web`, `npm run test:role --workspace=cms-kala`,
  `npm run test:htmlblock-layout`, `npm run build --workspace=web-kala`,
  `npx tsc --noEmit -p apps/cms/tsconfig.json`, E2E `tests/e2e/undangan.spec.ts` (opt-in env).
- **Privasi**: halaman undangan/editor tanpa tracker global/`BaseLayout`; draf teks
  kebijakan privasi ada di `docs/undangan-kebijakan-privasi-draft.md` (admin yang publish
  ke halaman CMS `/kebijakan-privasi`).
