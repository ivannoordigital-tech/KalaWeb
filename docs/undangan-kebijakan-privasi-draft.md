# Draf Kebijakan Privasi — Bagian "Undangan Digital Kala"

| Item | Nilai |
|---|---|
| Tujuan | Usulan teks untuk ditambahkan admin Kala ke halaman CMS `/kebijakan-privasi` |
| Status | **Draf** — belum dipublikasikan ke data produksi; menunggu persetujuan & publish oleh admin |
| Tanggal | 2026-12-27 |
| Acuan | PRD Undangan Digital Kala v1.1, Rencana Implementasi §3.2/§3.5, Fase 4 |

> **Catatan untuk admin:** teks di bawah ini disiapkan sebagai bagian tambahan halaman
> **Kebijakan Privasi** yang sudah ada (`/kebijakan-privasi`). Jangan menimpa bagian
> kebijakan layanan Kala lainnya; tambahkan sebagai sub-bagian **"Undangan Digital Kala"**.
> Sesuaikan nama kanal kontak resmi Kala bila berbeda.

---

## Undangan Digital Kala

Kala menyediakan layanan undangan digital yang dapat diakses melalui tautan
`https://<domain>/undangan/<slug>`. Bagian ini menjelaskan bagaimana data Anda dan data
tamu diproses saat menggunakan layanan undangan digital.

### 1. Data yang ditampilkan publik

- Data undangan yang Anda isi (judul acara, nama yang dirayakan, tanggal dan waktu acara,
  lokasi, tautan peta, teks undangan, dan foto) ditampilkan secara publik melalui URL
  undangan yang Anda bagikan. Siapa pun yang memiliki tautan tersebut dapat melihatnya.
- Nama penerima yang Anda tulis pada tautan personal (`/undangan/<slug>/<nama-tamu>`)
  **tidak disimpan** dalam basis data Kala. Nama tersebut hanya dipakai untuk menampilkan
  sapaan di halaman. Nama pada tautan dapat tercatat sementara pada log akses server
  (paling lama 30 hari) dan tidak dipakai untuk analitik.
- Halaman undangan tidak memasang tracker pihak ketiga (seperti GTM, Google Analytics,
  Meta Pixel, TikTok, atau Clarity) dan tidak memuat iklan.
- Kala mencatat **statistik agregat** jumlah halaman dibuka dan jumlah klik tautan footer
  ("Undangan digital oleh Kala") untuk keperluan evaluasi layanan. Statistik ini hanya berupa
  angka total per undangan, dikirim secara batch, **tanpa cookie, tanpa identitas tamu, tanpa
  alamat IP**, dan tidak dipakai untuk profiling. Statistik ikut dihapus saat undangan dihapus.
  Bila Cloudflare Web Analytics (cookieless) diaktifkan di tingkat zona, pemrosesan oleh
  Cloudflare tunduk pada kebijakan privasi Cloudflare.

### 2. Data RSVP tamu

Saat tamu mengisi formulir RSVP, Kala memproses:

- nama tamu (wajib, maksimal 80 karakter);
- status kehadiran (`Hadir` atau `Tidak Hadir`);
- ucapan/doa (opsional, maksimal 500 karakter);
- waktu persetujuan privasi (`consent_at`), dicatat otomatis oleh server saat tamu
  mencentang pernyataan persetujuan.

Nama, status kehadiran, dan ucapan tamu **ditampilkan secara publik** di halaman undangan
yang bersangkutan. Formulir RSVP memuat pernyataan persetujuan yang wajib dicentang sebelum
tamu dapat mengirim RSVP, beserta tautan ke Kebijakan Privasi ini.

Kala **tidak** meminta atau menyimpan email, nomor telepon, atau alamat IP tamu pada data
RSVP. Untuk mencegah penyalahgunaan (spam), permintaan RSVP dibatasi laju (rate limit) di
lapisan edge/Worker menggunakan hash alamat IP sementara yang tidak dapat dibalikkan dan
kedaluwarsa paling lama 24 jam; alamat IP mentah tidak disimpan permanen di basis data RSVP.
Formulir juga memakai honeypot dan, bila tersedia, verifikasi Cloudflare Turnstile.

### 3. Masa simpan (retensi) dan penghapusan

- Undangan beserta seluruh data RSVP dan foto dihapus otomatis paling lambat **60 hari
  setelah tanggal acara** (`purge_at = tanggal acara + 60 hari`, akhir hari WIB). Tanggal
  batas ini juga ditampilkan pada pernyataan persetujuan di formulir RSVP.
- Pelanggan (pemilik undangan) dapat melihat rekap RSVP melalui tautan edit dan **menghapus
  entri RSVP kapan saja secara permanen (hard delete)**. Entri yang dihapus langsung hilang
  dari basis data dan halaman publik. Kala tidak menyimpan salinan lunak (soft delete) atau
  riwayat ucapan yang dihapus.
- Setelah undangan dihapus/diberakhirkan, Kala menyimpan **tombstone** minimal
  `{ customer_slug, purged_at }` (tanpa data pribadi tamu) untuk mengunci slug dan
  mengembalikan status halaman "Undangan sudah berakhir" (HTTP 410).
- Audit log operasional (tanpa token edit, tanpa nama/ucapan tamu, tanpa IP) disimpan
  terbatas dan dibersihkan setelah paling lama 90 hari.

### 4. Backup dan log

- Backup basis data dan media disimpan dengan retensi paling lama **30 hari** untuk keperluan
  pemulihan bencana (disaster recovery). Data yang sudah dihapus dapat tersisa sementara di
  dalam backup sampai backup tersebut kedaluwarsa.
- Pemulihan dari backup hanya dilakukan untuk penanganan gangguan serius; setelah pemulihan,
  prose purge dijalankan ulang sesuai jadwal retensi.
- Log aplikasi dan log akses tidak memuat token edit pelanggan maupun isi RSVP, dan rotasi
  log dilakukan paling lama 30 hari.

### 5. Dasar pemrosesan & hak Anda

- Pemrosesan data undangan dan RSVP didasarkan pada persetujuan Anda/tamu dan pelaksanaan
  layanan undangan digital yang diminta.
- Anda dapat meminta informasi, koreksi, atau penghapusan data undangan dengan menghubungi
  Kala melalui kanal resmi Kala (WhatsApp/email layanan Kala) atau melalui admin yang
  menangani undangan Anda.
- Tamu yang ingin menghapus RSVP dapat meminta pelanggan/pemilik undangan menghapus entri
  tersebut melalui editor undangan, atau menghubungi Kala.
- Permintaan penghapusan data undangan oleh pelanggan juga dapat dilakukan dengan meminta
  admin Kala menghapus undangan; setelah dihapus, halaman publik mengembalikan status
  "Undangan sudah berakhir".

### 6. Pihak ketiga

Halaman undangan hanya memuat aset milik Kala (font self-host dan gambar dari layanan Kala).
Bila verifikasi anti-bot Cloudflare Turnstile diaktifkan, halaman memuat widget dari
`challenges.cloudflare.com` semata-mata untuk memeriksa bahwa kiriman berasal dari manusia;
lihat kebijakan privasi Cloudflare untuk informasi pemrosesan oleh Cloudflare.

Tautan CTA di footer undangan diarahkan melalui route internal Kala
(`/undangan/klik/<slug>`) yang mencatat klik agregat lalu mengalihkan ke situs Kala; route
ini tidak menetapkan cookie atau menyimpan identitas tamu. Backup database/media dan log
akses dirotasi paling lama 30 hari; data yang sudah dihapus dapat tersisa sementara di backup
sampai backup kedaluwarsa, dan pemulihan dari backup hanya dilakukan untuk penanganan
gangguan serius diikuti pembersihan ulang sesuai masa simpan.

### 7. Kontak

Pertanyaan tentang kebijakan ini atau data undangan digital dapat disampaikan kepada Kala
Moms and Baby Spa melalui kanal kontak resmi Kala yang tercantum di situs
`https://kalababyspa.com`.
