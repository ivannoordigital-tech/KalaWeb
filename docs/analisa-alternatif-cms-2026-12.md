# Analisa Alternatif CMS untuk KalaWeb

**Tanggal:** 10 Desember 2026
**Ruang lingkup:** `apps/cms` (Payload 3.91 + Next.js 15), `apps/web-kala` (Astro 5 static + Cloudflare Pages), `apps/automation` (MCP/agent), infrastruktur VPS + R2.
**Pertanyaan yang dijawab:** apakah Payload perlu diganti dengan Webstudio, WordPress Headless, GrapesJS, TinaCMS, Strapi, Puck, atau Directus — dan mana yang paling sesuai dengan kebutuhan Kala?

---

## 0. Ringkasan (TL;DR)

1. **Keluhan Anda valid, tetapi penyebabnya bukan Payload.** Payload memang "framework", bukan "produk". Yang hilang di KalaWeb bukan mesin CMS, melainkan **lapisan produk di atasnya**: template, preset, guardrail, panduan di dalam admin, dan tes kontrak CMS → website.
2. **Dari 8 opsi, tidak ada satu pun yang memberi "WordPress plug-and-play" sambil mempertahankan arsitektur Anda** (Astro static, multi-site, Meta/tracking, SEO engine, MCP). Semua opsi menukar satu jenis pekerjaan dengan jenis pekerjaan lain.
3. **Skor terbobot tertinggi: Payload + "Kala CMS Kit"** (3,85/5), disusul **Payload apa adanya** (3,53/5) dan **Headless WordPress** (3,33/5). Migrasi ke CMS lain berbiaya 35–80 dev-day dan **mengulang kelas bug yang sama** di lapisan integrasi baru.
4. **Rekomendasi:** pertahankan Payload sebagai inti konten, lalu habiskan 15–25 dev-day untuk membangun **Kala CMS Kit** (template + preset blok + validasi + preview + tes kontrak + panduan in-app). Ini adalah "framework sederhana" yang Anda maksud, dan hasilnya bisa disamakan dengan WordPress untuk 90% tugas harian.
5. **Safety valve:** jika dalam 30 hari target "bidan bisa terbit tanpa developer" tidak tercapai, jalankan **Opsi Hybrid**: WordPress **hanya untuk blog/artikel**, sisanya tetap Astro. Jangan langsung migrasi total.

---

## 1. Diagnosis: apa yang sebenarnya terasa "manual"

### 1.1 "Plug and play" itu terdiri dari 9 komponen

WordPress terasa mudah bukan karena satu fitur, tetapi karena 9 hal ini sudah jadi:

| # | Komponen plug-and-play | WordPress | KalaWeb sekarang |
|---|---|---|---|
| 1 | Instalasi & provisioning | Upload → jalan | VPS, Postgres, env, migrasi, R2, deploy hook (±1–2 hari) |
| 2 | Ubah model konten tanpa deploy | Klik di admin | Edit TypeScript + migrasi + deploy |
| 3 | Editor visual yang mengenal blok | Gutenberg | Builder custom (ada, tapi bug & jargon) |
| 4 | Preview = hasil akhir | Tombol Preview | Ada, tapi token/401, iframe, badge "versi tersimpan" |
| 5 | Media library (folder, crop, alt, optimasi) | Bawaan + plugin | Ada; folder/crop/optimasi frontend belum |
| 6 | Draft, revisi, jadwal, review | Bawaan | **Sudah ada** (`drafts`, `autosave`, `schedulePublish`, reviewer medis) |
| 7 | Role & izin | Bawaan | **Sudah ada** (7 role), pernah ada celah eskalasi |
| 8 | Rilis otomatis & rollback | Update 1 klik | Deploy hook + debounce + status; rollback belum 1 klik |
| 9 | Ekosistem: tema, plugin, tutorial | Raksasa | Tidak ada (dokumen internal ada, tapi tidak in-app) |

**Artinya: 6 dari 9 sudah ada atau sebagian ada.** Yang benar-benar hilang adalah **#1, #2, #3, #4, #5, #9** — dan semuanya bisa ditambal **tanpa mengganti CMS**.

### 1.2 Bukti dari repo ini

| Metrik | Nilai | Implikasi |
|---|---:|---|
| Koleksi + global | 18 | Model konten sudah lengkap dan spesifik |
| Tipe blok di registry | 32 | Design system sudah jadi aset |
| Komponen blok Astro | 30 renderer (+1 dispatcher) | Renderer sudah ada |
| Kode admin kustom | ±250 KB (builder ±170 KB) | Beban perawatan terbesar ada di sini, bukan di Payload |
| Migrasi DB | 13 file (±740 KB generated) | Perubahan schema memang mahal |
| Skor audit fungsional | 5/10 | Masalah utama: integrasi, bukan fitur |
| Skor audit preview | 3/10 | Titik paling menyakitkan bagi operator |
| Skor audit UI/UX | 6,5/10 | "Hampir enak", kurang guardrail |
| P0 audit | 8 item | Sebagian sudah diperbaiki (blog kini membaca CMS + fallback) |

### 1.3 Pola bug yang berulang

Dari `docs/audit-admin-cms-2026-11.md`, hampir semua P0/P1 adalah **bug jahitan (glue)**, bukan bug CMS:

- artikel tersimpan tetapi tidak tayang → **kontrak query/`_status`**
- gambar 404 → **kontrak URL media lintas domain**
- dua sistem landing page saling menimpa → **duplikasi sumber kebenaran**
- preview tidak sama dengan publish → **kontrak render**
- konten dinonaktifkan tidak memicu deploy → **kontrak event**
- harga basi → **kontrak normalisasi data**

**Kesimpulan diagnosis:** mengganti CMS tidak menghapus bug ini. Bug ini akan lahir ulang di Strapi, Directus, atau WordPress Headless, karena semuanya tetap harus menjahit "konten → Astro". Yang benar-benar dibutuhkan adalah **kontrak + guardrail yang dieksekusi otomatis**.

---

## 2. Kebutuhan KalaWeb (dasar penilaian)

| # | Kebutuhan | Bobot | Alasan |
|---|---|---:|---|
| K1 | Bidan/admin non-teknis bisa terbit sendiri | 20% | Tujuan operasional utama |
| K2 | Landing page iklan yang bisa disusun visual | 15% | Kanal akuisisi utama |
| K3 | Artikel medis: SEO, review, jadwal, disclaimer | 15% | Kanal organik + kepatuhan |
| K4 | Cocok dengan Astro static + Cloudflare Pages | 10% | Performa & biaya hosting |
| K5 | Multi-site (main + ads) satu admin | 10% | Rencana Des 2026 sudah jalan |
| K6 | Biaya migrasi dari kondisi sekarang (5 = termurah) | 15% | 6 bulan kerja & go-live tertunda |
| K7 | Beban operasional harian (5 = paling ringan) | 10% | Tim kecil, tidak ada DevOps |
| K8 | Kesiapan otomasi/AI (MCP, API, audit) | 5% | RFC otomasi & agent sudah ada |

Bobot ini yang dipakai di Bagian 5. Jika prioritas Anda berbeda (mis. "operasional paling mudah, apa pun biayanya"), hasilnya bisa berubah — lihat Bagian 7.

---

## 3. Profil setiap opsi

> Catatan: fakta versi/fitur mengacu pada dokumentasi & ulasan publik 2026. Harga dan limit bisa berubah; verifikasi sebelum komitmen.

### 3.1 Payload CMS (kondisi sekarang)

- **Kategori:** framework CMS code-first, menempel di Next.js. MIT.
- **Kekuatan:** schema & tipe dalam repo, Local API, akses kontrol granular, drafts/autosave/schedulePublish, Lexical, multi-DB, MCP/REST/GraphQL, tidak ada vendor lock-in.
- **Kelemahan:** semua "produk" harus dibangun sendiri; schema berubah = deploy; admin generik; tidak ada tema/plugin ekosistem.
- **Catatan 2026:** Payload 4 masih beta (rilis 3.x tetap stabil). Figma mengakuisisi tim Payload (2025), lisensi tetap MIT.
- **Cocok jika:** Anda punya developer dan model konten yang relatif tetap. **Itu deskripsi KalaWeb.**

### 3.2 Payload + Puck + Kala CMS Kit (usulan)

- **Kategori:** Payload tetap inti; **Puck** (MIT, React) menggantikan builder kustom; **Kit** menambahkan template, preset, validasi, tes.
- **Kekuatan:** menghapus ±170 KB kode builder yang harus dirawat; Puck punya drag-and-drop, inline edit, viewport, riwayat, i18n UI (dictionary), plugin rail; ada plugin komunitas `delmaredigital/payload-puck`; 32 blok Astro tetap dipakai.
- **Kelemahan:** perlu PoC kompatibilitas (Puck 0.24 vs Payload 3.91); data builder lama perlu migrasi; Puck bukan CMS (auth, media, workflow tetap Payload).
- **Cocok jika:** ingin "WordPress-like builder" tanpa pindah ekosistem.

### 3.3 Strapi 5

- **Kategori:** headless CMS mandiri (Node). MIT (core).
- **Kekuatan:** Content-Type Builder **di UI** (tidak perlu deploy untuk ubah model), Dynamic Zones + Blocks editor bawaan, content history, live preview, **MCP server bawaan**, ekosistem plugin terbesar di kelasnya, admin lebih "produk".
- **Kelemahan:** tidak ada multi-site native (perlu plugin/kustom); tidak ada page builder visual sungguhan (Dynamic Zone = susun blok, bukan kanvas); tetap butuh pemetaan blok → Astro; dua service untuk dihosting/di-backup; lisensi enterprise untuk fitur tertentu.
- **Cocok jika:** prioritasnya admin rapi + model konten bisa diubah marketing, dan tidak butuh builder kanvas.

### 3.4 Directus 12

- **Kategori:** data platform di atas SQL yang sudah ada, bukan CMS halaman.
- **Kekuatan:** admin paling nyaman (drag-drop field, filter, insight), REST/GraphQL/WebSocket, **Flows** (otomasi tanpa kode), MCP native, izin granular per field.
- **Kelemahan:** **tidak punya page builder sama sekali** — untuk landing page Anda harus membangun lapisan sendiri; lisensi source-available (MSCL, gratis untuk <$5M revenue & <50 karyawan; tier Core dibatasi 3 user/25 koleksi); fokusnya data, bukan editorial/SEO.
- **Cocok jika:** Anda sudah punya DB relasional dan ingin admin di atasnya. **Bukan kasus KalaWeb** (butuh page builder + multi-site).

### 3.5 Headless WordPress + Gutenberg/ACF

- **Kategori:** WordPress sebagai editor, Astro sebagai frontend.
- **Kekuatan:** **pengalaman editorial terbaik** (Gutenberg, revisi, jadwal, role, media library, plugin SEO seperti Yoast/Rank Math, ACF untuk field), semua orang sudah tahu; REST API bawaan, WPGraphQL 2.x untuk query presisi; Astro punya panduan resmi + loader Content Layer.
- **Kelemahan (besar untuk kasus ini):**
  - **Plugin yang mencetak HTML mati** (page builder Elementor/Divi, form, slider, shortcode). Setiap blok Gutenberg harus dipetakan ke komponen Astro — 32 blok Anda = kerja ulang.
  - **Preview sulit**: static site tidak punya server untuk render draft; butuh route SSR + Application Password + draft mode.
  - **Dua sistem operasional**: PHP + plugin update + keamanan + backup, ditambah build pipeline JS.
  - **Multi-site** ada di WP, tetapi memetakan ke build per domain tetap kustom.
  - **Kehilangan aset KalaWeb**: multi-site switcher, SEO engine, MCP tools, deploy status, validasi HTML.
- **Cocok jika:** tim editorial besar, banyak penulis non-teknis, dan Anda rela membayar dengan kompleksitas dua runtime.

### 3.6 Webstudio

- **Kategori:** visual builder open source (AGPL) + **Content Engine** berbasis file (MDX/JSON) — bukan CMS database.
- **Kekuatan:** kanvas visual terbaik di daftar ini, CSS penuh, export static/dynamic, self-host, MCP untuk agent; Content Engine cukup untuk blog ratusan artikel tanpa database.
- **Kelemahan:** **bukan pengganti CMS** — tidak ada workflow editorial, scheduled publish, multi-site, relasi kompleks, atau pencarian; batas ±1.000 dokumen / 500 KiB metadata; untuk memakainya Anda **meninggalkan Astro** (atau menjadikannya sebagai builder di depan Astro, yang menambah lapisan, bukan mengurangi).
- **Cocok jika:** situs marketing 5–50 halaman, satu domain, tanpa kebutuhan workflow. **Bukan KalaWeb.**

### 3.7 TinaCMS

- **Kategori:** CMS Git-based dengan visual editing (klik teks di halaman).
- **Kekuatan:** editor klik-langsung yang menyenangkan; konten = Markdown/JSON di repo; schema TypeScript; bagus untuk Astro/Next.
- **Kelemahan:** produksi butuh **TinaCloud** (±$29/bln untuk 3 user) atau self-host yang kehilangan search, media Git, branch switching; model Git tidak cocok untuk 18 koleksi relasional + multi-site + jadwal terbit; setiap simpan = commit/rebuild; preview produksi butuh SSR adapter.
- **Cocok jika:** blog/dokumentasi kecil, konten di Git, 1–3 editor. **Bukan KalaWeb.**

### 3.8 GrapesJS

- **Kategori:** **engine** page builder (BSD-3), bukan CMS.
- **Kekuatan:** kanvas HTML/CSS penuh, style manager, device manager, plugin API; cocok untuk output HTML/CSS portabel.
- **Kelemahan:** tidak punya CMS, auth, media, publish, versi, hosting; UI default tidak layak produksi; bundle ±295 KB gzip; React wrapper bukan "pernikahan" (Anda melawan arsitekturnya); output HTML/CSS **bertabrakan** dengan komponen Astro + design token + JSON-LD.
- **Cocok jika:** Anda menjual page builder, atau butuh editor HTML bebas untuk halaman statis. **Untuk KalaWeb ini menambah pekerjaan, bukan mengurangi.**

### 3.9 Kandidat lain yang tidak ada di daftar Anda

| Opsi | Kenapa relevan | Kenapa tidak dipilih |
|---|---|---|
| **Sanity** | Editor real-time terbaik, Portable Text, live preview, hosted | Vendor + harga; blok tetap harus dirender manual; multi-site = dataset/project |
| **Keystatic** | Git-based, Astro-native, tanpa server | Sama seperti Tina: tidak cocok untuk 18 koleksi relasional + workflow |
| **Craft CMS / Statamic** | UX admin matang, field & matrix block kuat | PHP/Laravel; tetap butuh pemetaan blok; dua runtime |
| **Silex** | Builder open source berbasis GrapesJS | Sama: engine, butuh CMS terpisah |

---

## 4. Matriks perbandingan fitur

Legenda: ✅ bawaan/kuat · 🟡 bisa dengan kerja tambahan · ❌ tidak ada / harus bangun

| Kebutuhan | Payload sekarang | Payload + Kit | Strapi 5 | Directus 12 | WP Headless | Webstudio | TinaCMS | GrapesJS (+CMS) |
|---|---|---|---|---|---|---|---|---|
| Admin ramah non-teknis | 🟡 | ✅ | ✅ | ✅ | ✅✅ | ✅ | 🟡 | 🟡 |
| Ubah model konten tanpa deploy | ❌ | ❌ | ✅ | ✅ | ✅ | 🟡 | 🟡 | ❌ |
| Page builder visual | 🟡 | ✅ | 🟡 | ❌ | 🟡 | ✅✅ | ✅ | ✅ |
| Artikel + review + jadwal | ✅ | ✅ | ✅ | 🟡 | ✅✅ | ❌ | 🟡 | ❌ |
| Preview = hasil akhir | 🟡 | ✅ | ✅ | 🟡 | 🟡 | ✅ | ✅ | 🟡 |
| Media library matang | 🟡 | ✅ | ✅ | ✅ | ✅✅ | 🟡 | 🟡 | 🟡 |
| Multi-site 1 admin | ✅ | ✅ | ❌ | 🟡 | 🟡 | ❌ | ❌ | ❌ |
| Astro static + Cloudflare | ✅ | ✅ | ✅ | ✅ | 🟡 | ❌ | 🟡 | 🟡 |
| SEO engine + JSON-LD custom | ✅ | ✅ | 🟡 | 🟡 | 🟡 | 🟡 | 🟡 | ❌ |
| Tracking/Meta per site | ✅ | ✅ | 🟡 | 🟡 | 🟡 | 🟡 | ❌ | ❌ |
| MCP/agent readiness | ✅ | ✅ | ✅ | ✅ | 🟡 | 🟡 | ❌ | ❌ |
| Ekosistem tema/plugin/tutorial | ❌ | 🟡 | 🟡 | 🟡 | ✅✅ | 🟡 | 🟡 | 🟡 |
| Tanpa vendor lock-in | ✅ | ✅ | ✅ | 🟡 | ✅ | ✅ | 🟡 | ✅ |

---

## 5. Skor berbobot

Skala 1–5 (5 terbaik). Untuk K6 & K7, 5 = paling murah/ringan.

| Kriteria (bobot) | A. Payload sekarang | B. Payload + Kit | C. Strapi 5 | D. Directus 12 | E. WP Headless | F. Webstudio | G. TinaCMS | H. GrapesJS |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| K1 Non-teknis (20) | 2,5 | **4,0** | 4,0 | 4,5 | **5,0** | 4,5 | 3,5 | 3,0 |
| K2 Page builder (15) | 3,5 | **4,5** | 2,5 | 1,5 | 3,0 | **5,0** | 4,0 | 4,5 |
| K3 Artikel/SEO (15) | 3,0 | 3,5 | 4,0 | 3,5 | **5,0** | 2,5 | 3,0 | 1,0 |
| K4 Astro/CF (10) | **4,0** | **4,0** | **4,0** | **4,0** | 3,0 | 1,0 | 3,0 | 2,5 |
| K5 Multi-site (10) | **4,0** | **4,0** | 1,5 | 2,0 | **4,0** | 1,0 | 1,0 | 2,0 |
| K6 Biaya migrasi (15) | **5,0** | 3,5 | 1,5 | 1,5 | 1,0 | 0,5 | 1,5 | 2,0 |
| K7 Operasional (10) | 3,0 | 3,0 | 3,0 | 3,0 | 1,5 | **4,0** | 2,5 | 3,0 |
| K8 Otomasi/AI (5) | **4,0** | **4,5** | 4,0 | 4,0 | 2,5 | 3,5 | 2,0 | 2,0 |
| **Total /100** | **352,5** | **385,0** | **305,0** | **297,5** | **332,5** | **287,5** | **272,5** | **257,5** |
| **Skor /5** | **3,53** | **3,85** | **3,05** | **2,98** | **3,33** | **2,88** | **2,73** | **2,58** |

### Biaya & risiko (estimasi)

| Opsi | Waktu sampai terbit lagi | Dev-day | Operasional | Lock-in | Catatan risiko |
|---|---|---:|---|---|---|
| A. Payload sekarang | — | 0 | VPS + PG + R2 | Rendah | Bug glue berulang, kepercayaan operator turun |
| **B. Payload + Kit** | 1–2 minggu | **15–25** | sama | Rendah | Bisa gagal jika Kit tidak dipakai disiplin |
| C. Strapi 5 | 4–8 minggu | 45–70 | 1 service baru + PG | Rendah | Multi-site & builder harus dibangun |
| D. Directus 12 | 6–10 minggu | 55–80 | 1 service + lisensi | Sedang | Tidak ada page builder; biaya lisensi di atas ambang |
| E. WP Headless | 5–9 minggu | 35–55 | PHP + plugin + JS | Rendah | Preview & plugin HTML; dua sistem |
| F. Webstudio | 6–10 minggu | 35–60 | Cloud/self-host | Sedang | Tinggalkan Astro; multi-site hilang |
| G. TinaCMS | 6–10 minggu | 45–70 | TinaCloud/self-host | Sedang | Model Git vs data relasional |
| H. GrapesJS | 5–8 minggu | 35–55 | sama + builder | Rendah | Hanya mengganti builder, CMS tetap |

---

## 6. Analisa per opsi terhadap KalaWeb

### A. Payload apa adanya — "mesin bagus, produk belum jadi"

Semua P0 yang membuat Anda frustrasi berasal dari tiga hal yang bisa diperbaiki tanpa ganti CMS:

1. **Tidak ada kontrak** antara CMS dan Astro (query, URL media, status, render blok).
2. **Tidak ada template/preset** — operator dihadapkan pada 32 blok mentah dan 18 koleksi.
3. **Preview tidak dipercaya** — dan begitu preview tidak dipercaya, semua bug terasa lebih besar.

Payload sudah menyediakan drafts, autosave, schedulePublish, versions, access control, live preview, dan i18n. Yang belum dipakai optimal: **versions UI, live preview resmi, preset/template, dan validasi publish yang memandu**.

**Verdict:** jangan diganti dulu. Perbaiki tiga hal di atas.

### B. Payload + Puck + Kala CMS Kit — "WordPress-nya Kala"

Ini satu-satunya opsi yang **menambah** tanpa **membuang**:

- 32 blok Astro tetap dipakai (tidak ada penulisan ulang renderer).
- 18 koleksi, multi-site, SEO engine, MCP, deploy hook tetap jalan.
- Builder kustom ±170 KB bisa dipensiunkan bertahap; Puck memberi kanvas, inline edit, viewport, riwayat, dan UI berbahasa Indonesia via dictionary.
- Kit mengubah "pengetahuan di kepala developer" menjadi **kode yang menegakkan aturan**.

Yang perlu dibuktikan lewat PoC 2–3 hari:

1. `payload-puck` kompatibel dengan Payload 3.91 + Next 15.
2. Data blok lama bisa dimigrasikan (atau dual-render selama transisi).
3. Preview iframe bisa membawa token (masalah 401 yang sekarang dihindari).

Jika PoC gagal, **Kit tetap jalan** tanpa Puck (pakai builder yang ada, diperbaiki).

**Verdict:** pilihan utama.

### C. Strapi 5 — admin lebih "produk", tetapi kehilangan multi-site & builder

Strapi unggul di satu hal yang Anda keluhkan: **model konten bisa diubah dari UI**. Admin-nya juga lebih rapi dan punya MCP bawaan. Tetapi:

- **Dynamic Zone bukan page builder.** Anda tetap menyusun blok, tanpa kanvas/preview visual.
- **Multi-site tidak native** — harus plugin/kustom, dan Anda baru saja menyelesaikan multi-site di Payload.
- 32 tipe blok + 30 renderer + SEO engine + MCP tools = **ditulis ulang**.
- Dua service (CMS + DB) tetap harus dioperasikan; Strapi 4 EOL April 2026 menandakan ritme upgrade besar.

**Verdict:** layak jika suatu hari Anda ingin marketing bisa menambah field sendiri. Bukan sekarang.

### D. Directus 12 — admin terbaik, tetapi bukan untuk halaman

Directus adalah admin terbaik untuk **data terstruktur** (layanan, harga, area, bidan). Tetapi untuk landing page ads, Directus tidak punya apa pun — Anda akan membangun builder dari nol di atasnya. Lisensi source-available menambah urusan legal/ambang pendapatan.

**Verdict:** cocok untuk perusahaan yang sudah punya DB dan tim data. Bukan KalaWeb.

### E. Headless WordPress — pengalaman editor terbaik, biaya integrasi tertinggi

Ini opsi yang paling "plug and play" untuk **penulis**, dan saya paham kenapa Anda tertarik. Tetapi headless membuang justru bagian yang membuat WordPress mudah:

- Tema & page builder tidak dipakai.
- Plugin yang mencetak HTML (form, SEO, slider) tidak berfungsi.
- Setiap blok Gutenberg harus dipetakan ke Astro — pekerjaan yang sama dengan 32 blok Anda, tetapi kali ini di dua bahasa (PHP + Astro).
- Preview draft di static site butuh route SSR + Application Password.
- Anda menambah **satu sistem lagi** untuk di-update, di-backup, dan diamankan.

Jika tetap ingin WordPress, ada dua bentuk yang lebih jujur:

1. **WordPress penuh** (bukan headless) dengan block theme → benar-benar plug-and-play, tetapi Anda meninggalkan Astro, kecepatan, tracking custom, dan otomasi.
2. **Hybrid**: WordPress **hanya untuk blog** di `/blog`, sisanya Astro → biaya paling kecil, tetapi dua editor dan dua sumber kebenaran.

**Verdict:** pilihan yang benar **hanya jika** prioritas #1 adalah "editor familiar, plugin banyak, tidak peduli dua runtime". Untuk KalaWeb, itu berarti membongkar aset yang sudah bekerja.

### F. Webstudio — builder hebat, bukan CMS

Webstudio akan memberi kanvas yang menyenangkan, tetapi:

- Content Engine-nya berbasis file dengan batas (±1.000 dokumen, 500 KiB metadata) dan **tanpa workflow editorial, jadwal, multi-site, relasi**.
- Untuk memakainya, Anda **mengganti Astro** (kehilangan 31 komponen, JSON-LD, tracker, build per site) atau menambah lapisan di depan Astro (menambah, bukan mengurangi).
- Tidak ada role/izin granular untuk bidan, admin, SEO, automation.

**Verdict:** bagus untuk situs marketing kecil. Tidak cocok untuk platform konten Kala.

### G. TinaCMS — visual editing yang manis, model data yang salah

Tina unggul di "klik teks di halaman lalu edit". Tetapi konten disimpan di Git, dan setiap simpan menjadi commit/rebuild. Untuk 18 koleksi relasional, multi-site, jadwal terbit, dan review medis, model ini akan cepat terasa sempit. Produksi pun butuh TinaCloud (±$29/bln 3 user) atau self-host yang kehilangan search, media Git, dan branch switching.

**Verdict:** bukan untuk KalaWeb.

### H. GrapesJS — engine, bukan solusi

GrapesJS adalah **bahan bangunan** page builder. Ia tidak punya CMS, auth, media, publish, versi. Output-nya HTML/CSS bebas, yang bertabrakan dengan komponen Astro, design token, dan JSON-LD. Jika dipasang di depan Payload, Anda menambah satu lapisan besar untuk menggantikan builder yang sudah ada.

**Verdict:** hanya jika Anda ingin menjual page builder. Bukan untuk KalaWeb.

---

## 7. Tiga skenario keputusan

### Skenario 1 — "Produkkan yang ada" (rekomendasi)

**Cocok jika:** Anda ingin go-live cepat, mempertahankan Astro/multi-site/otomasi, dan bersedia berinvestasi 2–4 minggu untuk UX + guardrail.

- Tetap: Payload, Astro, Cloudflare, R2, MCP.
- Tambah: Kala CMS Kit (template, preset, validasi, preview, tes).
- Opsional: Puck menggantikan builder kustom setelah PoC.
- Hasil: 90% "rasa WordPress" untuk tugas harian, tanpa kehilangan arsitektur.

### Skenario 2 — "Hybrid WordPress untuk blog"

**Cocok jika:** tekanan utama adalah bidan harus bisa menulis artikel **minggu ini**, dan Anda belum percaya pada CMS.

- WordPress self-hosted hanya untuk artikel (`/blog`), di belakang Cloudflare.
- Astro tetap untuk beranda, layanan, area, landing ads.
- Sinkronisasi: REST/WPGraphQL saat build + deploy hook dari WP.
- Biaya: 1–2 minggu setup, tetapi dua sistem selamanya.
- Risiko: dua sumber kebenaran, dua editor, dua backup, dan preview lintas sistem.

Gunakan sebagai **fallback**, bukan tujuan akhir.

### Skenario 3 — "Ganti total ke WordPress"

**Cocok jika:** keputusan strategisnya adalah "tidak mau punya kode kustom lagi", dan Anda menerima kehilangan Astro + otomasi.

- WordPress penuh + block theme + plugin SEO/form/redirect.
- Biaya: 30–50 dev-day untuk membangun ulang desain & 32 blok.
- Kehilangan: kecepatan, multi-site build, tracking per site, MCP, SEO engine.
- Tidak disarankan untuk kondisi sekarang.

---

## 8. Rekomendasi

**Jalankan Skenario 1.** Urutannya:

1. **Bekukan fitur baru 2 minggu.** Fokus ke kepercayaan: preview, publish, deploy, media.
2. **Bangun Kala CMS Kit** (Bagian 9) — ini "framework sederhana" yang Anda cari.
3. **Buat 4 template** yang menutup 90% pekerjaan: Artikel Edukasi, Landing Iklan, Halaman Layanan, Halaman Area.
4. **Pasang guardrail**: checklist publish, validasi wajib, auto-redirect slug, mode sederhana/lanjutan.
5. **Tes kontrak**: setiap publish → halaman benar-benar tampil (Playwright), untuk artikel, page, landing, layanan.
6. **PoC Puck** di sela-sela; adopsi hanya jika lolos 3 syarat di Bagian 6.B.
7. **Evaluasi hari ke-30** dengan metrik di Bagian 10. Jika gagal → jalankan Skenario 2 (hybrid blog).

**Jangan lakukan:** migrasi penuh ke CMS lain sebelum Kit dicoba. Biayanya 35–80 dev-day, dan 70% bug yang Anda keluhkan akan lahir lagi di lapisan integrasi baru.

---

## 9. Kala CMS Kit — spesifikasi minimal

Tujuan: mengubah aturan dari "dokumen" menjadi "kode yang menegakkan".

```
apps/cms/src/kit/
  defineBlock.ts        # schema + meta + guidance + defaults + thumbnail
  defineTemplate.ts     # urutan blok + field wajib + checklist publish
  validatePublish.ts    # aturan per tipe konten (artikel, page, landing)
  capabilities.ts       # apa yang boleh dilakukan per role
  generate/
    registry.ts         # -> blocks/registry.ts
    astroRegistry.ts    # -> web-kala/src/components/blocks/registry.generated.json
    contractTests.ts    # -> tests/e2e/*.spec.ts
    docs.ts             # -> docs/panduan-builder-admin.md (auto)
```

Perintah yang harus ada:

| Perintah | Fungsi |
|---|---|
| `npm run kit:new-block` | Scaffold blok: schema CMS + renderer Astro + tes + entri dokumen |
| `npm run kit:new-template` | Scaffold template halaman + preset + checklist |
| `npm run kit:check` | Parity registry, renderer yatim, alt wajib, field tanpa label, link rusak, minimum SEO |
| `npm run kit:e2e` | Publish tiap template → assert halaman tampil & elemen kunci ada |
| `npm run kit:doctor` | Cek env, migrasi tertunda, deploy hook, R2, site context |

Guardrail di admin (bukan dokumen):

1. **Empty state bertemplate**: "Mulai dari: Artikel Edukasi / Landing Iklan / Layanan".
2. **Mode Sederhana ↔ Lanjutan**: sembunyikan canonical/HTML/skema untuk bidan.
3. **Checklist publish** (modal, 5 item): judul & meta, alt gambar, CTA, disclaimer medis, review bidan.
4. **Preview bertoken**: satu tombol, selalu menggambarkan draft.
5. **Auto-redirect** saat slug berubah.
6. **Badge status tunggal**: Draf / Dijadwalkan / Tayang / Gagal deploy (hilangkan istilah ganda).
7. **Panduan 1 baris** di setiap field penting ("Kenapa ini penting"), bukan paragraf.
8. **Duplikat ke site lain** (untuk landing ads multi-domain).

---

## 10. Roadmap 30 hari & metrik keberhasilan

| Minggu | Fokus | Deliverable |
|---|---|---|
| 0 (2 hari) | Stabilkan | Preview bertoken, URL media absolut, satu sumber landing page, auto-redirect |
| 1 | Kit inti | `defineBlock`, `defineTemplate`, registry generator, `kit:check` |
| 2 | 4 template + guardrail | Artikel, Landing Ads, Layanan, Area + checklist publish + mode sederhana |
| 3 | Tes kontrak | Playwright per tipe konten; CI menjalankan `kit:e2e` |
| 4 | Evaluasi + PoC Puck | Laporan metrik; keputusan adopsi Puck |

**Metrik (diukur, bukan dirasa):**

- Artikel/pages baru tayang < 10 menit, tanpa developer.
- 0 bug "tersimpan tapi tidak tayang" selama 2 minggu.
- Publish → deploy sukses > 98%.
- Uji usability 5 operator: ≥4 menyelesaikan tugas tanpa bantuan.
- Waktu onboarding operator baru < 30 menit (pakai panduan in-app).

Jika ≥3 dari 5 metrik tidak tercapai pada hari ke-30 → jalankan Skenario 2.

---

## 11. Yang tidak perlu dilakukan

- **Jangan** menambah CMS kedua "sementara" tanpa batas waktu — dua sumber kebenaran adalah akar P0-3.
- **Jangan** mengganti builder sebelum preview dan publish dipercaya — builder baru di atas pipeline yang rapuh akan terasa sama buruknya.
- **Jangan** mengejar "ubah schema tanpa deploy" — untuk KalaWeb, model konten justru sebaiknya stabil; yang perlu fleksibel adalah **halaman**, bukan tabel.
- **Jangan** mengukur keberhasilan dari jumlah fitur; ukur dari **tugas operator selesai tanpa developer**.

---

## 12. Risiko & mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Kit tidak dipakai konsisten | Bug glue kembali | `kit:check` di CI + pre-publish hook wajib |
| PoC Puck gagal | Waktu terbuang | Timebox 3 hari; fallback perbaiki builder lama |
| Payload 4 upgrade | Migrasi besar | Pin 3.91, siapkan spike upgrade Q1 2027 |
| Operator tetap bingung | Adopsi rendah | Uji usability mingguan; mode sederhana default |
| Deploy hook gagal senyap | Konten lama tayang | Badge status + alert + cron verifikasi |
| Biaya VPS/R2 naik | Operasional | Monitoring ukuran media; kompresi di upload |

---

## 13. Lampiran A — Checklist "parity WordPress" (target 90%)

| Fitur WordPress | Padanan di Payload | Status |
|---|---|---|
| Tambah artikel + kategori + tag | Articles + relasi | ✅ |
| Jadwal terbit | `schedulePublish` | ✅ |
| Revisi & rollback | `versions` | ✅ (UI perlu dipermudah) |
| Preview draft | endpoint + token | 🟡 |
| Media library + alt wajib | Media + validasi | 🟡 (folder/crop kurang) |
| Role editor/author | 7 role | ✅ |
| SEO title/meta/canonical | field SEO + engine | ✅ |
| Redirect saat slug berubah | Redirects | 🟡 (otomatis belum) |
| Form kontak/lead | LeadForm + WhatsApp | ✅ |
| Halaman baru dari template | PageTemplates | 🟡 (preset belum) |
| Menu navigasi | — | ❌ (perlu dibangun) |
| Widget/sidebar | — | ❌ (tidak relevan) |
| Plugin ekosistem | automation/MCP | 🟡 (internal) |

## 14. Lampiran B — Kelas bug yang akan tetap ada di CMS mana pun

1. **Kontrak query** (status/draft vs published).
2. **Kontrak media** (URL lintas domain, ukuran, alt).
3. **Kontrak render** (blok CMS → komponen frontend).
4. **Kontrak event** (publish → rebuild/deploy).
5. **Normalisasi data** (harga teks vs numerik, tanggal, relasi teks bebas).
6. **Preview vs publish** (token, cache, draft).
7. **Izin & audit** (siapa boleh apa, jejak perubahan).

CMS apa pun hanya menyelesaikan sebagian. Sisanya adalah **pekerjaan integrasi**, dan itulah yang harus diframeworkkan — bukan diganti.

---

## 15. Penutup

Payload bukan WordPress, dan tidak akan pernah menjadi WordPress. Tetapi KalaWeb tidak membutuhkan WordPress; KalaWeb membutuhkan **lapisan produk** yang membuat Payload terasa seperti WordPress untuk 10 tugas yang benar-benar dilakukan setiap hari.

Investasi 15–25 dev-day pada Kit + guardrail + tes kontrak memberi hasil yang lebih besar, lebih cepat, dan lebih murah daripada migrasi 35–80 dev-day yang berisiko mengulang bug yang sama.

Jika setelah 30 hari hasilnya belum memuaskan, **WordPress hybrid untuk blog** adalah jalan keluar yang terukur — bukan migrasi total.
