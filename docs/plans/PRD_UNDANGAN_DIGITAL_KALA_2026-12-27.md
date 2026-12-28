# PRD & Desain Arsitektur — Undangan Digital Kala

| Item | Nilai |
|---|---|
| Nama fitur | Undangan Digital Kala (modul di dalam KalaWeb) |
| Versi dokumen | 1.1 (revisi pasca-review integrasi KalaWeb; keputusan produk tetap) |
| Tanggal | 2026-12-27 |
| Status | Siap untuk Fase 0/1 di KalaWeb (belum implementasi) |
| Repo asal diskusi | `wa-clinic-bot` (dokumen ini hanya referensi; fitur **tidak** dibuat di repo bot) |
| Pemilik produk | Kala (pemilik bisnis) |
| Target lokasi | KalaWeb: `apps/web-kala` (Astro 5 + Cloudflare) dan `apps/cms` (Payload 3.91 + Next 15 + Postgres di VPS) |
| Dokumen terkait | `docs/audits/AUDIT_WEDDINGPRESS_V3.0.10_2026-12-27.md` (audit plugin pembanding; tidak disalin) |

> **Perubahan v1.2 (2026-12-28, keputusan pemilik produk):** keputusan #6 diubah — tersedia **8 template orisinal Kala** (`kala-01` Kala Lembut, `kala-02` Kala Malam, `kala-03` Kala Klasik, `kala-04` Kala Editorial, `kala-05` Kala Botanikal, `kala-06` Kala Atelier, `kala-07` Kala Romantis, `kala-08` Kala Sinematik) yang bisa dipilih & diganti sendiri pelanggan lewat editor; ditambahkan field opsional `tagline` (100), `quote_text` (300), `quote_source` (80), `dress_code` (120); batas foto naik dari 3 menjadi **6**; non-goal "banyak template / pemilih template" dicabut. Tetap tanpa audio/video/gift/live streaming/WhatsApp Blast/Lock Invitation; template terinspirasi pola UX umum, **bukan salinan aset/kode/desain/nama/font komersial pihak lain**.
>
> **Perubahan v1.1 (hasil review integrasi KalaWeb):** topologi aktual KalaWeb (bukan lagi dua kemungkinan); halaman `/undangan/*` wajib SSR on-demand; prefix URL `/undangan/<slug>/<nama-tamu>`; layout undangan/editor terpisah dan bebas tracker; tombstone minimal untuk 410 + kunci slug; siklus draft otomatis + validasi & perubahan tanggal acara; token edit di fragmen URL; RSVP hard delete + persetujuan privasi; upload media ber-token lewat `overrideAccess` + verifikasi `sharp`; cron VPS/systemd + counter agregat (bukan tulis DB per view); role admin `superadmin`/`operator`; dependensi Fase 3→4 dirapikan.

> **Cara memakai dokumen ini:** bawa file/isi dokumen ini ke sesi KalaWeb. Bagian 11 berisi hasil verifikasi read-only KalaWeb beserta sisa checklist yang harus dicek pada Fase 0, dan Bagian 17 berisi prompt siap tempel untuk sesi tersebut. Fitur belum boleh dikoding sebelum hasil analisa lanjutan KalaWeb dan rencana bertahap disetujui manusia.

---

## 1. Latar belakang

Kala ingin membantu pelanggan (pasien Kala) yang mengadakan perayaan — ulang tahun anak atau perayaan lain — dengan menyediakan **undangan digital berbentuk landing page HTML**. Selain membantu pelanggan, setiap undangan yang dibagikan ke tamu membawa branding Kala di footer sehingga menjadi kanal sebaran branding dan marketing.

Pembeda dari Canva: undangan di sini adalah halaman HTML interaktif, bukan gambar. Halaman bisa:
- menampilkan nama tamu secara dinamis dari URL ("Kepada Yth. …") tanpa membuat desain per tamu;
- menampilkan detail acara dan tombol buka lokasi (Google Maps);
- menerima RSVP sederhana langsung di halaman;
- tampil ringan di browser HP/WhatsApp.

Kala berperan sebagai **penyedia template dan hosting**. Pelanggan mengoperasikan undangannya sendiri. Admin Kala hanya membuka akses untuk pelanggan yang meminta support, lalu pelanggan mengedit dan membagikan link sendiri.

Diskusi awal sempat mempertimbangkan dua lokasi: `wa-clinic-bot` atau KalaWeb CMS. Keputusan akhir: **semua masuk satu ekosistem KalaWeb**, bukan di `wa-clinic-bot`.

---

## 2. Tujuan dan metrik keberhasilan

### Tujuan
1. Memberi layanan tambahan gratis bagi pasien Kala dengan usaha operasional minimal.
2. Menyebarkan branding Kala lewat halaman undangan yang dibagikan tamu.
3. Menyediakan undangan yang lebih fungsional daripada gambar statis (personal nama tamu, lokasi, RSVP).

### Metrik keberhasilan (dievaluasi setelah 2–3 bulan)
- Jumlah undangan yang dibuat/dipublikasikan (target awal: hingga 100 undangan, tidak harus tercapai cepat).
- Jumlah RSVP yang masuk per undangan.
- Jumlah klik link footer/CTA Kala (agregat).
- Jumlah buka halaman undangan (agregat).
- Kualitas umpan balik pelanggan (tidak ada angka pasti; catat keluhan/masukan).

### Prinsip operasional
- **Gratis** untuk pelanggan → Kala menanggung biaya. Karena itu volume dibatasi wajar dan tidak ada pendaftaran terbuka.
- **Tanpa koneksi ke WAHA/bot** — tidak ada blast WhatsApp dari sistem, tidak ada OTP WA. Pembagian link dilakukan pelanggan dari WhatsApp-nya sendiri.
- **8 template orisinal Kala** (pilihan pelanggan lewat editor; default `kala-01` Kala Lembut) — keputusan v1.2.
- **Satu ekosistem**: data, admin, media, dan halaman menyatu di KalaWeb; tidak ada layanan terpisah baru.

---

## 3. Di luar cakupan (Non-Goals)

- Integrasi `wa-clinic-bot`, WAHA, atau pengiriman pesan WhatsApp otomatis.
- Pendaftaran mandiri terbuka untuk umum / akun customer dengan password.
- Pembayaran, harga, invoice, atau langganan.
- Editor bebas: mengubah layout, warna, font, HTML, atau CSS template (pelanggan hanya memilih salah satu dari 8 template Kala yang tersedia).
- Audio, video, gift/amplop digital, live streaming, WhatsApp Blast, Lock Invitation, atau menyalin aset/kode/desain/nama/font komersial pihak lain.
- Daftar tamu tersimpan, generator link massal, atau pelacakan per tamu.
- RSVP dengan notifikasi otomatis ke pelanggan (pelanggan melihat rekap di halaman edit).
- Video, musik, atau file selain gambar.
- Peta Google tertanam (embed) dengan API key — cukup tombol "Buka Lokasi".
- Domain kustom per pelanggan, multi-tenant untuk klinik lain, atau white-label.
- Halaman undangan permanen/abadi — semua data dihapus setelah masa aktif berakhir.

---

## 4. Keputusan yang sudah dikunci

| # | Topik | Keputusan |
|---|---|---|
| 1 | Pemilik fitur | Kala (bukan produk untuk dijual ke klinik lain) |
| 2 | Sasaran pengguna | Pasien Kala; akses diberikan admin hanya kepada yang meminta support |
| 3 | Biaya | Gratis untuk pelanggan |
| 4 | Lokasi teknis | Modul di dalam KalaWeb (satu ekosistem, memanfaatkan admin, DB, media, hosting yang ada). **Bukan** di `wa-clinic-bot`, bukan layanan baru terpisah |
| 5 | Koneksi bot/WAHA | Tidak ada sama sekali |
| 6 | Template | **8 template orisinal Kala** (Kala Lembut, Kala Malam, Kala Klasik, Kala Editorial, Kala Botanikal, Kala Atelier, Kala Romantis, Kala Sinematik; ID `kala-01`..`kala-08`, default `kala-01`). Pelanggan memilih/mengganti template sendiri lewat editor; tidak dapat mengubah layout/warna/font/CSS bebas. Semua template memakai DTO yang sama + field opsional `tagline`, `quote_text`, `quote_source`, `dress_code`. (Revisi v1.2 dari keputusan awal 1 template.) |
| 7 | URL publik | Berpola **prefix `/undangan/...`**: `https://<domain>/undangan/<slug-customer>` dan `https://<domain>/undangan/<slug-customer>/<nama-tamu>` pada domain KalaWeb (menghindari bentrok dengan `[slug].astro` dan route KalaWeb lain; subdomain khusus hanya alternatif bila diperlukan) |
| 8 | Nama tamu di URL | **Opsi B**: segmen setelah slug pelanggan adalah nama tamu, **tidak disimpan** di database; halaman menampilkan "Kepada Yth. …" dari URL |
| 9 | Privasi halaman | Siapa pun yang tahu URL boleh melihat; tidak ada password/PIN. Semua URL `noindex` |
| 10 | RSVP | Publik: nama, hadir/tidak, ucapan, dengan persetujuan privasi singkat. Ucapan & daftar hadir tampil di halaman; pelanggan bisa menghapus **entri RSVP secara penuh** (hard delete) lewat link edit; ada rekap di halaman edit; ada batas panjang + rate limit/anti-bot |
| 11 | Masa aktif | Sampai tanggal acara + 60 hari |
| 12 | Pembersihan | Setelah masa aktif: undangan, foto (semua varian), RSVP, counter, dan data terkait dihapus permanen; URL publik mengembalikan 410 "Undangan sudah berakhir". Disimpan hanya **tombstone** minimal (`customer_slug`, `purged_at`) tanpa data pribadi, untuk 410 + mengunci slug agar tidak dipakai pelanggan baru |
| 13 | Akses edit | Link rahasia `https://<domain>/undangan/edit#<token-acak>`; token di **fragmen URL** (tidak pernah dikirim di path/query ke server, jadi tidak bocor ke access log), lalu dikirim klien lewat header/body API. Tanpa login. Token disimpan sebagai hash. Admin membuat ulang token bila hilang; link hanya ditampilkan **sekali** saat dibuat/di-regenerate. Jika hilang, admin membuatkan link baru |
| 14 | Branding | Footer "Undangan digital oleh Kala" dengan link yang bisa diukur kliknya |
| 15 | Statistik | Agregat saja (jumlah buka halaman, klik footer) tanpa menyimpan identitas tamu; **tidak ada `UPDATE` DB per view** — pakai agregasi Cloudflare (Web Analytics/Logpush/Analytics Engine) atau buffer batch di Worker |
| 16 | Foto | Maksimal **6** foto (revisi v1.2 dari 3); gambar raster saja; diunggah lewat endpoint ber-token → Payload `overrideAccess` setelah otorisasi token; dikompres, di-re-encode, metadata EXIF/GPS dihapus dan diverifikasi (`sharp`); semua varian + cache CDN dihapus saat foto diganti atau di-purge |
| 17 | Tanggal acara | Wajib diisi; dasar perhitungan masa aktif 60 hari; saat publish harus ≥ hari ini (WIB); perubahan tanggal setelah publish menghitung ulang `purge_at` |
| 18 | Skala | Maksimal total ±100 undangan, tidak setiap hari; beban sangat kecil |
| 19 | Topologi | **Aktual KalaWeb**: `apps/web-kala` Astro 5 `output: 'static'` + adapter Cloudflare/Worker (`wrangler.jsonc`); CMS Payload 3.91 + Next 15 + Postgres di VPS (`admin.kalababyspa.com`); adapter R2 (`@payloadcms/storage-s3`) aktif hanya bila env R2 lengkap. Route undangan/editor memakai **SSR on-demand** (`export const prerender = false`), bukan prerender statis |
| 20 | Layout & pelacakan | Halaman undangan/editor memakai `InvitationLayout`/`EditorLayout` terpisah (bukan `BaseLayout`): tanpa GTM/GA/Meta/TikTok/Clarity, `tracker.js`, Navbar/Footer situs, maupun tombol WA floating/sticky |
| 21 | Scheduler | Belum ada scheduler pembersihan di KalaWeb (hanya GitHub Actions rebuild harian). Ditambahkan **cron VPS/systemd timer harian** yang memanggil rutin purge di CMS (idempoten, ber-lock, berlog) |
| 22 | Siklus draft | Draft yang tidak dipublish dan tidak diubah selama 30 hari dihapus otomatis (foto ikut). Tanggal acara wajib ≥ hari ini (WIB) saat publish; perubahan tanggal setelah publish menghitung ulang `purge_at = tanggal_acara + 60 hari` |
| 23 | Peran admin | Menu & API admin Undangan hanya untuk role `superadmin` dan `operator` (helper `getUserRole` KalaWeb). Role lain tidak diberi akses |
| 24 | Relasi slug | Satu `customer_slug` = satu undangan (unik, termasuk terhadap tombstone); setelah purge, slug terkunci oleh tombstone dan tidak boleh dipakai undangan baru |

---

## 5. Peran dan pengguna

| Peran | Siapa | Kebutuhan |
|---|---|---|
| **Admin Kala** | Staf KalaWeb CMS dengan role `superadmin` atau `operator` | Membuat data undangan pelanggan, menyalin link edit (sekali tampil), membuat ulang link edit bila hilang, membantu jika pelanggan kesulitan, menindaklanjuti laporan konten |
| **Pelanggan (host)** | Pasien Kala yang mendapat link edit (misal "Bunda Ani") | Memilih template (hanya 1), mengubah teks, foto, link Maps, melihat pratinjau, publish, membuat link per tamu, melihat rekap RSVP, menghapus entri RSVP secara penuh |
| **Tamu** | Siapa pun yang menerima link undangan | Melihat undangan dengan namanya, membuka lokasi, mengisi RSVP, melihat ucapan tamu lain |

---

## 6. Alur pengguna end-to-end

### 6.1 Sisi admin
1. Pelanggan meminta support undangan (via jalur komunikasi apa pun di luar sistem).
2. Admin dengan role `superadmin`/`operator` membuka menu **Undangan** di admin KalaWeb (Payload admin).
3. Admin membuat entri baru: nama pelanggan + slug pelanggan (misal `bunda-ani`). Slug unik terhadap undangan aktif **dan** tombstone, serta tidak boleh memakai kata terlarang (lihat §8.2). Satu slug = satu undangan.
4. Sistem membuat **link edit rahasia** `https://<domain>/undangan/edit#<token-acak>`. Token asli hanya ditampilkan **sekali** di layar admin (modal + tombol salin); DB hanya menyimpan hash-nya. Setelah admin menutup layar itu, token tidak bisa dilihat lagi; admin hanya bisa regenerate.
5. Jika pelanggan kehilangan link edit, admin menekan "Buat ulang link edit" → token lama tidak berlaku, token baru tampil sekali.
6. Admin dapat melihat daftar undangan (status draft/published, tanggal acara, tanggal kedaluwarsa/draft, jumlah RSVP) dan dapat menghapus undangan lebih awal bila diminta. Hapus awal menghapus seluruh data + foto; untuk undangan yang pernah publish, tombstone slug disimpan agar URL lama tetap 410 dan slug tidak dipakai ulang.

### 6.2 Sisi pelanggan (editor)
1. Pelanggan membuka link edit `https://<domain>/undangan/edit#<token>` di HP atau desktop. Browser membaca token dari fragmen URL dan mengirimkannya lewat header/body ke API same-origin; token tidak pernah menjadi bagian URL yang dikirim ke server.
2. Mengisi/mengubah: judul acara, nama yang dirayakan, tanggal & jam acara, nama lokasi, link Google Maps, teks pembuka, ucapan, teks penutup.
3. Memilih template (pada rilis pertama hanya ada 1 pilihan, tetap ditampilkan sebagai pilihan).
4. Mengunggah maksimal 6 foto; bisa mengganti/menghapus foto (foto yang diganti/dihapus langsung dihapus beserta seluruh variannya).
5. Melihat pratinjau.
6. Menekan **Simpan draft** atau **Publish/Simpan**. Publish mensyaratkan tanggal acara ≥ hari ini (WIB). Setelah publish, perubahan berikutnya langsung berlaku di halaman publik (dengan invalidasi cache).
7. Di editor tersedia bagian **"Link untuk tamu"**: pelanggan mengetik nama tamu (misal "Budi Santoso") → muncul link `https://<domain>/undangan/<slug-customer>/budi-santoso` + tombol salin. Nama tamu tidak disimpan.
8. Pelanggan mengirim link-link itu sendiri via WhatsApp pribadinya.
9. Setelah ada RSVP, pelanggan membuka lagi link edit untuk melihat rekap kehadiran + ucapan, dan bisa menghapus entri RSVP secara penuh (tersedia setelah Fase 4).
10. Editor menampilkan tanggal berakhir undangan (`purge_at`) dan, untuk draft, tanggal auto-hapus draft (30 hari sejak terakhir diubah).
11. Mengubah tanggal acara setelah publish akan menghitung ulang `purge_at = tanggal_acara + 60 hari`; tanggal baru tidak boleh < hari ini. Perubahan tanggal dicatat di log audit sederhana (tanpa PII tamu).

### 6.3 Sisi tamu
1. Tamu membuka link dari WhatsApp: `https://<domain>/undangan/<slug-customer>/<nama-tamu>`. Halaman dirender SSR (lihat §10.3) sehingga kartu preview WhatsApp (judul, deskripsi, gambar OG) tampil menarik.
2. Halaman menampilkan "Kepada Yth. <Nama Tamu>" sesuai segmen URL; bila URL tanpa nama tamu (`/undangan/<slug-customer>`), tampil sapaan umum "Kepada Yth. Bapak/Ibu/Saudara".
3. Tamu melihat detail acara, foto, teks, dan tombol **Buka Lokasi** (membuka Google Maps di tab baru).
4. Tamu mengisi form RSVP: nama, hadir/tidak hadir, ucapan, dan mencentang persetujuan privasi singkat → kirim.
5. Setelah kirim, RSVP muncul di daftar publik di halaman (nama, status kehadiran, ucapan) — langsung tampil setelah validasi dan rate limit, tanpa perlu approval manual.
6. Tamu lain yang tahu URL dapat melihat daftar yang sama.
7. Setelah tanggal acara + 60 hari, link menampilkan halaman "Undangan sudah berakhir" (410).

### 6.4 Siklus kedaluwarsa & draft
- Cron harian (VPS systemd timer) memeriksa undangan:
  - **Draft**: `updated_at + 30 hari < sekarang` → hard delete undangan + foto; tidak ada tombstone (slug belum pernah publik dan boleh dipakai lagi). Draft yang diubah pelanggan menggeser `updated_at` dan `draft_expires_at`.
  - **Published**: `purge_at < sekarang` → hapus permanen undangan, semua foto (original + `thumbnail` + `hero`, storage + cache CDN), RSVP, dan counter; tulis tombstone `{customer_slug, purged_at}`; idempoten.
- Link publik undangan yang di-purge mengembalikan halaman "Undangan sudah berakhir" (410) berdasarkan tombstone; link edit mengembalikan "Link edit tidak berlaku". Tidak ada data pribadi yang ditampilkan.
- Admin masih bisa melihat log agregat minimal? **Tidak ada arsip konten.** Jika perlu audit operasional, catat jumlah agregat (tanpa PII) di log job.
- Backup Postgres/media mengikuti kebijakan retensi ≤30 hari; restore hanya untuk disaster recovery dan data yang sudah di-purge wajib di-purge ulang. Detail di §10.4.
- Foto yang diganti/dihapus pelanggan sebelum masa aktif langsung dihapus (semua varian + cache), tidak menunggu purge.

---

## 7. Kebutuhan fungsional

### 7.1 Admin (di KalaWeb)
- **FR-A1** Menu "Undangan" di panel admin KalaWeb (Payload admin), hanya untuk role `superadmin` dan `operator` (cek `getUserRole` di sisi UI dan API), memakai autentikasi/otorisasi KalaWeb yang sudah ada.
- **FR-A2** Daftar undangan: slug pelanggan, nama pelanggan, judul acara, status (draft/published), tanggal acara, tanggal kedaluwarsa (`purge_at`), tanggal auto-hapus draft, jumlah RSVP.
- **FR-A3** Buat undangan: minimal nama pelanggan + slug; generate link edit otomatis; token asli ditampilkan **sekali** di modal dengan tombol salin.
- **FR-A4** Salin link edit (hanya selama layar pembuatan/regenerate terbuka); tombol regenerate link edit (token lama invalid, token baru tampil sekali). Setelah layar ditutup, admin tidak bisa melihat token lama.
- **FR-A5** Hapus undangan lebih awal (hard delete data + semua varian foto + RSVP + counter; invalidasi cache). Untuk undangan yang pernah publish, tulis tombstone slug; draft tidak perlu tombstone.
- **FR-A6** Validasi slug: unik terhadap undangan aktif **dan** tombstone, huruf kecil/angka/tanda hubung, panjang 3–40, tidak boleh kata terlarang (lihat §8.2). Satu slug = satu undangan; slug tidak dapat diubah setelah publish.
- **FR-A7** Admin tidak dapat melihat atau memulihkan token asli; hanya regenerate. Perubahan tanggal acara setelah publish dicatat (tanggal lama, tanggal baru, waktu, admin/pelanggan).

### 7.2 Editor pelanggan (`/undangan/edit#<token>`)
- **FR-E1** Akses hanya dengan token valid yang dibaca klien dari fragmen URL dan dikirim lewat header/body API; token tidak pernah ada di path/query request ke server. Token tidak valid/kedaluwarsa/diganti → halaman "Link edit tidak berlaku". Respons editor `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`.
- **FR-E2** Form edit field: judul acara, nama yang dirayakan, tanggal acara (wajib), jam acara, nama lokasi, link Google Maps, teks pembuka, ucapan, teks penutup. Semua dengan batas panjang. Tanggal acara wajib ≥ hari ini (WIB) saat publish; draft boleh disimpan dengan tanggal kosong.
- **FR-E3** Pilih/ganti template dari 8 template Kala (kartu pilihan; PATCH `template_id`; perubahan langsung berlaku tanpa menghapus data form). Field opsional `tagline`, `quote_text`, `quote_source`, `dress_code`.
- **FR-E4** Upload/ganti/hapus maksimal 6 foto; format gambar raster (JPEG/PNG/WebP); batas ukuran; kompresi di browser; server memvalidasi dan memproses ulang (`sharp`), menghapus EXIF/GPS, menyimpan semua varian; foto yang diganti/dihapus langsung dihapus beserta variannya.
- **FR-E5** Pratinjau sebelum/sesudah simpan.
- **FR-E6** Simpan draft dan Publish. Perubahan setelah publish langsung berlaku (invalidasi cache).
- **FR-E7** Bagian "Link untuk tamu": input nama tamu → tampilkan & salin URL personal `/undangan/<slug-customer>/<tamu-slug>`; tidak disimpan.
- **FR-E8** Rekap RSVP: daftar nama, status hadir/tidak, ucapan, waktu; tombol **Hapus entri RSVP** (hard delete penuh: nama, status, ucapan) dan/atau hapus per entri. **Bergantung pada Fase 4** (RSVP publik); tidak dikerjakan di Fase 3 kecuali Fase 4 sudah ada. Lihat §12.
- **FR-E9** Tampilkan link publik yang bisa disalin.
- **FR-E10** Tampilan mobile-first (`EditorLayout` terpisah, tanpa analytics/tracker/Navbar/Footer situs).
- **FR-E11** Editor menampilkan `purge_at` dan `draft_expires_at` (draft yang tidak diubah 30 hari dihapus otomatis beserta fotonya).
- **FR-E12** Mengubah tanggal acara setelah publish menghitung ulang `purge_at = tanggal_baru + 60 hari`; tanggal baru harus ≥ hari ini. Jika tanggal acara sudah lewat, perubahan tanggal oleh pelanggan ditolak (hubungi admin); admin dapat mengubah/menghapus dengan peringatan.

### 7.3 Halaman publik (`/undangan/<slug-customer>` dan `/undangan/<slug-customer>/<nama-tamu>`)
- **FR-P1** Render template undangan dari data published secara **SSR on-demand** (`export const prerender = false` di Astro, berjalan di Cloudflare Worker; lihat §10.3). Draft, slug tidak dikenal, dan slug yang belum publish → 404. Undangan yang sudah di-purge (ada di tombstone) → 410 halaman "Undangan sudah berakhir".
- **FR-P2** Sapaan "Kepada Yth. <nama tamu>" diambil dari segmen URL kedua (di-slugify: huruf kecil, tanda hubung; saat ditampilkan diubah menjadi Title Case dan di-escape). Tanpa segmen kedua → sapaan umum.
- **FR-P3** Nama tamu di URL tidak disimpan ke database dan tidak memengaruhi data undangan lain.
- **FR-P4** Menampilkan detail acara, foto (maks 6; cover foto pertama + galeri sisa ≤5), teks, tombol "Buka Lokasi" (link Maps, tab baru, `rel="noopener noreferrer"`).
- **FR-P5** Meta tag dirender di HTML SSR: title, description, Open Graph (og:title, og:description, og:image absolut, og:url, og:type) untuk preview WhatsApp; canonical URL; `noindex` (meta robots + header `X-Robots-Tag: noindex, nofollow`); header `Referrer-Policy: no-referrer`.
- **FR-P6** Footer "Undangan digital oleh Kala" dengan link CTA; klik dihitung agregat (tanpa identitas tamu, tanpa tracker pihak ketiga).
- **FR-P7** Undangan kedaluwarsa/tidak ada → halaman 410 "Undangan sudah berakhir" (tombstone) atau 404 untuk yang tidak pernah ada/draft; tidak menampilkan data pribadi apa pun.
- **FR-P8** Ringan untuk HP: SSR HTML + CSS minimal, tanpa library berat, tanpa video/musik, tanpa script analytics/pixel global; berfungsi di in-app browser WhatsApp.
- **FR-P9** Aman: semua teks dari pelanggan/tamu di-escape; tidak ada eksekusi HTML/JS dari input (jangan pakai `set:html` untuk field pelanggan/tamu).
- **FR-P10** Memakai `InvitationLayout` terpisah (bukan `BaseLayout`) dan header keamanan per-response dari Worker/middleware (CSP ketat, tanpa domain tracker); `public/_headers` global tidak diandalkan untuk route SSR.
- **FR-P11** Cache halaman/API CMS memakai mekanisme Cloudflare yang diinvalidasi saat publish/edit/hapus; perubahan pelanggan langsung berlaku setelah invalidasi (target < 1 menit; jangan menunggu build statis).

### 7.4 RSVP & buku tamu publik
- **FR-R1** Form RSVP: nama (wajib), status hadir (Hadir / Tidak Hadir, wajib), ucapan (opsional, default rilis pertama), dan **persetujuan privasi** (checkbox wajib dengan kalimat singkat: data nama, kehadiran, dan ucapan akan tampil publik di halaman ini dan dihapus otomatis paling lambat `purge_at`; jangan masukkan data sensitif). Server menolak kiriman tanpa persetujuan dan menyimpan `consent_at`.
- **FR-R2** Batas panjang nama & ucapan; ucapan tidak boleh berisi link/HTML; escape output; tautan di ucapan tidak dijadikan anchor.
- **FR-R3** Ucapan & daftar hadir tampil publik di halaman undangan, hanya untuk undangan yang published dan belum kedaluwarsa.
- **FR-R4** Pelanggan bisa menghapus **entri RSVP secara penuh** (nama, status, ucapan) melalui editor (link edit) → **hard delete** dari DB, daftar publik & cache ikut diperbarui. Tidak ada soft delete/`deleted_at`.
- **FR-R5** Rate limit per IP + anti-bot ringan (Turnstile/honeypot) untuk mencegah banjir submit, di edge (Cloudflare) dan/atau endpoint API.
- **FR-R6** RSVP tersimpan hanya sampai masa aktif berakhir, lalu ikut dihapus permanen.
- **FR-R7** Tidak menyimpan IP mentah secara permanen; tidak butuh email/telepon tamu. Untuk rate limit, IP boleh diproses sementara (hash + garam, TTL ≤24 jam) atau ditangani edge; tidak masuk tabel RSVP.
- **FR-R8** Tampilan daftar RSVP di halaman publik: nama, hadir/tidak, ucapan. (Tidak menampilkan data pribadi lain.)
- **FR-R9** Semua output RSVP di-escape; daftar hanya dirender untuk undangan published & belum di-purge; endpoint submit menolak undangan draft/kedaluwarsa/tombstone.

### 7.5 Template & konten
- **FR-T1** 8 template orisinal Kala (revisi v1.2) sesuai desain tim Kala: mobile-first, ringan, bernuansa Kala. **Referensi desain:** design system & aset KalaWeb yang ada — logo Kala, palet, tipografi yang dipakai situs (`apps/web-kala`; `BaseLayout` memakai Fredoka/Nunito) — tetapi font undangan harus **di-self-host** (tidak memuat CDN Google Fonts) agar CSP tetap ketat; finalisasi visual oleh tim desain Kala sebelum Fase 2.
- **FR-T2** Background, font, warna, layout per template tidak dapat diubah pelanggan bebas; pelanggan hanya memilih salah satu dari 8 template.
- **FR-T3** Bagian template minimum: cover gate terkunci sampai tombol Buka Undangan diklik, hero/sampul (foto utama, judul, tagline, sapaan tamu), detail acara (tanggal, jam, lokasi, countdown WIB, tombol Maps), dress code (bila diisi), kutipan (bila diisi), galeri (sisa foto hingga 5; total 6), teks pembuka/ucapan/penutup, form RSVP, daftar RSVP publik, footer Kala.
- **FR-T4** Template harus tetap enak dibaca bila teks kosong/panjang; fallback gambar bila belum ada foto.
- **FR-T5** Template disimpan di kode/aset KalaWeb; metadata field (batas, label) dapat dikonfigurasi tanpa mengubah logika inti.
- **FR-T6** Template memuat CSS/JS milik sendiri saja; tanpa GTM/GA/Meta Pixel/TikTok/Clarity/`tracker.js`/widget pihak ketiga; tidak memuat iframe peta/video.

### 7.6 Foto & media
- **FR-M1** Maksimal 6 foto per undangan; total ukuran wajar (misal ≤5 MB per file sebelum kompresi).
- **FR-M2** Hanya gambar raster (JPEG/PNG/WebP); tolak SVG (risiko XSS), PDF, dan file lain — walau koleksi `Media` CMS saat ini mengizinkan `application/pdf`, endpoint undangan wajib membatasi.
- **FR-M3** Kompres di browser (Canvas → WebP/JPEG, sisi terpanjang ±1600px) sebelum upload; server tetap memvalidasi tipe berdasarkan magic bytes & ukuran, lalu memproses ulang dengan `sharp` (decode, resize, re-encode WebP/JPEG).
- **FR-M4** Metadata EXIF (termasuk GPS) dihapus dan **diverifikasi** setelah pemrosesan (metadata kosong/terbatas; unit test dengan file ber-GPS).
- **FR-M5** Foto disimpan di media storage KalaWeb yang ada: `Media` collection (default `apps/cms/public/media`, atau R2 `@payloadcms/storage-s3` bila env `R2_*` lengkap — lihat §10.3). Penghapusan wajib menghapus original + semua `imageSizes` (`thumbnail`, `hero`) + versi R2 + cache CDN; jika R2 versioning aktif, hapus semua versi.
- **FR-M6** Foto hanya dapat diunggah/diganti/dihapus lewat endpoint editor ber-token. Server mengotorisasi token (hash lookup) dan kepemilikan undangan, lalu memanggil Payload dengan `overrideAccess: true` setelah pengecekan manual; tidak ada upload publik tanpa token; tidak ada kebocoran ability `create` Media untuk user login biasa ke endpoint undangan.
- **FR-M7** Foto yang diganti/dihapus pelanggan langsung dihapus (bukan menunggu purge); jika penyimpanan foto gagal, transaksi dibatalkan dan file orphan dibersihkan oleh job harian.
- **FR-M8** Batas ukuran & jumlah file ditegakkan server (termasuk saat upload paralel); foto milik undangan lain tidak bisa diakses/dihapus dengan token undangan ini.

### 7.7 Kedaluwarsa & pembersihan
- **FR-X1** Tanggal acara wajib; `purge_at = tanggal_acara + 60 hari` (zona waktu WIB). Dihitung ulang saat tanggal acara diubah (FR-E12).
- **FR-X2** Scheduled job harian (VPS systemd timer, lihat §10.2) mencari undangan kedaluwarsa dan draft kedaluwarsa (30 hari tidak diubah); menghapus undangan, foto (semua varian), RSVP, counter; gagal sebagian dicatat, dijadwalkan ulang hari berikutnya, idempoten, ber-lock agar tidak dobel dengan request lain.
- **FR-X3** Setelah dihapus, URL publik menampilkan 410 "Undangan sudah berakhir" (via tombstone) dan link edit tidak menampilkan data apa pun. Draft yang dihapus → URL 404 (tidak pernah publik).
- **FR-X4** Pelanggan diberi tahu di editor bahwa undangan otomatis berakhir pada tanggal tertentu; draft diberi tahu tanggal auto-hapus.
- **FR-X5** Tombstone: `customer_slug` + `purged_at` saja (tanpa nama/isi/foto). Slug terkunci permanen; pembuatan undangan baru dengan slug tombstone ditolak. Tombstone hanya untuk undangan yang pernah publish.
- **FR-X6** Retensi backup & log: backup Postgres/media yang memuat data undangan dirotasi ≤30 hari; setelah purge, backup lama tidak dipakai untuk menghidupkan kembali data publik (restore hanya disaster recovery lalu purge diulang). Access log yang memuat nama tamu di path (Opsi B) dirotasi ≤30 hari dan tidak dipakai untuk analitik; log aplikasi tidak menyimpan token edit atau isi RSVP.

### 7.8 Branding & statistik
- **FR-S1** Footer undangan: "Undangan digital oleh Kala" + link ke kanal Kala (URL final diputuskan saat implementasi, disimpan sebagai konfigurasi).
- **FR-S2** Hitungan agregat: jumlah buka halaman per undangan (tanpa identitas tamu) dan jumlah klik link footer. **Tidak ada `UPDATE` DB per view/klik** — memakai agregasi edge/Cloudflare (Web Analytics/Logpush/Analytics Engine) atau buffer batch (flush berkala, misal per 5–15 menit, atau Durable Object/KV) sebelum menulis agregat ke DB.
- **FR-S3** Boleh memakai analytics KalaWeb/Cloudflare yang sudah ada (cookieless) bila tersedia; **tidak** memasang GTM/GA/Meta/TikTok/Clarity/`tracker.js` atau tracker pihak ketiga lain di halaman undangan/editor.
- **FR-S4** Counter ikut dihapus saat undangan kedaluwarsa/dihapus.
- **FR-S5** Jika analytics Cloudflare tidak tersedia, counter minimal (mis. Counter API/Agregasi) tetap tidak boleh menulis DB per request; alternatif ditinjau Fase 0.

---

## 8. Aturan URL dan routing

### 8.1 Pola URL (prefix `/undangan`)
| Fungsi | Pola | Catatan |
|---|---|---|
| Halaman publik tanpa nama tamu | `https://<domain>/undangan/<slug-customer>` | Sapaan umum; SSR on-demand |
| Halaman publik dengan nama tamu | `https://<domain>/undangan/<slug-customer>/<nama-tamu>` | Nama tamu tidak disimpan; SSR on-demand |
| Editor pelanggan | `https://<domain>/undangan/edit#<token>` | Token di fragmen URL; `noindex`, `no-store` |
| API editor/RSVP | Same-origin `/undangan/api/*` (diteruskan Worker ke CMS) atau endpoint CMS terproteksi | Token lewat header/body; rate limit |
| Admin undangan | Menu di dalam admin KalaWeb (Payload) | Role `superadmin`/`operator` |

Catatan rute & konflik:
- Prefix `/undangan/` adalah **default** karena KalaWeb saat ini punya route top-level yang bisa bentrok: `[slug].astro` (catch-all halaman CMS termasuk `syarat-ketentuan`, `kebijakan-privasi`, `tentang-kami`), `/area`, `/bidan`, `/blog`, `/layanan`, `/preview`, `/editor-view`, `/sales`, `/lp`, `/_blocks`, `/robots.txt`, `/rss.xml`, `/segera-hadir`, `/tim-bidan`, `/api`, `/404`. Jangan memakai `/<slug-customer>` di root.
- `/undangan/edit` harus menang atas route dinamis `/undangan/<slug>`: buat route statis `src/pages/undangan/edit.astro` (shell klien; boleh statis) dan route SSR `src/pages/undangan/[...slug].astro` dengan `export const prerender = false`. `edit` masuk daftar slug terlarang.
- Alternatif bila prefix tidak diinginkan: subdomain khusus (mis. `undangan.kalababyspa.com`), tetapi tetap harus SSR, layout terpisah, dan header sendiri; jangan memakainya tanpa keputusan terpisah.
- Multi-site: modul undangan hanya untuk site utama (`SITE_SLUG=main`); route `/undangan/*` tidak boleh muncul di site iklan. Integrasi `pruneNonMainRoutesIntegration` di `astro.config.mjs` harus memangkas `undangan` untuk site non-main bila perlu.
- Route SSR **tidak** mendapat header dari `public/_headers` (hanya untuk aset statis); header keamanan diatur di middleware/response Worker (lihat §10.4).
- Canonical & `og:url` mengarah ke URL dasar `https://<domain>/undangan/<slug-customer>` (tanpa segmen nama tamu); `og:title`/`og:description` memakai judul & detail acara, bukan nama tamu.

### 8.2 Aturan slug pelanggan
- Huruf kecil, angka, tanda hubung; panjang 3–40 karakter; unik terhadap undangan aktif **dan** tombstone. Satu slug = satu undangan.
- Kata terlarang minimal (gabungan aturan lama + route KalaWeb yang ada): `admin`, `api`, `assets`, `_astro`, `edit`, `undangan`, `login`, `logout`, `katalog`, `layanan`, `pricelist`, `loyalty`, `promo`, `reservasi`, `booking`, `artikel`, `blog`, `tentang`, `tentang-kami`, `kontak`, `privacy`, `kebijakan-privasi`, `terms`, `syarat-ketentuan`, `sitemap`, `robots`, `favicon`, `static`, `media`, `cdn`, `app`, `www`, `area`, `bidan`, `preview`, `editor-view`, `sales`, `lp`, `_blocks`, `segera-hadir`, `tim-bidan`, `rss`, `404`, `index`, `home`.
- Slug tidak dapat diubah setelah publish (menghindari link yang sudah disebar rusak). Bila terpaksa diubah, hanya admin: slug lama ditombstone (410) dan pelanggan harus membagikan ulang link baru.
- Validasi slug di admin UI **dan** di server (API), menolak slug tombstone.

### 8.3 Aturan nama tamu di URL
- Editor membuat slug dari nama tamu yang diketik: trim, huruf kecil, karakter non-alfanumerik menjadi `-`, maksimal ±60 karakter, hindari `-` berurutan; contoh "Budi Santoso & Keluarga" → `budi-santoso-keluarga`.
- Saat ditampilkan: `-` menjadi spasi, Title Case, di-escape. Keterbatasan yang diterima: ejaan/karakter khusus dan kapitalisasi asli tidak dijamin (misal "Siti Nur'aini" → "Siti Nur Aini").
- URL `/undangan/<slug-customer>/<segmen-aneh>` tetap menampilkan undangan yang sama dengan sapaan dari segmen tersebut. Mitigasi: panjang segmen dibatasi, karakter dinormalisasi, output di-escape, halaman `noindex`; segmen kedua tidak pernah dipakai untuk lookup undangan.
- Segmen kosong / hanya tanda hubung → sapaan umum.
- Nama tamu Opsi B ada di path URL sehingga **dapat tercatat di access log/CDN log**; log dirotasi ≤30 hari, tidak dipakai untuk analitik/profiling, dan canonical/analytics tidak memuat nama tamu (lihat §10.4).
- Segmen dengan slug pelanggan lain tidak relevan (tidak disimpan; tidak ada penelusuran tamu).

---

## 9. Kontrak data (level desain, bukan skema final)

Sesuaikan nama tabel/collection dan cara migrasi dengan konvensi KalaWeb (Payload + Postgres, migrasi Payload).

### 9.1 `Invitation` (koleksi `invitations`)
| Field | Tipe | Keterangan |
|---|---|---|
| `id` | PK | |
| `customer_name` | text | Nama pelanggan (misal "Bunda Ani") |
| `customer_slug` | text unik | Segmen URL pertama; unik terhadap undangan aktif dan tombstone; immutable setelah publish; 1 slug = 1 undangan |
| `edit_token_hash` | text | Hash token edit (misal SHA-256 + pepper); token asli hanya ditampilkan sekali ke admin dan tidak pernah disimpan |
| `status` | enum | `draft` / `published` |
| `template_id` | text | Salah satu dari 8 ID template Kala (`kala-01`..`kala-08`); default `kala-01` |
| `event_title` | text | Judul acara |
| `celebrated_name` | text | Nama yang dirayakan |
| `event_date` | date | Wajib saat publish; harus ≥ hari ini (WIB); dasar masa aktif |
| `event_time` | text/time | Jam acara (opsional/format bebas terkontrol) |
| `location_name` | text | Nama lokasi |
| `maps_url` | text | Link Google Maps; validasi URL (`https://`) dan domain yang wajar |
| `opening_text` | text | Teks pembuka |
| `greeting_text` | text | Ucapan |
| `closing_text` | text | Teks penutup |
| `tagline` | text (opsional, maks 100) | Eyebrow/tagline pendek di sampul |
| `quote_text` | text (opsional, maks 300) | Kutipan/ayat pembuka |
| `quote_source` | text (opsional, maks 80) | Sumber kutipan |
| `dress_code` | text (opsional, maks 120) | Teks dress code sederhana |
| `photos` | relasi 0–6 media | Urutan ditentukan pelanggan; referensi ke koleksi `Media` KalaWeb/R2 |
| `published_at` | timestamp | |
| `purge_at` | timestamp | `event_date + 60 hari` (WIB); dihitung ulang saat `event_date` berubah |
| `draft_expires_at` | timestamp nullable | `updated_at + 30 hari`; dipakai saat draft; diabaikan/null saat published |
| `view_count` | integer | Agregat (diisi batch, bukan per view; boleh tidak dipakai jika analytics Cloudflare dipilih) |
| `cta_click_count` | integer | Agregat (batch) |
| `created_at`, `updated_at` | timestamp | |
| `created_by` | ref user admin | Admin KalaWeb pembuat (superadmin/operator) |

### 9.2 `InvitationRsvp` (koleksi `invitation-rsvps`)
| Field | Tipe | Keterangan |
|---|---|---|
| `id` | PK | |
| `invitation_id` | FK → Invitation (cascade delete) | |
| `guest_name` | text | Nama pengisi RSVP (bukan nama dari URL) |
| `attendance` | enum | `hadir` / `tidak_hadir` |
| `message` | text | Ucapan, dibatasi panjang |
| `consent_at` | timestamp | Saat persetujuan privasi dicentang/dikirim |
| `created_at` | timestamp | |

**Hard delete**: tidak ada `deleted_at`/soft delete. Pelanggan menghapus entri RSVP secara permanen dari editor; penghapusan langsung menghapus baris, invalidasi cache publik, dan tidak bisa dipulihkan.

### 9.3 `InvitationTombstone` (koleksi `invitation-tombstones`)
| Field | Tipe | Keterangan |
|---|---|---|
| `customer_slug` | text unik (PK logis) | Slug yang pernah published dan sudah di-purge |
| `purged_at` | timestamp | Waktu purge |
| `reason` | enum opsional | `expired` / `deleted_admin` |

Hanya berisi dua field di atas (tanpa nama pelanggan, isi undangan, foto, RSVP, counter). Fungsinya: (1) URL publik lama mengembalikan 410 "Undangan sudah berakhir"; (2) mengunci slug agar tidak dipakai undangan baru. Draft yang dihapus **tidak** membuat tombstone.

### 9.4 Catatan data
- Tidak ada tabel nama tamu dari URL.
- Tidak menyimpan email/telepon tamu, tidak menyimpan IP mentah permanen; rate limit memakai edge/hash sementara (TTL ≤24 jam).
- Semua data terkait satu undangan (termasuk foto + semua varian, RSVP, counter) dihapus saat `purge_at` lewat; foto yang diganti/dihapus lebih awal langsung dihapus dari `Media`.
- Draft yang tidak diubah 30 hari dihapus (tanpa tombstone).
- Log audit admin (create/regenerate token/ubah tanggal/hapus/purge) tanpa token asli dan tanpa PII tamu; retensi ≤90 hari.
- Jika mengikuti pola multi-tenant `Sites` KalaWeb, ikuti relasi `site` yang ada; modul undangan hanya untuk site utama (`main`).

---

## 10. Desain arsitektur integrasi ke KalaWeb

### 10.1 Prinsip
1. **Satu ekosistem**: semua komponen (admin, database, media, halaman publik, cron) berada di KalaWeb.
2. **Reuse-first**: pakai autentikasi admin, panel admin, database, media storage, routing, cache, dan analytics yang sudah ada di KalaWeb.
3. **Tidak menyentuh `wa-clinic-bot`**: nol perubahan kode, nol integrasi WAHA. Tidak ada ketergantungan runtime ke bot.
4. **Pemisahan tegas area publik vs admin**: halaman publik & editor tidak memakai cookie sesi admin; tidak ada route admin yang terbuka tanpa otorisasi; akses tulis editor hanya via token (hash lookup).
5. **Keamanan input publik**: semua teks dari pelanggan/tamu di-escape; token edit rahasia dan di-hash; upload gambar divalidasi & diproses ulang.
6. **Tidak memakai `BaseLayout` untuk undangan/editor**: `BaseLayout` selalu memuat `AnalyticsScripts` (GTM/GA/Meta/TikTok/Clarity), `tracker.js`, Navbar, Footer, tombol WA floating, dan mobile sticky bar; flag `hideHeader`/`hideFooter` tidak mematikan analytics/tracker. Buat `InvitationLayout` dan `EditorLayout` minimal khusus.
7. **Token tidak di path/query**: token edit hanya di fragmen URL (`#token`) lalu dikirim via header/body API; tidak pernah ada di access log, Referer, atau riwayat request server.
8. **SSR untuk keunikan per tamu & kesegaran konten**: route undangan/editor dinamis memakai `export const prerender = false`; halaman lama yang statis tidak boleh dipakai untuk `/undangan/*`.

### 10.2 Komponen & tanggung jawab
| Komponen | Tanggung jawab | Lokasi |
|---|---|---|
| Admin "Undangan" | CRUD undangan khusus role `superadmin`/`operator`; generate/regenerate link edit (token tampil sekali); lihat daftar; hapus awal; lihat tanggal purge/draft | Panel admin Payload (`apps/cms`), menu/koleksi baru |
| Editor pelanggan | Halaman `/undangan/edit#<token>` + klien: baca token dari `location.hash`, form field, upload foto (kompres di browser), preview, link tamu, rekap RSVP + hapus entri (setelah Fase 4) | `apps/web-kala`: route `src/pages/undangan/edit.astro` + `EditorLayout`; API same-origin `/undangan/api/*` |
| API editor & media | Terima token lewat header/body, verifikasi hash + kepemilikan undangan; teruskan ke CMS; upload via Payload `overrideAccess: true` **setelah** cek token; batas ukuran/format/jumlah | Worker/API same-origin + endpoint internal CMS dengan secret server-side |
| Halaman publik | SSR on-demand `InvitationLayout`: fetch undangan published, sapaan tamu dari segmen URL, meta OG, tombol Maps, daftar RSVP, footer Kala | Astro route SSR `src/pages/undangan/[...slug].astro` (`prerender = false`) di Cloudflare Worker |
| API publik/RSVP | GET undangan published (cache), POST RSVP (validasi + persetujuan + rate limit/Turnstile), GET daftar RSVP; tidak pernah mengekspos draft/token | Worker `/undangan/api/*` (atau endpoint CMS terproteksi) |
| Database | Koleksi `invitations`, `invitation-rsvps`, `invitation-tombstones`, audit log admin | Postgres via Payload (`apps/cms`); migrasi Payload |
| Media | `Media` collection (WebP; `thumbnail` 400×300, `hero` 1200×630, original); penghapusan semua varian; endpoint undangan membatasi hanya gambar raster | `apps/cms/src/collections/Media.ts`; local `apps/cms/public/media` atau R2 (`@payloadcms/storage-s3`) bila env R2 lengkap |
| Scheduled job | Harian: hapus draft 30 hari; purge undangan `purge_at` (DB + foto/varian + RSVP + counter + cache) lalu tulis tombstone; idempoten, ber-lock, berlog | **systemd timer/cron di VPS** memanggil endpoint/rutin internal CMS dengan secret (bukan deploy hook GitHub Actions) |
| Cache | Cache halaman & data API di edge; invalidasi saat publish/edit/hapus | Cloudflare Cache API / Cache-Control + purge API (butuh `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`; verifikasi Fase 0) |
| Analytics/counter | Jumlah buka & klik footer agregat tanpa identitas tamu; bukan `UPDATE` DB per view | Cloudflare Web Analytics/Logpush/Analytics Engine atau buffer batch Worker (KV/DO); verifikasi Fase 0 |
| Header keamanan | CSP ketat tanpa domain tracker, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store` untuk editor/API | Middleware/response Worker; **bukan** hanya `public/_headers` |

### 10.3 Topologi aktual KalaWeb (terverifikasi read-only)

**Topologi final: A — Frontend publik Astro + Worker di Cloudflare; CMS Payload + Next + Postgres di VPS.**

| Lapisan | Fakta aktual | Bukti | Konsekuensi |
|---|---|---|---|
| Frontend | Astro 5 (`output: 'static'`, adapter Cloudflare `imageService: 'compile'`), multi-site (`SITE_SLUG`, fetch `Sites` dari CMS saat build) | `apps/web-kala/astro.config.mjs:181-184`, `apps/web-kala/package.json` (`astro ^5.4.0`, `@astrojs/cloudflare ^12.6.13`) | Route `/undangan/*` ditambahkan sebagai **SSR on-demand** (`export const prerender = false`), bukan `getStaticPaths`; build statis situs lama tetap jalan |
| Deploy frontend | `wrangler.jsonc`: `name: kalaweb`, `main: ./dist/_worker.js/index.js`, `assets.directory: ./dist`, `nodejs_compat`, binding `ASSETS`, `keep_vars: true` | `apps/web-kala/wrangler.jsonc` | Worker menangani route SSR + aset statis; header route SSR diatur di Worker/middleware, bukan `_headers` |
| SSR yang sudah ada | `preview/*`, `editor-view/*`, `api/preview-health.ts` memakai `prerender = false`; komentar route editor-view menyebut `_headers` Cloudflare tidak berlaku untuk SSR | `src/pages/editor-view/[slug].astro:2`, `src/pages/editor-view/sales/[slug].astro:2,13`, `src/pages/api/preview-health.ts:1` | Pola SSR sudah terbukti di proyek ini; gunakan pola yang sama |
| CMS & DB | Payload 3.91, Next 15.4.11, `@payloadcms/db-postgres`, `serverURL` default `https://admin.kalababyspa.com`, CORS ke domain utama/`FRONTEND_URL` | `apps/cms/package.json`, `apps/cms/src/payload.config.ts:67-95,420` | Tambah koleksi + migrasi Payload; akses token lewat endpoint/Worker, bukan cookie admin |
| Media | `Media` collection: `staticDir apps/cms/public/media`, `mimeTypes image/* + application/pdf`, format WebP, `imageSizes` `thumbnail` 400×300 & `hero` 1200×630; delete hanya `superadmin`/`operator` | `apps/cms/src/collections/Media.ts` | Endpoint undangan wajib membatasi hanya gambar raster, menghapus semua varian, tidak mengandalkan MIME koleksi |
| R2 | `s3Storage` aktif **hanya jika** `R2_BUCKET`, `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` diset; URL publik via `MEDIA_PUBLIC_URL`/`MEDIA_CDN_URL` | `apps/cms/src/payload.config.ts:36-42,319-347`; `apps/cms/.env.example:55-58` | Status R2 di produksi diverifikasi Fase 0; penghapusan harus menangani local disk maupun R2 + versi + cache CDN |
| Auth/role | `UserRole`: `superadmin`, `operator`, `author`, `seo`, `midwife_coordinator`, `marketing`, `automation`; helper `getUserRole` | `apps/cms/src/access/roles.ts` | Menu/API undangan hanya `superadmin` + `operator` |
| Scheduler | Belum ada cron pembersihan; hanya `.github/workflows/scheduled-build.yml` (harian 00:00 UTC / 07:00 WIB) yang memanggil Cloudflare deploy hook | `.github/workflows/scheduled-build.yml` | Purge memakai **systemd timer/cron VPS** yang memanggil rutin internal CMS; deploy hook bukan scheduler data |
| Layout & tracker | `BaseLayout` selalu memuat `AnalyticsScripts` (GTM, GA4, Meta, TikTok, Clarity), `tracker.js`, Navbar, Footer, tombol WA floating, mobile sticky; `public/_headers` CSP mengizinkan domain tracker | `apps/web-kala/src/layouts/BaseLayout.astro:177-290`; `apps/web-kala/public/_headers` | Wajib `InvitationLayout`/`EditorLayout` terpisah + CSP per-response ketat |
| Route yang ada | `[slug].astro` catch-all halaman CMS; `area`, `bidan`, `blog`, `layanan`, `preview`, `editor-view`, `sales`, `lp`, `_blocks`, `robots.txt`, `rss.xml`, `segera-hadir`, `tim-bidan`, `api`, `404` | `apps/web-kala/src/pages/**` | Prefix `/undangan/...`; daftar slug terlarang §8.2 |

Catatan:
- **Tidak perlu D1/Topologi B** untuk rilis pertama; Postgres CMS sudah ada. Cloudflare menyimpan cache/analytics/counter edge; data utama tetap di CMS.
- R2 belum tentu aktif di produksi. Jika belum, foto berada di `apps/cms/public/media` (disk VPS) dan disajikan lewat domain/CDN yang dikonfigurasi; pastikan penghapusan file + cache berjalan dan media tidak tersimpan di repo/build statis.
- Bila ternyata deploy produksi memakai Cloudflare Pages (bukan `wrangler deploy` Worker) atau `_worker.js` belum aktif, Fase 0 wajib menyesuaikan cara menambahkan SSR route/header; desain ini tidak boleh diubah menjadi prerender statis untuk mengejar deploy.
- `payload.config.ts` mengatur CORS untuk domain utama; sebaiknya editor memanggil API same-origin `/undangan/api/*` di Worker yang meneruskan ke CMS dengan secret, sehingga tidak perlu membuka CORS luas ke browser.
- Kompatibilitas multi-site: route `/undangan/*` hanya untuk site `main`; site iklan tidak boleh mengekspos route ini.

### 10.4 Keamanan & privasi
- **Token edit**: ≥32 byte acak (URL-safe); disimpan hash (mis. SHA-256 + pepper server); hanya di fragmen URL `/undangan/edit#<token>`; dikirim via header/body API (mis. `Authorization: Bearer`/`X-Edit-Token` di same-origin request), tidak di path/query; jangan pernah dicatat di log aplikasi/error; respons editor `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`; token lama invalid setelah regenerate/hapus.
- **Link edit admin**: ditampilkan sekali (modal) saat create/regenerate; admin tidak bisa melihat lagi setelahnya; salin hanya lewat tombol salin di layar itu.
- **Admin**: pakai autentikasi + role Payload KalaWeb (`superadmin`/`operator`); tidak membuat halaman admin terpisah tanpa proteksi; endpoint admin/collections memakai access control `getUserRole`. Halaman/API publik tidak memakai cookie sesi admin.
- **Layout & CSP**: jangan pakai `BaseLayout` (analytics/GTM/GA/Meta/TikTok/Clarity, `tracker.js`, Navbar/Footer situs, WA floating/sticky). `InvitationLayout`/`EditorLayout` hanya aset sendiri. Header respons dari middleware/Worker untuk `/undangan/*`:
  - halaman publik: `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: <domain media/R2>; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'` (tanpa domain tracker), `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`;
  - editor/API: `Cache-Control: no-store` + CSP lebih ketat (tanpa `unsafe-inline` bila memungkinkan; nonce/hash untuk script inline).
  - `public/_headers` global (CSP yang mengizinkan googletagmanager, google-analytics, clarity, facebook, tiktok, `app.kalababyspa.online`) **tidak boleh** diandalkan untuk route SSR; aturan `_headers` hanya untuk aset statis.
- **Fitur frontend**: jangan gunakan `set:html` untuk input pelanggan/tamu; escape semua output (nama tamu dari URL, nama/ucapan RSVP, semua field undangan); URL Maps hanya `https://` domain wajar dan ditampilkan sebagai tombol (bukan iframe); tolak `javascript:`/`data:`; tombol luar `rel="noopener noreferrer"`.
- **Upload**: batas ukuran & jumlah (≤6 foto/undangan, ≤5 MB/file), validasi tipe berdasarkan magic bytes, tolak SVG/PDF/file non-gambar, kompres ulang + re-encode `sharp` di server, hapus & verifikasi EXIF/GPS; file disimpan di `Media` via endpoint ber-token + `overrideAccess: true` setelah otorisasi; jangan buka endpoint create Media ke publik; nama file diacak; batas ukuran total per undangan.
- **RSVP/anti-spam**: rate limit per IP (edge Cloudflare/WAF + endpoint), per undangan, dan global; Turnstile/honeypot; batas panjang; validasi enum; tolak undangan draft/expired; jawaban error generik (tidak bocorkan detail internal); honeypot field. IP mentah tidak disimpan permanen (hash sementara ≤24 jam atau proses di edge).
- **Privasi (UU PDP)**: halaman memuat nama anak, tanggal acara, lokasi, foto — sudah disetujui pelanggan (orang tua) dan bersifat publik lewat URL yang dibagikan. Data tamu (nama, kehadiran, ucapan) disimpan sementara sampai `purge_at` lalu dihapus; form RSVP menampilkan **kalimat persetujuan singkat + checkbox wajib** yang menjelaskan data akan tampil publik dan dihapus otomatis; tautkan halaman kebijakan privasi KalaWeb (`/kebijakan-privasi` ada sebagai halaman CMS/fallback di `[slug].astro`).
- **Log & backup**: access log/CDN log dapat memuat nama tamu di path (Opsi B) → rotasi ≤30 hari, tidak dipakai analitik/profiling; log aplikasi tidak memuat token, isi RSVP, atau Authorization header; backup Postgres/media dirotasi ≤30 hari; restore hanya disaster recovery lalu purge diulang; jika R2 versioning aktif, hapus semua versi objek saat purge; dokumentasikan keterbatasan backup di kebijakan privasi.
- **Media cache**: saat foto diganti/dihapus/purge, hapus objek semua varian di storage (R2 + local) dan purge URL CDN/Cloudflare; jangan hanya menghapus referensi di DB.
- **Anak-anak & konten**: hanya admin yang memberi akses; sediakan jalur lapor/takedown manual oleh admin Kala (hapus undangan).
- **`noindex`**: semua halaman undangan/editor memakai meta robots + header `X-Robots-Tag: noindex, nofollow`; jangan memblokir crawler WhatsApp lewat `robots.txt` (noindex tidak menghalangi preview, hanya pencarian).
- **Error handling**: halaman error publik (404/410/500) tidak menampilkan stack trace/data internal; endpoint API mengembalikan status generik.

### 10.5 Performa & skala
- Beban puncak sangat rendah: ≤100 undangan total, misal ≤50 tamu/undangan, halaman diakses beberapa kali → ribuan request total, bukan per hari.
- Halaman publik dirender SSR on-demand di Worker; respons dapat di-cache di Cloudflare (Cache API / `Cache-Control`) dan data CMS di-cache per slug/undangan. Invalidasi eksplisit saat publish/edit/hapus (target perubahan terlihat < 1 menit). Karena URL per tamu unik, cache per-URL boleh TTL pendek; beban origin tetap kecil (data CMS di-cache per slug, bukan per nama tamu).
- Template ringan: HTML SSR + CSS minimal, tanpa framework client berat, tanpa video/musik; font di-self-host; foto dikompres (WebP).
- WhatsApp OG: `og:image` absolut dari media pertama yang sudah dikompres/varian `hero`/default template; `og:title`/`og:description` dari judul & detail acara; crawler WhatsApp menerima HTML SSR lengkap. Perubahan konten/preview bisa tertunda oleh cache crawler WhatsApp — dokumentasikan sebagai keterbatasan.
- Counter: tidak ada tulis DB per view; bila memakai counter agregat sendiri, buffer di edge/DO/KV dan flush berkala; analytics Cloudflare cookieless tidak menambah beban origin.
- Worker SSR memanggil CMS (VPS) hanya saat cache miss; batasi timeout dan fallback error 503 yang ramah tanpa membocorkan data.

---

## 11. Verifikasi KalaWeb & sisa yang harus dicek

### 11.1 Hasil verifikasi read-only (ringkas; bukti lengkap di §10.3)
1. **Repo & framework**: `apps/web-kala` — Astro 5 (`output: 'static'`) + adapter Cloudflare; `apps/cms` — Payload 3.91 + Next 15 + Postgres.
2. **Topologi hosting**: frontend di Cloudflare Worker (`wrangler.jsonc`, `dist/_worker.js`, aset `dist`); CMS di VPS (`admin.kalababyspa.com`), CORS ke domain utama.
3. **Database**: Postgres via `@payloadcms/db-postgres`; tambah koleksi + migrasi Payload.
4. **Media**: `Media` collection menyimpan `public/media` (default) atau R2 bila env lengkap; WebP + varian `thumbnail`/`hero`; hapus media dibatasi role.
5. **Admin & role**: Payload admin; role di `apps/cms/src/access/roles.ts`; pakai `superadmin`/`operator` untuk undangan.
6. **Routing publik**: `[slug].astro` catch-all + route lain (`area`, `bidan`, `blog`, `layanan`, `preview`, `editor-view`, `sales`, `lp`, `_blocks`, dll) → gunakan `/undangan/...`.
7. **Rendering & SEO**: halaman situs statis; SSR sudah dipakai untuk `preview`/`editor-view`/`api/preview-health`. Undangan/editor wajib SSR on-demand; OG dari HTML SSR; cache Cloudflare + invalidasi.
8. **Scheduler**: tidak ada cron pembersihan; `.github/workflows/scheduled-build.yml` hanya memicu deploy hook harian 07:00 WIB.
9. **Analytics**: `BaseLayout` memuat GTM/GA/Meta/TikTok/Clarity + `tracker.js`; CSP `_headers` mengizinkan tracker. Halaman undangan/editor tidak boleh memakai `BaseLayout`; pakai Cloudflare analytics/agregat edge.
10. **Anti-bot**: belum terverifikasi apakah Turnstile/WAF aktif; cek kunci & konfigurasi di Fase 0.
11. **Desain**: font situs Fredoka & Nunito dimuat dari Google Fonts di `BaseLayout`; logo/palet Kala ada di repo — undangan pakai aset Kala yang di-self-host.
12. **Deploy/test**: `wrangler.jsonc`, workflow build harian; belum ada test khusus undangan.
13. **Halaman legal**: `kebijakan-privasi` & `syarat-ketentuan` tersedia sebagai halaman CMS/fallback (`[slug].astro`).
14. **Multi-tenant**: ada koleksi `Sites`; modul undangan hanya untuk site utama.

### 11.2 Sisa checklist wajib Fase 0 (belum bisa dijawab dari repo saja)
- [ ] Status R2 di produksi: apakah `R2_BUCKET`, `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `MEDIA_PUBLIC_URL`/`MEDIA_CDN_URL` sudah diset; apakah bucket/versioning/lifecycle aktif; siapa yang menghapus objek.
- [ ] Ketersediaan `sharp` di runtime CMS dan perilaku penghapusan varian oleh `@payloadcms/storage-s3`/local storage (original + `thumbnail` + `hero`).
- [ ] Mode deploy frontend sesungguhnya: `wrangler deploy` Worker vs Cloudflare Pages/git integration; apakah route SSR yang ada (`editor-view`, `preview`) sudah berjalan di produksi; cara aman menambah `/undangan/*` tanpa merusak build multi-site.
- [ ] Izin `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID` untuk purge cache, Cloudflare Web Analytics/Logpush, Turnstile; apakah Web Analytics sudah aktif.
- [ ] Akses cron VPS (systemd timer/user, path Node/pnpm, env CMS) dan mekanisme secret untuk endpoint/rutin purge internal.
- [ ] Konfigurasi backup Postgres & media: lokasi, frekuensi, retensi saat ini, prosedur restore; pastikan ≤30 hari atau sesuaikan kebijakan privasi.
- [ ] Manajemen secret (`PAYLOAD_SECRET`, internal service secret) & CSRF/CORS untuk API editor same-origin.
- [ ] Desain final template: logo, palet, tipografi (self-host), komponen; aset gambar default/OG.
- [ ] Isi halaman kebijakan privasi: tambahkan bagian undangan (data publik via URL, retensi 60 hari, tombol hapus entri RSVP, backup ≤30 hari, log ≤30 hari).
- [ ] Kesediaan cookie banner? Tidak perlu untuk halaman undangan karena tanpa tracker; jangan bawa `BaseLayout`.
- [ ] Catatan: route pratinjau CMS yang ada memakai token di query (`?token=`); **jangan meniru** pola itu untuk token edit undangan (wajib fragmen + header/body).

### 11.3 Yang perlu di-adjust di website KalaWeb saat implementasi (setelah persetujuan)
- **Route/host**: tambah route SSR `/undangan/[...slug].astro` (`prerender = false`) + `/undangan/edit.astro`; pastikan hanya site `main`; siapkan `InvitationLayout` & `EditorLayout` tanpa `BaseLayout`.
- **Header**: middleware/response Worker untuk CSP ketat, `X-Robots-Tag`, `Referrer-Policy`, `Cache-Control`; jangan andalkan `_headers` untuk SSR.
- **Admin**: koleksi `invitations`, `invitation-rsvps`, `invitation-tombstones` + menu Payload; access control `superadmin`/`operator`; UI generate/regenerate token tampil sekali.
- **Database**: migrasi Payload (FK cascade, unique index `customer_slug`, index `purge_at`/`status`/`draft_expires_at`).
- **Media**: endpoint upload ber-token → Payload Local API `overrideAccess` setelah verifikasi token; `sharp` re-encode + strip EXIF; helper hapus semua varian + CDN.
- **API**: endpoint publik (GET undangan published, GET/POST RSVP) & endpoint editor (token header/body) same-origin di Worker; batas ukuran/rate limit; error generik.
- **Cron**: systemd timer VPS harian → rutin purge internal CMS (draft 30 hari, published `purge_at`, foto/RSVP/counter, tombstone, log); idempoten + lock.
- **Cache**: invalidasi URL halaman & data CMS saat publish/edit/hapus/RSVP delete/purge; purge aset media saat foto berubah.
- **Analytics/counter**: aktifkan/verifikasi Cloudflare Web Analytics atau buffer batch; hapus rencana UPDATE DB per view.
- **CSP/legal/secret**: pastikan secret tidak di repo; update kebijakan privasi; siapkan Turnstile.

---

## 12. Scope of Work (SOW) per fase

> Fase 0 wajib dilakukan di sesi KalaWeb (read-only). Fase berikutnya baru dieksekusi setelah rencana disetujui pengguna manusia.

### Fase 0 — Verifikasi lanjutan & penyesuaian desain (read-only)
- Selesaikan checklist §11.2 dengan bukti: status R2 produksi & varian media, mode deploy Worker/Pages, izin token Cloudflare (cache purge, analytics, Turnstile), akses cron VPS, konfigurasi backup, halaman legal, aset desain.
- Konfirmasi pola URL final `/undangan/<slug>/<tamu>` + daftar reserved slug + cara route `/undangan/edit` menang atas `[...slug]` SSR.
- Tetapkan kontrak API (editor token via header/body, RSVP, purge internal), skema koleksi, dan rencana migrasi Payload.
- Pastikan desain template (referensi KalaWeb, font self-host) dan header/CSP per-response.
- Hasil: laporan temuan + gap + rencana implementasi bertahap (micro-task) + acceptance criteria, tanpa mengubah kode.
- **Gate**: pengguna menyetujui rencana.

### Fase 1 — Fondasi data, admin & token
- Migrasi koleksi `invitations`, `invitation-rsvps`, `invitation-tombstones` + index unik `customer_slug`, index `purge_at`/`draft_expires_at` (FK cascade, hard delete).
- Menu admin "Undangan" (Payload) hanya role `superadmin`/`operator`: list, create (nama + slug), generate/regenerate link edit (token asli tampil sekali, simpan hash), delete early (+ tombstone untuk yang pernah publish), lihat tanggal purge/draft.
- Validasi slug & reserved list (termasuk tombstone, 1 slug = 1 undangan).
- Logika `purge_at = event_date + 60 hari` dan `draft_expires_at = updated_at + 30 hari` di server; validasi tanggal.
- **Gate**: admin berwenang bisa membuat undangan & mendapatkan link edit sekali; token tersimpan hash; role lain ditolak; test validasi lulus.

### Fase 2 — Halaman publik SSR + personalisasi nama tamu
- Route SSR `/undangan/[...slug].astro` (`export const prerender = false`) + `InvitationLayout` (tanpa `BaseLayout`/tracker); fetch data published; render template.
- Sapaan "Kepada Yth." dari segmen URL (slugify/escape; sapaan umum bila kosong); tidak disimpan.
- Meta OG dari SSR + `noindex` + `X-Robots-Tag` + header keamanan/CSP; halaman 404/410.
- Footer Kala + counter agregat (edge/analytics atau batch) — belum menulis DB per view.
- **Gate**: undangan tampil benar di HP & preview WhatsApp; nama tamu dinamis aman dari XSS; draft 404; tombstone 410; tidak ada script tracker global di HTML/header.

### Fase 3 — Editor pelanggan (tanpa rekap RSVP)
- Route `/undangan/edit.astro` (shell) + `EditorLayout`; token dibaca dari fragmen, dikirim via header/body API; API same-origin memverifikasi hash token.
- Form field sesuai FR-E2; template 1 opsi; preview; simpan draft/publish; validasi tanggal ≥ hari ini saat publish; perubahan tanggal menghitung ulang `purge_at`; tampilkan `purge_at`/`draft_expires_at`.
- Upload/ganti/hapus foto via endpoint ber-token: kompres klien, validasi server, `sharp` re-encode + strip EXIF, Payload `overrideAccess: true` setelah otorisasi, maks 6, hapus semua varian + cache.
- Bagian "Link untuk tamu" (tidak menyimpan nama tamu); tampilkan link publik; invalidasi cache saat publish/edit.
- **Tidak termasuk Fase 3:** rekap RSVP & hapus RSVP (FR-E8) → dikerjakan di **Fase 4** karena bergantung pada RSVP publik.
- **Gate**: pelanggan bisa mengedit penuh lewat HP; link/token tidak valid atau di-regenerate ditolak; perubahan langsung terlihat (cache ter-invalidasi); foto EXIF hilang & varian terhapus.

### Fase 4 — RSVP publik, anti-spam, rekap & hapus entri
- Form RSVP publik (nama, hadir/tidak, ucapan, checkbox persetujuan privasi) + validasi server, penyimpanan `consent_at`.
- Daftar RSVP publik di halaman undangan (published & belum expired), escape output.
- Rate limit (edge/API) + Turnstile/honeypot + batas panjang; tolak draft/expired; IP tidak disimpan permanen.
- Rekap RSVP di editor: daftar + **hapus entri RSVP penuh (hard delete)** (FR-E8) + invalidasi cache.
- Halaman/tautan kebijakan privasi.
- **Gate**: RSVP masuk, tampil, persetujuan tercatat, bisa dihapus pelanggan secara penuh, tidak bisa spam massal, tidak ada PII berlebih.

### Fase 5 — Pembersihan otomatis, counter, QA & rilis
- Systemd timer/cron VPS harian → rutin purge internal CMS (secret): draft 30 hari, published `purge_at`; hapus DB + semua foto/varian + CDN cache + RSVP + counter; tulis tombstone; idempoten, ber-lock, log + retry; orphan cleanup.
- Kebijakan backup/log (retensi ≤30 hari) & prosedur restore; counter agregat final (edge/batch, tanpa `UPDATE` DB per view) atau verifikasi analytics Cloudflare.
- Uji skenario adversarial §15; monitoring log job; checklist rilis.
- **Gate**: seluruh acceptance criteria §13 lulus.

---

## 13. Acceptance criteria / Definition of Done

- [ ] Menu & API admin Undangan hanya bisa diakses role `superadmin`/`operator`; role lain ditolak (403); satu slug = satu undangan; slug tombstone ditolak.
- [ ] Admin dapat membuat undangan; link edit `https://<domain>/undangan/edit#<token>` tampil **sekali**; DB hanya menyimpan hash; regenerate membatalkan token lama; token tidak pernah ada di path/query/log server.
- [ ] Draft yang tidak diubah 30 hari terhapus otomatis beserta fotonya; publish ditolak bila `event_date` < hari ini (WIB); perubahan tanggal setelah publish menghitung ulang `purge_at`; tanggal lampau ditolak untuk pelanggan.
- [ ] Pelanggan dapat mengedit semua field wajib via `/undangan/edit#<token>` di HP, memilih 1 dari 8 template Kala (termasuk field opsional tagline/kutipan/dress code), mengunggah ≤6 foto (kompres klien + re-encode `sharp` + EXIF/GPS hilang & terverifikasi + semua varian), dan publish; draft 404; perubahan langsung berlaku (<1 menit via invalidasi cache).
- [ ] Halaman publik SSR `/undangan/<slug-customer>/<nama-tamu>` menampilkan data benar; nama tamu dari segmen URL tidak tersimpan di DB; output ter-escape (tidak ada XSS); canonical/OG ke URL dasar; meta OG hadir di HTML SSR; halaman `noindex` + `X-Robots-Tag: noindex, nofollow`.
- [ ] Halaman undangan/editor tidak memuat GTM/GA/Meta/TikTok/Clarity/`tracker.js`/Navbar/Footer situs/tombol WA floating-sticky; CSP respons ketat tanpa domain tracker; editor `Cache-Control: no-store` + `Referrer-Policy: no-referrer`.
- [ ] RSVP (nama, hadir/tidak, ucapan) dengan checkbox persetujuan tercatat (`consent_at`), tampil publik, dibatasi rate limit + Turnstile/honeypot + panjang, dapat dihapus pelanggan **secara penuh** (hard delete) dan langsung hilang dari publik; tidak ada kolom `deleted_at`.
- [ ] Tombol "Buka Lokasi" hanya membuka URL `https://` valid; `javascript:`/non-https ditolak; `rel="noopener noreferrer"`.
- [ ] Footer "Undangan digital oleh Kala" tampil dengan link; buka halaman & klik footer tercatat agregat tanpa identitas tamu dan **tanpa `UPDATE` DB per view** (analytics/edge/buffer batch); counter ikut terhapus saat purge.
- [ ] Setelah `purge_at` (tanggal acara + 60 hari) dan draft >30 hari, cron VPS/systemd menghapus undangan, semua foto + varian + versi R2 + cache CDN, RSVP, counter; tombstone `{customer_slug, purged_at}` tersimpan; URL publik 410; link edit invalid; slug terkunci; cron idempoten, ber-lock, berlog.
- [ ] Backup Postgres/media & access log dirotasi ≤30 hari; log aplikasi tanpa token/isi RSVP; prosedur restore + purge ulang terdokumentasi; R2 versioning ditangani.
- [ ] Tidak ada perubahan/keterkaitan dengan `wa-clinic-bot` maupun WAHA; tidak ada blast WhatsApp.
- [ ] Halaman publik & editor berfungsi di in-app browser WhatsApp Android/iOS; ukuran halaman ringan; font self-host.
- [ ] Semua skenario adversarial §15 lulus.

---

## 14. Risiko, keterbatasan, dan mitigasi

| Risiko / keterbatasan | Dampak | Mitigasi |
|---|---|---|
| URL bisa diubah-ubah nama tamunya oleh siapa pun yang tahu link | Nama aneh/kasar bisa tampil di domain Kala | Panjang dibatasi, karakter dinormalisasi, output di-escape, `noindex`; pelanggan tetap pegang link utama; admin bisa hapus undangan |
| Siapa pun dengan URL bisa melihat undangan & RSVP | Privasi anak/tamu terbatas | Sudah diputuskan & disetujui; `noindex`; URL tidak dipublikasikan; masa aktif 60 hari; hapus total |
| Link edit hilang / dibagikan ke orang lain | Pelanggan tidak bisa edit, atau orang lain bisa edit | Admin bisa regenerate; token panjang; jangan tampilkan link edit di halaman publik |
| Konten tidak pantas / laporan takedown | Reputasi Kala | Akses hanya lewat admin (bukan publik); admin bisa hapus undangan kapan saja; catat kontak laporan |
| Foto anak & data pribadi di cloud | Kepatuhan UU PDP | Simpan minimal, hapus otomatis 60 hari, EXIF dihapus, tanpa data tamu berlebih, keterangan singkat di form |
| Cache WhatsApp OG tidak langsung berubah setelah edit | Preview lama terlihat | Terima sebagai keterbatasan; gunakan gambar stabil; dokumentasikan |
| Cache Cloudflare menyajikan halaman basi setelah edit/hapus | Data lama masih tampil | Invalidasi cache eksplisit saat publish/edit/hapus; TTL pendek untuk halaman publik |
| Cron gagal / sebagian terhapus | Data melewati masa retensi | Job idempoten, log + retry harian, monitoring sederhana |
| Teks panjang/kosong merusak layout template | Tampilan rusak | Batas panjang field, fallback gambar/teks default, uji layout dengan konten ekstrem |
| Salah tanggal acara → undangan kedaluwarsa terlalu cepat/lambat | Kejutan bagi pelanggan | Tanggal wajib + konfirmasi di editor + tampilkan tanggal berakhir; admin bisa ubah |
| Traffic berlebih di luar dugaan (viral) | Beban VPS CMS | Cache Cloudflare; skala normal kecil; jika viral berulang, evaluasi pindah penuh ke Cloudflare |
| KalaWeb belum punya cron/media yang cocok | Pekerjaan tambahan | Dipetakan di Fase 0; systemd timer VPS + rutin internal; fallback Cloudflare Cron Trigger/R2 |
| Halaman undangan/editor ikut memuat tracker global (`BaseLayout`, `_headers`) | Pelanggaran privasi & CSP longgar | Wajib `InvitationLayout`/`EditorLayout`; header CSP ketat dari middleware/Worker; test otomatis memeriksa HTML & header respons |
| Token edit bocor lewat access log/Referer | Penguasaan undangan oleh pihak lain | Token di fragmen URL, dikirim via header/body; `no-store`/`no-referrer`; log tanpa token; regenerate membatalkan token lama |
| Route dinamis ter-prerender statis | Halaman per tamu/OG basi atau 404 | `export const prerender = false`; cache invalidasi saat publish/edit/hapus |
| Bentrok dengan `[slug].astro`/route KalaWeb lain | Halaman KalaWeb rusak | Prefix `/undangan/...`, daftar slug terlarang, test build multi-site |
| Foto/varian/R2 versi/backup masih menyimpan data setelah purge | Data pribadi bertahan di luar masa retensi | Hapus original + semua `imageSizes` + semua versi R2 + purge CDN; backup rotasi ≤30 hari; restore rehearse |
| Cron VPS gagal/tidak tersedia | Undangan melewati masa retensi | systemd timer + log/healthcheck + retry harian + lock; alternatif Cloudflare Cron Trigger |
| Counter menulis DB per view | Beban/lock DB | Analytics edge atau buffer batch (KV/DO), verifikasi tidak ada `UPDATE` per request |
| Nama tamu di URL (Opsi B) tercatat di access/CDN log | Jejak nama tamu di log | Rotasi log ≤30 hari, tidak dipakai analitik; canonical/analytics tanpa nama tamu; alternatif subdomain ditunda |
| Route undangan muncul di site iklan/multi-site | Kebocoran modul | Batasi site `main`, prune non-main di `astro.config.mjs` |
| Perubahan tanggal acara memperpanjang retensi berulang | Undangan menggantung lebih lama | Catat perubahan tanggal di audit log; admin bisa hapus kapan saja; pelanggan tidak bisa ubah tanggal setelah acara lewat |
| R2 belum aktif / berbeda antar-env | Penghapusan tidak konsisten | Fase 0 verifikasi; helper hapus menangani local disk & R2; test di staging |
| Backup berisi data yang sudah di-purge | Data muncul lagi setelah restore | Backup rotasi ≤30 hari, restore hanya disaster recovery + purge ulang; dokumentasikan di kebijakan privasi |

---

## 15. Rencana pengujian (ringkas, adversarial)

- **Routing/SSR**: GET langsung `/undangan/<slug>` dan `/undangan/<slug>/<tamu>` mengembalikan HTML SSR berisi sapaan (bukan hanya via JS); draft 404; slug tidak ada 404; slug tombstone 410; `/undangan/edit` tidak tertangkap route `[slug]`; route `/undangan/*` tidak muncul di build site non-main; halaman KalaWeb lain (`[slug]`, `/area`, `/blog`, `/preview`, `/editor-view`) tidak berubah.
- **Header & layout**: periksa HTML & `curl -I` halaman undangan/editor: tidak ada GTM/GA/Meta/TikTok/Clarity/`tracker.js`/Navbar/Footer situs/WA floating; CSP tanpa domain tracker; `X-Robots-Tag: noindex, nofollow`; editor `no-store`, `no-referrer`; `_headers` tidak diandalkan untuk SSR.
- **Slug & admin**: kosong, spasi, huruf besar, karakter aneh, duplikat, tombstone, kata terlarang (`edit`, route KalaWeb), terlalu panjang, diubah setelah publish; role non-`superadmin`/`operator` ditolak di UI & API; satu slug tidak bisa punya dua undangan.
- **Token edit**: acak valid, salah, kosong, sangat panjang, di-regenerate, dipakai setelah undangan dihapus; token hanya ada di fragmen (periksa URL request/access log tidak memuat token); token tidak muncul di Referer; header/body wajib; endpoint tanpa token/ token undangan lain ditolak.
- **Draft & tanggal**: draft <30 hari tetap ada, >30 hari terhapus + foto; draft yang diedit menggeser `draft_expires_at`; publish dengan tanggal kemarin ditolak; publish dengan tanggal hari ini (WIB) diterima; ubah tanggal setelah publish menghitung ulang `purge_at`; tanggal lampau ditolak; undangan lewat acara tidak bisa diubah tanggalnya oleh pelanggan.
- **Nama tamu URL**: kosong (default), normal, kapital/spasi, karakter khusus, emoji, sangat panjang, `<script>`, `<img onerror>`, `"><svg onload>`, `..%2f`, `%00`; pastikan hanya mengubah sapaan ter-escape, tidak pernah jadi nama properti/atribut.
- **Field undangan**: kosong, sangat panjang, karakter khusus, link Maps `javascript:`, Maps non-https/domain aneh, teks berisi HTML, `set:html` tidak dipakai untuk input.
- **Foto/media**: >6 foto (foto ke-7 ditolak), upload paralel, PDF/SVG/HTML berpura-pura gambar, file >batas, gambar rusak, EXIF GPS (verifikasi metadata hilang setelah `sharp`), upload tanpa token/ token undangan lain, ganti/hapus foto menghapus original + `thumbnail` + `hero` + R2 versi + cache CDN; file orphan dibersihkan.
- **RSVP**: nama/ucapan kosong, ucapan sangat panjang, HTML/script, link spam, submit tanpa cek persetujuan ditolak, `consent_at` tersimpan, rate limit, Turnstile/honeypot, CSRF/cross-origin, submit ke undangan draft/expired/tombstone ditolak, pelanggan hapus entri → hilang permanen dari DB & daftar publik; tidak ada `deleted_at`.
- **Akses & privasi**: halaman admin tanpa login, role salah, halaman publik membaca token admin, cookie admin tidak dikirim ke endpoint publik; log tidak memuat token/RSVP; tidak ada raw IP permanen.
- **Cache & purge**: edit setelah publish lalu hard-refresh (target <1 menit); halaman setelah purge 410; tombstone ada, data/foto/RSVP/counter hilang; media terhapus dari storage & CDN; cron dijalankan dua kali (idempoten, lock); undangan belum `purge_at` tidak terhapus; draft tidak membuat tombstone; slug tombstone ditolak untuk undangan baru; cron gagal sebagian dicatat & dicoba ulang; backup retention/log rotation terverifikasi.
- **Counter**: view/klik tidak menghasilkan `UPDATE` DB per request; batch/edge flush benar; counter nol/hilang setelah purge; tidak ada tracker pihak ketiga.
- **Multi-site**: build site non-main tanpa route undangan; site utama tetap.
- **Performa mobile**: uji di WhatsApp in-app browser, jaringan lambat, layar 360px, preview OG WhatsApp (title/description/image absolut).

---

## 16. Ditunda / kemungkinan masa depan (tidak dikerjakan sekarang)

- Notifikasi RSVP ke pelanggan via WhatsApp/email.
- Generator link massal dari daftar tamu (tetap tanpa menyimpan nama tamu di DB jika memungkinkan).
- Ucapan/doa dengan moderasi otomatis atau approval sebelum tampil.
- Export rekap RSVP (CSV/teks).
- Backsound, video, gift/amplop digital, live streaming, WhatsApp Blast, Lock Invitation, galeri lebih dari 6 foto.
- Domain kustom per pelanggan / slug kustom; subdomain undangan khusus (`undangan.<domain>`).
- Multi-tenant undangan untuk klinik lain / dukungan modul undangan di site non-main.
- Integrasi promo/treatment Kala di halaman undangan.
- D1/penyimpanan edge penuh (tidak diperlukan selama Postgres CMS memadai).

---

## 17. Prompt siap tempel untuk sesi KalaWeb

> Saya ingin menambahkan fitur **Undangan Digital Kala** ke KalaWeb. Baca PRD & desain arsitektur v1.1 (`docs/plans/PRD_UNDANGAN_DIGITAL_KALA_2026-12-27.md`) sebagai sumber keputusan produk final, serta audit plugin pembanding (`docs/audits/AUDIT_WEDDINGPRESS_V3.0.10_2026-12-27.md`) hanya sebagai pelajaran keamanan (jangan menyalin kode/lisensi plugin).
>
> Tugas Anda pada sesi ini **hanya analisa read-only (belum menulis/mengubah kode)**:
> 1. Verifikasi sisa checklist §11.2 dengan bukti konkret: status R2 produksi & penanganan varian media, mode deploy Worker/Pages & route SSR yang sudah aktif, izin token Cloudflare (cache purge, analytics, Turnstile), akses cron VPS, konfigurasi backup & retensi, halaman legal, aset desain.
> 2. Petakan implementasi pada topologi aktual: `apps/web-kala` (Astro 5 `output: 'static'` + adapter Cloudflare) dan `apps/cms` (Payload 3.91 + Next 15 + Postgres di VPS), sambil mempertahankan route/halaman KalaWeb yang ada (`[slug].astro`, `/area`, `/bidan`, `/blog`, `/layanan`, `/preview`, `/editor-view`, `/sales`, dll).
> 3. Susun rencana teknis bertahap sesuai SOW §12 (Fase 0–5):
>    - koleksi `invitations`, `invitation-rsvps`, `invitation-tombstones` + migrasi & access control `superadmin`/`operator`;
>    - SSR on-demand `/undangan/[...slug]` (`prerender = false`) + `/undangan/edit` dengan `InvitationLayout`/`EditorLayout` tanpa `BaseLayout`/tracker; header CSP/`X-Robots-Tag`/`no-referrer`/`no-store` per-response (bukan hanya `_headers`);
>    - token edit di fragmen URL + hash, dikirim via header/body API; link admin tampil sekali;
>    - upload foto via endpoint ber-token → Payload `overrideAccess` + `sharp` + hapus semua varian/R2/CDN;
>    - RSVP dengan checkbox persetujuan + rekap & hard delete oleh pelanggan (dikerjakan di Fase 4, bukan Fase 3);
>    - cron VPS/systemd harian: draft 30 hari, `purge_at` (tanggal acara + 60 hari; hitung ulang saat tanggal berubah), hapus DB + semua foto/varian + R2 + cache + RSVP + counter, tombstone `{customer_slug, purged_at}`, idempoten/ber-lock/berlog;
>    - counter agregat tanpa `UPDATE` DB per view (analytics/edge/buffer batch).
> 4. Uraikan sampai level micro-task + acceptance criteria + rencana pengujian adversarial §15.
> 5. Catat asumsi, risiko, dan hal yang butuh keputusan saya.
>
> Batasan wajib: fitur sepenuhnya di ekosistem KalaWeb; **tidak** menyentuh `wa-clinic-bot` atau WAHA; tanpa pendaftaran publik; tanpa payment; satu template; nama tamu tidak disimpan; RSVP publik dengan persetujuan; hapus total data + foto 60 hari setelah acara (tombstone minimal tanpa PII); jangan menulis kode dulu sebelum saya menyetujui rencana.

---

## 18. Pelajaran dari audit WeddingPress v3.0.10 (pembanding)

Audit read-only plugin WeddingPress v3.0.10 ada di `docs/audits/AUDIT_WEDDINGPRESS_V3.0.10_2026-12-27.md`. Plugin **tidak** dipakai; hanya diambil pelajarannya.

| Kategori | WeddingPress v3.0.10 | Keputusan KalaWeb |
|---|---|---|
| Personalisasi nama tamu | Query `?to=` dibaca mentah ke HTML/atribut (`fullscreen.php:852`, `wellcome.php:919`, `guest-book.php:595`) → reflected XSS | Nama tamu di segmen path `/undangan/<slug>/<tamu>`, dinormalisasi & di-escape; tidak disimpan |
| Ucapan/RSVP | Guestbook disimpan di `wp_options` (array membengkak, tanpa batas); form `nopriv` AJAX tanpa nonce; `confirm`/`avatar` tidak di-escape → stored/reflected XSS; atau komentar WordPress native tanpa retensi | Tabel `invitation-rsvps` terstruktur, persetujuan, rate limit, escape, hard delete, purge 60 hari |
| Endpoint publik | Banyak `wp_ajax_nopriv_*`; beberapa cek nonce bisa dilewati dengan nonce kosong (`!empty($nonce) && !wp_verify_nonce(...)` di `cui-functions.php:604,633,662` dan `wdp-functions.php:1181,1234,1290`); output komentar/metadata tak konsisten di-escape | API same-origin tervalidasi, rate limit, otorisasi token/hash, output escaping ketat, tanpa endpoint tanpa proteksi |
| Retensi & privasi | Tidak ada masa aktif/purge; data komentar + meta (`konfirmasi`, IP) tersimpan di WordPress selamanya | Auto-purge 60 hari + draft 30 hari + tombstone minimal + kebijakan backup/log |
| Token & akses | Tidak ada link edit pelanggan; pratinjau/parameter di query | Token acak di fragmen, hash di DB, regenerate, akses admin berbasis role |
| Supply chain & lisensi | `check_license()` hardcode lisensi valid (`customer_email: nulled@weddingpress.id`), `sslverify => false`, script pihak ketiga `cdn.productstash.io` di admin footer, library/updater memanggil host eksternal | Tidak memakai plugin; tidak ada skrip pihak ketiga/tracker di halaman undangan; dependensi hanya yang sudah ada di KalaWeb |

**Yang diadopsi sebagai konsep (bukan kode):** kebiasaan membuat link personal per tamu dari editor, menggabungkan ucapan + konfirmasi kehadiran dalam satu form, dan teks siap-bagikan WhatsApp. **Yang dihindari:** semua pola di tabel atas.
