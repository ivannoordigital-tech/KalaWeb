# Standar Operasional Prosedur (SOP) Operasional & SEO KalaWeb

Panduan kerja resmi untuk tim **Bidan Penulis**, **Bidan Koordinator**, **Admin Operasional**, dan **SEO Specialist** dalam mengoperasikan konten, layanan, harga, serta optimasi pencarian di Kala Moms and Baby Spa.

---

## 1. SOP untuk Tim Bidan & Penulis Konten Edukasi

### 1.1 Struktur Standar Penulisan Artikel (Template Topic Cluster)
Setiap artikel edukasi yang ditulis di CMS (`/admin/collections/articles`) wajib mengikuti 6 pilar struktur:
1. **Pengantar Penuh Empati (Empathy Hook):** Menenangkan kecemasan Bunda tanpa nada menghakimi (*zero mom-shaming*).
2. **Penjelasan Medis Sederhana:** Menjelaskan fisiologi atau penyebab keluhan dengan bahasa awam yang mudah dipahami.
3. **Kapan Perlu ke Dokter / Red Flags (Tanda Bahaya Medis):** Poin tegas tanda bahaya bayi/ibu yang memerlukan penanganan IGD/dokter spesialis segera.
4. **Tindakan Mandiri yang Aman di Rumah:** Tips stimulasi, kompres, atau pijat lembut yang aman dilakukan orang tua.
5. **Rekomendasi Layanan Homecare Terkait (Internal Link CTA):** Menautkan ke minimal 1 layanan resmi Kala (misal: *Pijat Bayi Kolik*, *Pijat Laktasi*).
6. **FAQ Singkat (2-3 Pertanyaan):** Menjawab keraguan umum orang tua seputar topik tersebut.

### 1.2 Checklist Pra-Publish Artikel (Wajib Centang Mandiri)
Sebelum mengubah status artikel menjadi **Published**, pastikan checklist berikut terpenuhi:
- [ ] **Judul Artikel:** 30–60 karakter, memuat kata kunci utama di awal atau tengah judul.
- [ ] **Ringkasan Deskripsi:** 120–155 karakter, menjelaskan manfaat membaca artikel bagi Bunda.
- [ ] **Alt Text Foto Sampul:** Wajib diisi dengan deskripsi visual yang jelas (aksesibilitas & Google Image).
- [ ] **Penulis & Peninjau Medis:** Pilih nama Bidan ber-STR aktif yang bertanggung jawab atas validitas klinis.
- [ ] **Internal Linking (Hubungan Konten):**
  - Minimal 1 Layanan Terkait (`relatedServices`).
  - Minimal 2 Artikel Edukasi Terkait (`relatedArticles`).
  - Pilih apakah artikel ini **Artikel Pilar** atau artikel pendukung yang menunjuk ke **Pilar Induk**.
- [ ] **Status:** Simpan sebagai `Draft` terlebih dahulu untuk ditinjau. Ubah ke `Published` hanya jika telah siap tayang.

### 1.3 Publish Terjadwal (Terbit / Turun Terjadwal)

> Catatan status (diperbarui 18 Desember 2026): fitur scheduled post (Fase 1-3) tercatat pada commit `d9c64d5` (sudah ter-push ke origin; lihat `docs/runbook-teknis.md` §10.4 catatan keputusan deploy 2026-12-18). Status deploy/keputusan nasib job overdue mengikuti `docs/progress-perbaikan-cms.md` (ED-004) dan runbook §10.4; jalankan alur ini hanya setelah perubahan ter-deploy dan terverifikasi di staging/produksi.

**Menjadwalkan terbit/turun:**

1. Selesaikan dan simpan dokumen sebagai `Draft` (untuk jadwal terbit) atau pastikan dokumen `Published` (untuk jadwal turun).
2. Buka menu **Terbitkan > Jadwalkan Publikasi**, lalu pilih **tanggal dan jam (WIB)** yang diinginkan.
3. Pilih tipe jadwal: **terbit** (`publish`, dokumen akan tayang pada waktu itu) atau **turun** (`unpublish`, dokumen `Published` akan ditarik pada waktu itu).
4. Simpan jadwal. Zona waktu bawaan CMS adalah `Asia/Jakarta` (WIB), tetapi periksa kembali tanggal/jam yang tampil sebelum menyimpan.

**Melihat status terjadwal:**

- Di **Daftar Artikel**, dokumen terjadwal tampil dengan badge **Terjadwal** (jadwal terbit) atau **Terjadwal Turun** (jadwal turun), disertai keterangan jamnya, misalnya “Terbit … WIB” / “Turun … WIB”.
- Di **Daftar Pages (Halaman)**, badge jadwal dan tombol **Batalkan Jadwal** juga tersedia (Fase 5), sama seperti Artikel. Penjadwalan tetap dibuat lewat drawer **"Jadwalkan Publikasi"** Payload di halaman edit dokumen.
- Di sidebar/drawer dokumen, pemicu status yang sama menampilkan label dan jam jadwal tersebut.
- Kartu **Jadwal Terbit/Turun Mendatang** di dashboard merangkum jadwal terbit dan jadwal turun yang akan datang.

**Membatalkan jadwal:**

- Di Daftar Artikel, klik **Batalkan Jadwal** pada baris dokumen tersebut; atau
- Untuk Pages (dan juga Artikel bila perlu), Anda juga bisa membatalkan lewat tombol **Batalkan Jadwal** di daftar, atau hapus event terjadwal dari drawer **"Jadwalkan Publikasi"** di halaman edit dokumen.
- Setelah membatalkan, muat ulang daftar: badge harus kembali ke `Draf` / `Terbit` tanpa keterangan jadwal.

**“Terbitkan Sekarang” — khusus dan terbatas:**

- Tombol **Terbitkan Sekarang** hanya tampil untuk **jadwal terbit pada dokumen yang belum terbit (Draf)**: dokumen langsung diterbitkan sekarang dan jadwal tertundanya dibatalkan.
- Untuk **jadwal turun** (dokumen sudah `Terbit` (published) dijadwalkan turun) tombol Terbitkan Sekarang **tidak tampil**; yang tampil hanya **Batalkan Jadwal**. Gunakan Batalkan Jadwal untuk membatalkan jadwal turun tersebut, lalu verifikasi badge-nya sudah hilang dari daftar.

**Ekspektasi keterlambatan (tidak instan tepat di menit jadwal):**

Jadwal tidak tayang/turun persis pada menit yang dipilih, karena prosesnya berantai: runner job berjalan tiap menit, dilanjutkan debounce deploy Cloudflare 60 detik, lalu build statis website. Jadi ada jeda beberapa menit setelah waktu jadwal — jangan menganggap jadwal gagal hanya karena situs belum berubah tepat di menit tersebut. Jika jauh melewati jeda itu situs belum berubah, ikuti langkah pemeriksaan di §2.4.

---

## 2. SOP untuk Admin Operasional & Koordinator Layanan

### 2.1 Mengubah Harga Layanan & Proteksi Keamanan
1. Buka menu **Services** di CMS (`/admin/collections/services`).
2. Pilih layanan yang akan diperbarui (misal: *Pijat Bayi Homecare Surabaya*).
3. Isi kolom **Harga Angka (Numeric Price)**:
   - Masukkan nominal murni berupa angka (misal: `125000`). Sistem otomatis memformat teks tampilan menjadi `Rp125.000` dan mengupdate Schema.org Google tanpa perlu diketik ulang.
4. **Harga Coret Promo (Original Price):**
   - Jika ada diskon, masukkan nominal asli sebelum diskon pada `Harga Coret`. Sistem memvalidasi harga coret harus selalu lebih besar dari harga jual.
5. **Proteksi Perubahan Harga Ekstrim (>30%):**
   - Jika harga berubah drastis lebih dari 30% (baik kenaikan maupun penurunan), sistem otomatis memblokir penyimpanan untuk mencegah salah ketik nol (misal Rp150.000 menjadi Rp15.000).
   - Untuk melanjutkan perubahan resmi, centang kotak **"Konfirmasi Perubahan Harga >30%"** di bagian bawah formulir.
6. Klik **Save**. Perubahan akan memicu build otomatis Cloudflare Pages.

### 2.2 Memasang & Menghentikan Banner Pengumuman / Promo
1. Buka menu **Pengaturan Situs (Site Settings)** di CMS.
2. Buka grup **Banner Promo Pengumuman**:
   - **Teks Pengumuman:** Tulis teks promo singkat dan menarik (misal: *"Promo Bulan Ini: Free Minyak Telon Alami untuk Paket Selapanan"*).
   - **Tanggal Mulai Tayang (Opsional):** Jadwalkan kapan banner mulai aktif.
   - **Tanggal Berakhir Tayang (Opsional):** Tentukan batas akhir promo. Sistem otomatis menyembunyikan banner setelah tanggal ini berakhir, sehingga promo kedaluwarsa tidak tertinggal di website.
3. Untuk mematikan banner sewaktu-waktu: kosongkan kolom teks pengumuman lalu klik **Save**.

### 2.3 Nomor WhatsApp Resmi
- Kolom WhatsApp nomor diisi dengan format angka baku diawali `628` (contoh: `6281234567890`).
- Sistem otomatis menghapus karakter spasi, tanda plus `+`, tanda hubung `-`, atau angka `0` di depan.

### 2.4 Berapa Lama Perubahan Tampil di Website? (Status Build)
- Setelah menekan tombol **Save** / **Publish**, sistem akan mengirim sinyal build ke Cloudflare Pages.
- Perubahan biasanya aktif di website `https://kalababyspa.com` dalam waktu **1 hingga 2 menit**.
- **Jika situs belum berubah setelah 10 menit:**
  1. Bersihkan cache browser Bunda / buka via mode Incognito / Private Window.
  2. Periksa bot Telegram Notifikasi Deployment Kala (akan ada laporan apakah build berhasil atau gagal).
  3. Hubungi Lead Developer / Super Admin jika terdapat notifikasi error build.

---

## 3. SOP untuk SEO Specialist

### 3.1 Paket SEO Reusable (Articles, Services, Areas, Midwives)
Setiap halaman publik memiliki panel **Optimasi Mesin Pencari (SEO)** standar:
- **Meta Title:** Panjang ideal 30–60 karakter. Jika dikosongkan, sistem otomatis mengambil dari Judul Halaman.
- **Meta Description:** Panjang ideal 120–155 karakter. Jika dikosongkan, mengambil dari ringkasan halaman.
- **Kata Kunci Fokus (Primary Keyword):** Masukkan 1 frasa kata kunci utama (contoh: `pijat bayi surabaya homecare`).
- **Canonical URL:** Kosongkan untuk menggunakan URL default halaman sendiri. Hanya isi jika halaman merupakan duplikasi dari halaman lain.
- **Noindex:** Centang HANYA untuk halaman privat, draft khusus, atau halaman pengujian yang dilarang muncul di Google.
- **Revisi Substantif:** Centang kotak ini jika melakukan pembaruan konten besar agar Google memperbarui timestamp `dateModified` di schema.

### 3.2 Manajemen Redirects (Peralihan URL 301/302)
1. Buka menu **Manajemen Redirects** di CMS (`/admin/collections/redirects`).
2. Masukkan **URL Asal** (misal: `/promo-lama`). Wajib diawali garis miring `/`.
3. Masukkan **URL Tujuan** (misal: `/layanan/bundle-selapan`).
4. Pilih tipe:
   - **301 (Permanen):** Pilihan standar agar ranking Google dari URL lama dialihkan sepenuhnya ke URL baru.
   - **302 (Sementara):** Hanya untuk pengalihan sementara promo bulanan.
5. Sistem memiliki proteksi anti-loop: Anda tidak dapat mengarahkan URL ke dirinya sendiri (`from !== to`).
6. Saat build dijalankan, seluruh daftar redirect aktif akan diinjeksikan otomatis ke file Cloudflare `_redirects`.

---

## 4. Alur Penanganan Lead WhatsApp & Kode Atribusi

Setiap Bunda yang menekan tombol konsultasi di website akan mengirim pesan dengan format unik:
```
Halo Bidan Kala, saya mau reservasi Pijat Bayi Homecare Rp125.000 [ref: KALA-SRV-BAYI&f=google_cpc&l=ig_bio&gclid=Cj0K...]
```

**Langkah Penanganan Admin/CS:**
1. Balas dengan hangat dalam maksimal 5 menit:
   *"Halo Bunda! Selamat datang di Kala Moms and Baby Spa. Terima kasih sudah menghubungi kami. Bidan kami siap hadir ke rumah Bunda di Surabaya / Sidoarjo..."*
2. Catat lead ke Google Sheet Operasional:
   - Tanggal & Waktu
   - Nama Bunda & Wilayah / Kecamatan
   - Layanan & Ref Code (`KALA-SRV-BAYI`)
   - First Touch (`f=google_cpc`) dan Last Touch (`l=ig_bio`)
   - Status Reservasi (*Tanya Jawab -> Terjadwal -> Selesai -> Repeat Order*)
