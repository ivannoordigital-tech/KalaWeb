# Audit Keamanan & Mekanisme — Plugin WeddingPress v3.0.10

| Item | Nilai |
|---|---|
| Objek audit | `weddingpress` v3.0.10 (Elementor addon undangan digital) |
| Lokasi sumber | `D:\Jobs\Undangan Digital\Wordpress Plugin\Wedingpress\2026\WDP 3.0.10\weddingpress-v3.0.10\weddingpress` |
| Tanggal audit | 2026-12-27 |
| Metode | Review statis read-only (baca kode, `rg`/Select-String); tanpa mengeksekusi kode, tanpa memasang plugin, tanpa uji exploit ke situs |
| Status build | Terindikasi versi "nulled"/lisensi dibypass (`nulled@weddingpress.id`) — kode tidak dapat dipercaya integritasnya |
| Dokumen pembanding | `docs/plans/PRD_UNDANGAN_DIGITAL_KALA_2026-12-27.md` (PRD Undangan Digital Kala v1.1) |
| Tujuan | Pelajaran mekanisme & keamanan sebagai pembanding; **plugin tidak dipakai/diintegrasikan** dan kode tidak disalin |

> Catatan: laporan ini sengaja tidak memuat langkah eksploitasi rinci. Bukti yang dicantumkan adalah path file dan nomor baris agar temuan dapat diverifikasi ulang.

---

## 1. Ringkasan eksekutif

Plugin WeddingPress v3.0.10 adalah kumpulan widget Elementor + addon (Comment Kit v1 & v2, Widget Manager, WooCommerce/WA checkout) untuk undangan pernikahan. Mekanisme personalisasi tamunya membaca parameter query `?to=` lalu menampilkannya langsung ke HTML; buku tamu/ucapan disimpan di `wp_options` (guestbook) atau `wp_comments`/`wp_commentmeta` (Comment Kit), tanpa masa aktif, tanpa enkripsi, tanpa token edit, dan tanpa purge otomatis.

Temuan paling serius:

1. **Reflected XSS tanpa autentikasi** lewat `?to=` (dan `?id=`) di beberapa widget/template.
2. **Stored XSS tanpa autentikasi** lewat field `confirm` guestbook dan field `avatar`; ditambah **stored XSS `konfirmasi`** di Comment Kit v1 lewat form komentar.
3. **Endpoint tulis publik tanpa proteksi** (`wp_ajax_nopriv_guestbook_box_submit`) tanpa nonce, validasi, batas ukuran, atau rate limit; menulis langsung ke `wp_options` dengan key yang dikendalikan `$_POST['id']`.
4. **Lisensi palsu/termodifikasi** yang selalu mengembalikan lisensi valid, ditambah beberapa panggilan HTTPS dengan `sslverify => false`.
5. **Bypass pengecekan nonce** pada endpoint edit/hapus komentar (Comment Kit v1 & v2) ketika `nonce` kosong, dan **export CSV tanpa cek capability**.
6. **Script pihak ketiga di halaman admin** (`cdn.productstash.io`) dan ketergantungan ke host vendor (`garudanesia.com`, `weddingpress.co.id`).

Tidak ditemukan mekanisme retensi/purge 60 hari, token edit, maupun RSVP terstruktur. Secara desain, plugin ini **tidak cocok** dengan keputusan produk Undangan Digital Kala; audit ini dipakai untuk daftar pola yang harus dihindari dan beberapa konsep yang layak diadaptasi.

---

## 2. Inventaris & struktur

- **46 file PHP** (±0,79 MB); total 145 file termasuk JS/CSS/aset (±2,56 MB).
- File terbesar: `addons/elementor-widget-manager/build/admin.js` (±227 KB), `assets/js/wdp-swiper.js` (±175 KB), `assets/js/guest-form.js` (±84 KB), `addons/comment-kit2/inc/cui-functions.php` (±74 KB), `addons/comment-kit/inc/wdp-functions.php` (±61 KB).
- Entry utama: `weddingpress-elementor.php` — mendefinisikan `WEDDINGPRESS_ELEMENTOR_STORE = 'https://garudanesia.com'` (baris 33); memuat WooCommerce hanya bila WooCommerce + Elementor aktif (baris 107–110), tetapi Comment Kit v1, Comment Kit v2, dan Widget Manager selalu di-include (baris 114–129).
- Komponen:
  - `plugin.php` — lisensi, updater notice, AJAX guestbook, halaman opsi.
  - `plugin-updater.php` — pembaruan plugin remote.
  - `elementor/` — widget/template: `fullscreen.php`, `wellcome.php`, `guest-book.php`, `generator-kit.php`, `kirim-kit.php`, `ics.php`, dll.
  - `addons/comment-kit/` — Comment Kit v1 (`inc/wdp-functions.php`).
  - `addons/comment-kit2/` — Comment Kit v2 (`inc/cui-functions.php`).
  - `addons/woocommerce/` — checkout via WhatsApp.
  - `addons/elementor-widget-manager/` — manajemen widget.
  - `library/weddingpress-library.php` — library template remote.
- Tidak terlihat mekanisme cron/expiry/purge data di dalam plugin.

**Keterbatasan audit:** bundle JS/CSS dan isi penuh `assets/js/guest-form.js` tidak dibedah baris per baris; pencarian string menunjukkan tidak ada handler AJAX guestbook di bundle JS tersebut (submit kemungkinan native atau tertangani di file lain). Tidak ada pengujian runtime di WordPress.

---

## 3. Mekanisme yang ditemukan

### 3.1 Alur nama tamu (`?to=`)
- Generator (`elementor/generator-kit.php:547–576`) membuat URL undangan dengan format `get_home_url()/<slug>/?to=<nama>&kota=...&asal=...` dan pesan `api.whatsapp.com/send?text=...` di sisi klien.
- Nama tamu kemudian dibaca dari `$_GET['to']` di widget:
  - `elementor/fullscreen.php:852`
  - `elementor/wellcome.php:919`
  - `elementor/guest-book.php:595`
  - `addons/comment-kit/inc/wdp-functions.php:514`
  - dan `$_GET['id']` di `elementor/kirim-kit.php:153`.
- Tidak ada normalisasi/escape; nama tamu hanya hidup di query dan diteruskan ke HTML/atribut/JS.

### 3.2 Guestbook (`wp_options`)
- Form `post-guestbook-box` (`elementor/guest-book.php:589–623`) disubmit ke AJAX publik `wp_ajax_nopriv_guestbook_box_submit` (`plugin.php:79`), handler `guestbook_box_submit()` (`plugin.php:546–574`).
- Data (`guestbook-name`, `guestbook-message`, `confirm`) diappend ke array di option `post_guestbook_box_data<id>` (`plugin.php:551–559`), dengan `id` dari `$_POST['id']`.
- Render daftar guestbook (`elementor/guest-book.php:628–642`) memakai `htmlspecialchars` untuk `name`/`message` (plus `str_replace("\\","")`), tetapi **tidak** untuk `confirm`; `avatar` dari `$_POST['avatar']` direfleksikan mentah (`plugin.php:560–567`).

### 3.3 Comment Kit v1 & v2 (`wp_comments` + `wp_commentmeta`)
- Form ucapan/konfirmasi kehadiran memakai form komentar WordPress native; meta `konfirmasi` disimpan lewat hook `comment_post`:
  - v1: `addons/comment-kit/inc/wdp-functions.php:2641–2645`.
  - v2: `addons/comment-kit2/inc/cui-functions.php:1667–1689` (memakai `wp_filter_nohtml_kses`).
- v1 menampilkan meta `konfirmasi` tanpa escape di `addons/comment-kit/inc/wdp-functions.php:1009,1071`.
- Banyak endpoint `wp_ajax_nopriv_*`: ambil komentar, ambil teks, edit/hapus komentar, verifikasi video, rating. Lihat daftar hook v1 (`wdp-functions.php:727–729, 1165–1167, 1218–1220, 1266–1268, 1580–1582, 1941–1943`) dan v2 (`cui-functions.php:370–371, 595–596, 624–625, 649–650, 836–837, 1025–1026, 1692`).
- v2 menyimpan IP voter rating ke comment meta `cui-likes_IP` (`cui-functions.php:1038, 1093, 1179, 1194, 1207`).
- Ekspor CSV: v1 `wdp-functions.php:2651–2669` (hanya cek nonce `nonce_ajax_export`); v2 `cui-functions.php:1692–1700`.

### 3.4 Lisensi, updater, dan remote call
- `plugin.php:241–275` `check_license()` tidak memanggil server lisensi; membuat respons sukses hardcoded (`license: valid`, `expires: lifetime`, `customer_email: nulled@weddingpress.id`, `site_count: 9999`) `plugin.php:262`.
- `activate_license()`/`deactivate_license()` memanggil `WEDDINGPRESS_ELEMENTOR_STORE` dengan `sslverify => false` (`plugin.php:290, 314`).
- `plugin-updater.php:312, 354, 416` memakai `sslverify => false`; terdapat cek `current_user_can('update_plugins')` di sisi admin.
- `library/weddingpress-library.php:27, 33, 38` memanggil `weddingpress.co.id` (API info/template) dan thumbnail `garudanesia.com`.
- `plugin.php:761–780` menyisipkan widget pihak ketiga `https://cdn.productstash.io/js/widget.min.js?v=0.8` (dengan `workspace_id`) di footer beberapa halaman admin.
- WooCommerce addon: AJAX publik `wa-checkout` (`addons/woocommerce/woocommerce-setup.php:55–56`) dengan nonce yang dicetak di halaman publik (baris 106) dan diverifikasi baris 477.

---

## 4. Daftar temuan

Severity mengacu pada dampak terhadap situs WordPress yang memasang plugin ini apa adanya. Tidak ada temuan yang dieksploitasi secara nyata.

| ID | Severity | Temuan | Bukti (path:line) |
|---|---|---|---|
| C-01 | Critical | Reflected XSS tanpa autentikasi via `$_GET['to']` / `$_GET['id']` tanpa escape | `elementor/fullscreen.php:852`; `elementor/wellcome.php:919`; `elementor/guest-book.php:595`; `elementor/kirim-kit.php:153`; `addons/comment-kit/inc/wdp-functions.php:514` |
| C-02 | Critical | Stored XSS via `confirm` guestbook; refleksi `avatar` mentah dari POST | `plugin.php:555–567`; render stored `elementor/guest-book.php:637` |
| C-03 | Critical | Endpoint tulis guestbook publik tanpa nonce/cap/rate limit/sanitasi; key `wp_options` dikendalikan `$_POST['id']`; array tanpa batas | `plugin.php:79, 546–574` |
| C-04 | Critical | Stored XSS via comment meta `konfirmasi` (Comment Kit v1): disimpan mentah dari form komentar, ditampilkan tanpa escape | `addons/comment-kit/inc/wdp-functions.php:2641–2645, 1071` |
| C-05 | Critical | Lisensi palsu/termodifikasi (selalu valid/lifetime) + panggilan keluar `sslverify => false`; integritas build tidak terpercaya | `plugin.php:241–275` (`262`); `plugin.php:290, 314`; `plugin-updater.php:312, 354, 416` |
| H-01 | High | Bypass nonce CSRF di endpoint edit/hapus komentar: pengecekan dilewati bila `nonce` kosong | `addons/comment-kit/inc/wdp-functions.php:1181, 1234, 1290`; `addons/comment-kit2/inc/cui-functions.php:604, 633, 662` |
| H-02 | High | Export CSV komentar tanpa pemeriksaan capability (hanya nonce); nonce tercetak di halaman opsi admin | `addons/comment-kit/inc/wdp-functions.php:2651–2669`; `addons/comment-kit2/inc/cui-functions.php:1692–1700`; `addons/comment-kit/inc/wdp-options-page.php:698` |
| H-03 | High (privasi) | IP mentah (`REMOTE_ADDR`) disimpan permanen di comment meta untuk rating (`cui-likes_IP`), tanpa TTL/purge | `addons/comment-kit2/inc/cui-functions.php:1038, 1093, 1179, 1194, 1207` |
| H-04 | High | Script pihak ketiga (`cdn.productstash.io`) dijalankan di halaman admin WordPress | `plugin.php:761–780` |
| H-05 | Medium-High | Remote fetch ke host vendor + `sslverify => false`; thumbnail/template dari host eksternal | `library/weddingpress-library.php:27, 33, 38`; `weddingpress-elementor.php:33`; `plugin-updater.php:312, 354, 416` |
| M-01 | Medium | Guestbook menumpuk di `wp_options` (satu option per `id`), tanpa expiry/retensi/kuota; tidak terstruktur | `plugin.php:551, 559`; `elementor/guest-book.php:629–642` |
| M-02 | Medium | Ucapan & meta komentar (termasuk konfirmasi kehadiran dan IP voter) tersimpan di `wp_comments`/`wp_commentmeta` tanpa masa aktif/purge 60 hari | `addons/comment-kit/inc/wdp-functions.php:2645`; `addons/comment-kit2/inc/cui-functions.php:1093, 1677` |
| M-03 | Medium | Tidak ada token edit pelanggan; akses/editing bergantung pada form komentar WordPress dan nonce publik/halaman opsi | `plugin.php:546–574`; `addons/comment-kit2/inc/cui-functions.php:1025–1031` |
| L-01 | Low | Concatenation `comment_ID = ` tanpa placeholder di query SQL; pemanggil saat ini melakukan cast, jadi risiko tergantung pemanggil baru | `addons/comment-kit/inc/wdp-functions.php:1376` |
| L-02 | Low | AJAX WA checkout memakai nonce yang tercetak di halaman publik; tanpa rate limit yang terlihat; fitur di luar inti undangan | `addons/woocommerce/woocommerce-setup.php:55–56, 106, 477` |
| L-03 | Low | Generator memanggil `action.php` yang tidak terlihat di paket (kemungkinan dead request); pesan WA memuat teks era pandemi | `elementor/generator-kit.php:467, 536, 573` |
| I-01 | Info (positif) | Parameter ICS disanitasi/di-cast (`sanitize_text_field`, `intval`) | `elementor/ics.php:24–26` |
| I-02 | Info (positif) | Updater memeriksa capability `update_plugins` di konteks admin | `plugin-updater.php:135, 395` |
| I-03 | Info | Banyak endpoint publik memakai nonce (mis. rating CUI wajib nonce), tetapi nonce tersebut sifatnya publik sehingga bukan pengganti rate limit | `cui-functions.php:377, 1031`; `wdp-functions.php:1376` |

### 4.1 Catatan per temuan

**C-01 — Reflected XSS multi-titik.** `to` (dan `id` di `kirim-kit.php`) berasal dari query string yang bisa dikirim siapa pun lewat link WhatsApp/DM. Di fullscreen/wellcome/guest-book nilai masuk ke teks HTML; di `guest-book.php:595` masuk ke atribut `value`; di `wdp-functions.php:514` masuk ke atribut `value`; di `kirim-kit.php:153` masuk ke string JavaScript. Ini adalah kelas kerentanan paling langsung dari mekanisme personalisasi nama tamu plugin.

**C-02 — Stored XSS guestbook.** `guestbook_box_submit()` menyimpan `confirm` tanpa sanitasi ke `wp_options`, lalu halaman publik merender `$data['confirm']` tanpa escape (`guest-book.php:637`). `avatar` dari `$_POST['avatar']` direfleksikan langsung ke `<img src="...">` pada respons AJAX (`plugin.php:560–567`). Nama dan pesan memang memakai `htmlspecialchars`, tetapi `str_replace("\\","")` setelahnya bukan sanitasi yang memadai.

**C-03 — Endpoint tulis publik tanpa kontrol.** Handler `wp_ajax_nopriv_guestbook_box_submit` hanya memeriksa `guestbook-name` dan `guestbook-message` tidak kosong (`plugin.php:548–549`). Tidak ada nonce, tidak ada rate limit, tidak ada batas panjang/jumlah, tidak ada whitelist `id`. Setiap request menambah elemen array di option `post_guestbook_box_data{id}` yang di-serialisasi ulang ke DB → spam massal, pembengkakan `wp_options`, dan potensi penulisan option dengan nama lain lewat `id` (hanya prefixed `post_guestbook_box_data`).

**C-04 — Stored XSS Comment Kit v1.** Hook `comment_post` menyimpan `$_POST['konfirmasi']` apa adanya ke comment meta; saat daftar komentar dirender, nilai tersebut dicetak tanpa escape. Form komentar WordPress dapat diakses pengunjung bila komentar dibuka, dan admin melihat/moderasi komentar tersebut. Comment Kit v2 sudah memakai `wp_filter_nohtml_kses` (`cui-functions.php:1677`) dan menampilkan melalui pendekatan ikon/`sanitize_title_with_dashes`, sehingga tidak menunjukkan jalur stored XSS yang sama untuk `konfirmasi`; namun pengecekan nonce v2 tetap bermasalah (H-01).

**C-05 / H-05 — Integritas & supply chain.** `check_license()` tidak melakukan verifikasi remote; ia mengembalikan status sukses lifetime untuk lisensi apa pun dan mencantumkan email `nulled@weddingpress.id`. Ini indikasi build dimodifikasi. `sslverify => false` mematikan verifikasi TLS pada request berisi parameter lisensi/updater. Ditambah script `cdn.productstash.io` di admin, risiko supply chain tidak dapat diterima untuk ekosistem KalaWeb.

**H-01 — Nonce bypass.** Pola `if (!empty($nonce) && !wp_verify_nonce(...))` berarti request tanpa parameter `nonce` lolos pemeriksaan. Endpoint `delete_comment_*`/`edit_comment_*` tetap memanggil `user_can_moderate_WDP`/`user_can_moderate_CUI` (cek login + capability/pemilik) sehingga bukan eskalasi tanpa autentikasi, tetapi menjadi CSRF bagi pengguna yang berhak (termasuk admin) dan memperlemah lapisan CSRF. Endpoint `get_comment*`/`verificar_video*` yang nopriv juga perlu ditinjau untuk dampak penyalahgunaan.

**H-02 — Export CSV.** Kedua addon mengekspor data komentar (termasuk nama, email/URL, konfirmasi, dsb. sesuai isi CSV) hanya dengan `wp_verify_nonce` tanpa `current_user_can`. Bila nonce dapat diperoleh pengguna login berprivilese rendah (mis. dari halaman opsi yang terekspos atau referer), data komentar dapat diekspor.

**M-01 / M-02 — Retensi & struktur data.** Guestbook lama tidak punya batas umur; komentar undangan mengikuti tabel komentar WordPress tanpa masa aktif. Tidak ada cron/hook pembersihan di plugin. Ini bertentangan langsung dengan keputusan Kala: data + foto dihapus permanen 60 hari setelah acara, RSVP terstruktur, hard delete oleh pelanggan, dan tombstone minimal.

---

## 5. Perbandingan dengan PRD Undangan Digital Kala v1.1

| Aspek | WeddingPress v3.0.10 | PRD Kala v1.1 | Penilaian |
|---|---|---|---|
| URL nama tamu | Query `?to=` (masuk log/referer, dibaca mentah) | Segmen path `/undangan/<slug-customer>/<nama-tamu>` (tidak disimpan; dinormalisasi & di-escape) | Hindari mekanisme query-nya; Kala tetap pakai path + output escaping ketat |
| Halaman publik | Widget Elementor di WordPress | Astro SSR on-demand + Worker, `InvitationLayout` terpisah, `noindex` | Tidak ada kesamaan stack; jangan adopsi kode |
| Ucapan/RSVP | Form komentar WP / `wp_options`; `confirm` disimpan sebagai teks bebas | Tabel `invitation-rsvps` + `consent_at`; persetujuan privasi wajib; rate limit; hard delete | Hindari; Kala pakai data terstruktur + persetujuan |
| Retensi | Tidak ada expiry/purge | `purge_at = event_date + 60 hari`, draft 30 hari, tombstone `{customer_slug, purged_at}`, backup/log ≤30 hari | Hindari; Kala wajib purge |
| Token edit | Tidak ada link edit pelanggan; mengandalkan form komentar & nonce | Token acak di fragmen `/undangan/edit#<token>`, disimpan hash, dikirim via header/body, tampil sekali | Adopsi konsep editor mandiri (tanpa meniru implementasi) |
| Admin & akses | Capability WordPress `moderate_comments`/`update_plugins`; export tanpa cap | Role khusus `superadmin`/`operator` di Payload + access control per collection | Hindari pola akses longgar |
| Keamanan output | Banyak output tanpa escape; XSS reflected & stored | Escape semua output; dilarang `set:html` untuk input | Hindari seluruh pola plugin |
| Endpoint publik | Banyak `wp_ajax_nopriv_*`, sebagian nonce bisa dilewati | API same-origin tervalidasi, rate limit, Turnstile/honeypot, otorisasi token | Hindari |
| Pihak ketiga | `cdn.productstash.io`, `garudanesia.com`, `weddingpress.co.id` | Tanpa tracker/pihak ketiga di halaman undangan/editor; CSP ketat | Hindari |
| Lisensi/integritas | Build terindikasi nulled, lisensi hardcoded, `sslverify=false` | Hanya dependensi resmi yang sudah ada di KalaWeb | Hindari total |
| Generator link tamu | Input nama → link `?to=` + salin | Input nama → link `/undangan/<slug>/<tamu>` + salin; nama tidak disimpan | **Adopsi konsep** (bukan kode) |
| Form gabungan | Kehadiran + ucapan dalam satu form | RSVP: nama, hadir/tidak, ucapan, persetujuan | **Adopsi konsep** |
| Pesan siap bagikan WA | Template pesan WA di `generator-kit.php` | Bisa disediakan template teks WA di editor (final di Fase 3/4) | **Adopsi konsep**, tulis ulang teks & kode |

**Konsep yang layak diadaptasi (ditulis ulang dari nol di KalaWeb):**
1. Input nama tamu di editor yang langsung menghasilkan link personal + tombol salin, tanpa menyimpan nama tamu.
2. Satu form RSVP menggabungkan konfirmasi kehadiran dan ucapan.
3. Teks siap-bagikan WhatsApp (versi Kala, bahasa Indonesia, tanpa frasa usang).

**Yang harus dihindari:**
- Semua pola XSS (query `?to=` mentah, output tanpa escape, atribut/JS tanpa encoding).
- Endpoint `nopriv` tanpa nonce/rate limit; nonce yang bisa dilewati dengan nilai kosong.
- Penyimpanan guestbook di `wp_options` atau komentar di `wp_comments` tanpa retensi.
- Script/widget pihak ketiga di halaman admin atau publik.
- Build plugin yang lisensinya dimodifikasi, `sslverify => false`, dan fetch aset dari host vendor.
- Export data tanpa capability check; penyimpanan IP mentah permanen.

---

## 6. Rekomendasi

1. **Jangan memasang, menyalin, atau mengintegrasikan plugin ini** ke KalaWeb. Tidak ada kode/lisensi plugin yang boleh disalin ke repo KalaWeb.
2. **Jika plugin ini ternyata sudah terpasang di lingkungan WordPress mana pun** (di luar cakupan repo KalaWeb): lepaskan/quarantine, ganti lisensi dengan versi resmi bila diperlukan, bersihkan `wp_options` `post_guestbook_box_data*`, audit komentar dengan meta `konfirmasi` dan `cui-likes_IP`, serta periksa akun admin. Ini tidak dilakukan dalam audit read-only ini.
3. **Di KalaWeb**, pastikan kontrol berikut masuk ke rencana implementasi (sudah tercakup PRD v1.1):
   - Escape ketat untuk nama tamu dari URL, semua field undangan, dan RSVP; tanpa `set:html`.
   - API same-origin dengan rate limit, validasi ketat, dan token/hash untuk editor.
   - Retensi otomatis: draft 30 hari, published `purge_at`, tombstone minimal, hapus semua varian media + cache.
   - Role admin `superadmin`/`operator`; CORS/CSP ketat; tanpa tracker/script pihak ketiga di halaman undangan/editor.
   - Log tanpa token/RSVP; rotasi log & backup ≤30 hari.
4. **Jadikan laporan ini checklist negatif** pada code review dan pengujian adversarial Fase 5 KalaWeb (lihat PRD §15).

---

## 7. Referensi file yang diaudit (path relatif terhadap root plugin)

- `weddingpress-elementor.php`, `plugin.php`, `plugin-updater.php`
- `elementor/fullscreen.php`, `elementor/wellcome.php`, `elementor/guest-book.php`, `elementor/kirim-kit.php`, `elementor/generator-kit.php`, `elementor/ics.php`
- `addons/comment-kit/inc/wdp-functions.php`, `addons/comment-kit/inc/wdp-options-page.php`
- `addons/comment-kit2/inc/cui-functions.php`
- `addons/woocommerce/woocommerce-setup.php`
- `addons/elementor-widget-manager/build/admin.js` (inventaris ukuran; tidak diaudit penuh)
- `library/weddingpress-library.php`
- `assets/js/guest-form.js`, `assets/js/wdp-swiper.js` (inventaris; tidak diaudit penuh)

Dokumen PRD Kala yang menjadi pembanding: `docs/plans/PRD_UNDANGAN_DIGITAL_KALA_2026-12-27.md`.
