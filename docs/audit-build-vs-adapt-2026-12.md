# Audit Dalam: Membangun CMS Sendiri vs Mengadaptasi CMS Lain ke Payload

**Tanggal:** 10 Desember 2026
**Pertanyaan:** *"Apakah yang terbaik adalah punya CMS sendiri, atau mengadaptasi yang bagus dari CMS lain lalu mengimplementasikannya ke Payload yang sudah ada?"*
**Sifat:** audit keputusan. Bukan daftar fitur, bukan skor. Setiap klaim yang bisa diukur, diukur; setiap angka yang berupa estimasi, ditandai sebagai estimasi.

---

## 0. Jawaban singkat

> **Jangan membangun mesin CMS sendiri. Jangan juga mengganti CMS. Yang benar adalah memiliki *lapisan domain* sendiri, menyewa *mesin* dari Payload, dan mengadaptasi *mekanisme* dari CMS lain ke dalamnya.**
>
> Dalam satu kalimat: **"Punya sendiri" itu benar untuk model konten dan alur kerja; salah untuk autentikasi, database, API, editor, media, versi, dan panel admin.**

Alasannya bukan selera. Tiga angka:

| Fakta | Angka | Konsekuensi |
|---|---:|---|
| Kode kustom yang sudah ada di `apps/cms/src` | **48.335 baris**, 135 file | Anda **sudah** "punya sendiri" di lapisan domain. Membangun dari nol = membuang ini. |
| Biaya membangun ulang paritas mesin CMS (estimasi) | **135–200 dev-day** | Sebelum satu halaman pun bisa diterbitkan. |
| Biaya jalur adaptasi (rencana Desember) | **26 dev-day** | Termasuk perbaikan artikel, model, preview, kontrak. |

Rasio ± **5–8×**. Dan itu belum menghitung risiko keamanan, bus factor, serta biaya perawatan 3 tahun.

**Verdict per jalur:**

| Jalur | Verdict | Alasan satu baris |
|---|---|---|
| **A. Bangun CMS sendiri dari nol** | ❌ **Tolak** | CMS bukan produk Anda; Anda akan menjadi vendor bagi diri sendiri. |
| **B. Fork CMS open source** | ❌ **Tolak** | Memelihara fork 100K+ baris lebih mahal daripada menulis fitur di atasnya. |
| **C. Adopsi CMS lain secara utuh** | ❌ **Tolak** | Membuang 48K baris domain, 32 blok, multi-site, SEO engine. |
| **D. Adaptasi mekanisme ke Payload (compose)** | ✅ **Pilih ini** | Mesin disewa, domain dimiliki, mekanisme dipinjam. |

**Satu peringatan jujur:** jawaban ini bergantung pada **kapasitas tim**. Jika suatu saat tidak ada lagi ≥0,5 FTE yang bisa merawat kode, maka WordPress penuh (bukan headless) menjadi pilihan yang lebih rasional — walaupun lebih lambat dan kehilangan Astro. Itu *tripwire*, bukan rencana. Lihat Bagian 13.

---

## 1. Pertanyaan yang sebenarnya diajukan

Pertanyaan "punya sendiri atau adaptasi" menyembunyikan tiga pertanyaan berbeda yang sering dicampur:

1. **Kepemilikan mesin** — siapa yang menulis autentikasi, API, database, editor, media, versi?
2. **Kepemilikan model** — siapa yang menentukan bentuk konten (layanan, area, blok, template)?
3. **Kepemilikan mekanisme** — siapa yang menentukan *cara* orang bekerja (draft → review → publish → deploy)?

Jawaban yang benar berbeda untuk ketiganya:

| Lapisan | Jawaban | Alasan |
|---|---|---|
| Mesin | **Sewa** (Payload) | Komoditas. Tidak ada diferensiasi. Risiko keamanan tinggi jika ditulis sendiri. |
| Model | **Miliki** | Ini yang membuat KalaWeb berbeda: 32 blok, layanan homecare, area Surabaya, review medis. |
| Mekanisme | **Adaptasi** | Sudah terbukti di WordPress/Ghost/Directus; mahal jika ditemukan sendiri. |

Rencana Desember 2026 sebenarnya sudah melakukan ini, tetapi belum pernah dinyatakan eksplisit. Dokumen ini yang menyatakannya — dan menguji apakah pembagiannya benar.

---

## 2. Metode dan batas keyakinan

**Yang diaudit:**

1. **Bukti internal** — kode di repo ini (diukur langsung, bukan dikutip dari dokumen lama).
2. **Batasan keras** — 13 kebutuhan yang tidak bisa dikompromikan (Bagian 5).
3. **Biaya nyata** — dev-day untuk membangun, memigrasikan, dan merawat.
4. **Mode kegagalan** — apa yang rusak lebih dulu di tiap opsi.
5. **Reversibilitas** — seberapa mahal membatalkan keputusan.

**Batas keyakinan:**

| Jenis klaim | Keyakinan | Contoh |
|---|---|---|
| Angka LOC, jumlah koleksi, file | **Tinggi** — diukur | 48.335 baris, 17 koleksi |
| Perilaku kode (filter, fallback) | **Tinggi** — dibaca | `baseFilter`, `getCollection('blog')` |
| Fitur CMS lain (2026) | **Sedang-tinggi** — dokumentasi resmi | Ghost tanpa custom field, Payload MIT |
| Dev-day | **Sedang** — estimasi engineering | 26 hari, 135–200 hari |
| Biaya 3 tahun | **Rendah-sedang** — model, bukan faktur | indeks relatif, bukan rupiah |

Angka dev-day **tidak boleh** dipakai sebagai kontrak. Pakai sebagai pembanding antar opsi, bukan janji.

---

## 3. Temuan audit repo (diukur 10 Des 2026)

### 3.1 Skala kode kustom

| Area | File | Baris | Catatan |
|---|---:|---:|---|
| `apps/cms/src` total | 135 | **48.335** | Bukan proyek kecil; ini aplikasi. |
| `components/admin` + `fields` | — | **7.570** | Builder, dashboard, SEO panel, site switcher. |
| `collections` | 17 | **3.638** | Rata-rata 214 baris/koleksi. |
| `blocks` | — | **5.175** | Registry + definisi blok. |
| `apps/web-kala` renderer blok | 32 | **5.829** | Pasangan CMS ↔ Astro. |
| Halaman Astro | — | 21 | `output: 'static'`, adapter Cloudflare. |
| Migrasi | 17 | — | Artinya skema sudah pernah berubah berkali-kali. |

**Implikasi:** premis "kita belum punya CMS sendiri" salah. Yang ada sekarang adalah **CMS sendiri yang dibangun di atas mesin Payload**. Pertanyaan sebenarnya bukan *build vs buy*, melainkan **"di lapisan mana kita berhenti menulis sendiri?"**

### 3.2 Koleksi terbesar

| Koleksi | Baris | Peran |
|---|---:|---|
| `LandingPages` | 455 | Legacy, disembunyikan (`hidden: () => true`) |
| `Pages` | 449 | Monolit: 16 field + 3 jalur isi |
| `Articles` | 430 | Draft, autosave, reviewer, SEO |
| `Sites` | 356 | Multi-site |
| `Services` | 323 | Harga + sinkron label |

Dua koleksi terbesar adalah **sumber masalah yang sudah diketahui**: `LandingPages` ganda, dan `Pages` monolit.

### 3.3 Yang belum ada (dan ini penting untuk keputusan)

Hasil pencarian di `apps/cms/src`:

| Kapabilitas | Ditemukan | Artinya |
|---|---:|---|
| 2FA / TOTP | 0 | Admin hanya password |
| Rate limiting | 0 | Login & API tanpa pembatas |
| Audit log | 0 | Tidak ada jejak "siapa mengubah apa" |
| Localization/i18n | 0 | Konten satu bahasa |
| CSP / security headers | 0 | Tidak ada di level app |
| Unit test (`*.test.ts`) di `src` | 0 | Validasi diuji lewat 8 skrip manual |
| Plugin resmi dipakai | 1 (`s3Storage`) | SEO, redirects, multi-tenant, search ditulis sendiri |

**Ini temuan paling penting dari audit.** Bukan karena kode kustomnya buruk — justru sebaliknya, 48K baris itu bukti kapasitas. Tetapi:

1. **Celah keamanan bukan fitur yang bisa "nanti".** 2FA, rate limit, audit log, dan header keamanan adalah hal yang *wajib* dimiliki CMS yang menyimpan data pasien/calon pasien.
2. **Celah ini tidak muncul di rencana 26 hari.** Rencana Desember fokus pada UX dan kebenaran data, tetapi tidak punya fase keamanan. Itu harus dikoreksi (Bagian 14).
3. **Celah ini gratis jika menyewa mesin.** Plugin TOTP, audit log, dan rate limit tersedia untuk Payload. Jika membangun CMS sendiri, keempatnya harus ditulis dan diuji sendiri.

### 3.4 Duplikasi dengan fitur resmi Payload

Ini bukan kesalahan, tetapi perlu keputusan sadar:

| Yang ditulis sendiri | Padanan resmi Payload | Penilaian |
|---|---|---|
| `lib/seo-engine/` + skor | `@payloadcms/plugin-seo` | **Pertahankan** — plugin resmi memberi field & preview, bukan skor. Skor adalah diferensiasi. |
| `collections/Redirects.ts` | `@payloadcms/plugin-redirects` | **Bandingkan** — jika plugin setara, kurangi kode. |
| `Sites` + cookie + build per site | `@payloadcms/plugin-multi-tenant` | **Pertahankan** — plugin tidak menangani build per domain. |
| Endpoint preview sendiri | Preview bawaan Payload | **Satukan** — dua jalur = dua bug. |

**Pelajaran:** "punya sendiri" harus **selektif**. Menulis sendiri SEO scoring itu benar; menulis sendiri mesin redirects kemungkinan tidak.

---

## 4. Empat jalur, didefinisikan tegas

| Jalur | Definisi | Contoh konkret | Yang Anda tanggung |
|---|---|---|---|
| **A. Bespoke** | Tulis admin + API + DB + auth dari nol | Next.js + Prisma + custom editor | Semua, termasuk CVE |
| **B. Fork** | Ambil kode CMS OSS, ubah inti | Fork Payload/Strapi | Semua + konflik upgrade |
| **C. Adopsi** | Pakai CMS lain apa adanya | WordPress penuh, Ghost | Migrasi + kehilangan fitur |
| **D. Compose** | Mesin CMS + domain sendiri + mekanisme pinjaman | Payload sekarang + Kit | Hanya domain + glue |

Jalur B sering dianggap "punya sendiri" padahal yang terjadi adalah **memelihara kode orang lain tanpa tim inti mereka**. Ini jalur terburuk secara rasio biaya/manfaat dan tidak dibahas lebih jauh selain di Bagian 6.2.

---

## 5. Uji kelayakan: 13 batasan keras

Batasan diambil dari kode dan kebutuhan nyata, bukan daftar keinginan.

| # | Batasan | Bukti kebutuhan |
|---|---|---|
| C1 | Multi-site `main` + `ads`, build terpisah | `Sites.ts`, `activeSite.ts`, `SITE_SLUG` |
| C2 | 32 blok + landing page builder | `blocks/registry.ts`, 32 renderer |
| C3 | 5 entitas terstruktur berelasi (layanan, area, bidan, testimoni, FAQ) | 17 koleksi |
| C4 | Review medis (reviewer, STR, tanggal tinjau, disclaimer) | `Articles.ts` |
| C5 | SEO engine + skor di admin | `lib/seo-engine/` |
| C6 | Astro static → Cloudflare | `astro.config.mjs:181` |
| C7 | Media R2 + alt wajib | `Media.ts`, `mediaUrl()` |
| C8 | 7 role, least privilege | `access/roles.ts` |
| C9 | Deploy hook + debounce + status | `triggerDeployHook.ts` |
| C10 | Otomasi/AI (API, MCP) | `apps/automation` |
| C11 | Operator non-teknis (bidan) bisa menerbitkan | keluhan utama |
| C12 | Biaya migrasi dari kondisi sekarang | 48K baris + data |
| C13 | Keamanan: 2FA, audit log, rate limit | data sensitif |

### Matriks kelayakan

`✅ penuh` · `🟡 sebagian / butuh kustom` · `❌ tidak ada`

| Opsi | C1 | C2 | C3 | C4 | C5 | C6 | C7 | C8 | C9 | C10 | C11 | C12 | C13 |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| A. Bespoke | 🟡 | 🟡 | 🟡 | 🟡 | 🟡 | ✅ | 🟡 | 🟡 | 🟡 | 🟡 | 🟡 | ❌ | 🟡 |
| B. Fork | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | 🟡 | 🟡 | 🟡 |
| C1. WP penuh | ✅ | ✅ | ✅ | 🟡 | 🟡 | ❌ | ✅ | ✅ | 🟡 | 🟡 | ✅ | 🟡 | 🟡 |
| C2. WP headless | ✅ | 🟡 | ✅ | 🟡 | 🟡 | ✅ | ✅ | ✅ | 🟡 | 🟡 | ✅ | 🟡 | 🟡 |
| C3. Ghost | ❌ | ❌ | ❌ | ❌ | 🟡 | ✅ | 🟡 | 🟡 | 🟡 | ❌ | ✅ | ✅ | 🟡 |
| C4. Strapi 5 | 🟡 | 🟡 | ✅ | 🟡 | ❌ | ✅ | ✅ | ✅ | 🟡 | ✅ | 🟡 | 🟡 | 🟡 |
| C5. Directus 12 | 🟡 | ❌ | ✅ | 🟡 | ❌ | 🟡 | ✅ | ✅ | 🟡 | ✅ | 🟡 | 🟡 | ✅ |
| C6. TinaCMS | ❌ | 🟡 | 🟡 | ❌ | ❌ | 🟡 | 🟡 | 🟡 | ❌ | ❌ | 🟡 | 🟡 | ❌ |
| C7. Webstudio | ❌ | ✅ | 🟡 | ❌ | 🟡 | ❌ | ✅ | ❌ | 🟡 | 🟡 | ✅ | 🟡 | 🟡 |
| C8. Puck (lapisan) | — | ✅ | — | — | 🟡 | ✅ | — | — | — | — | ✅ | 🟡 | — |
| C9. GrapesJS (lapisan) | — | ✅ | ❌ | — | ❌ | 🟡 | 🟡 | — | — | — | 🟡 | 🟡 | — |
| **D. Payload + adaptasi** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | 🟡 | ✅ | 🟡 |

**Cara membaca:** hanya jalur D yang memenuhi **semua** batasan tanpa kehilangan aset. Jalur B juga memenuhi, tetapi dengan biaya perawatan yang tidak terlihat di tabel. Satu-satunya 🟡 di jalur D adalah C11 (UX) dan C13 (keamanan) — keduanya **bisa diperbaiki di dalam Payload**, dan justru itu isi rencana.

---

## 6. Audit per opsi: apa yang benar-benar Anda dapat

### 6.1 A — Bangun CMS sendiri dari nol

**Yang tampak menarik:** kontrol penuh, tanpa vendor, UI persis kebutuhan, tidak ada upgrade yang memaksa.

**Yang sebenarnya terjadi:** Anda harus membangun 14 subsistem sebelum bisa menulis artikel pertama.

| Subsistem | Dev-day (estimasi) | Kenapa mahal |
|---|---:|---|
| Auth (login, sesi, reset, API key) | 8–12 | Reset password, token rotation, cookie, CSRF |
| RBAC + field-level access | 6–10 | 7 role × 17 koleksi × field |
| CRUD + validasi + relasi UI | 25–35 | Ini bagian terbesar dari CMS |
| REST/GraphQL + filter/pagination | 15–20 | Query builder, relasi, draft |
| Rich text (Lexical) + render HTML | 10–15 | Paste, gambar, embed, sanitasi |
| Media + storage + resize | 8–12 | Upload, alt, crop, CDN |
| Versions/draft/autosave | 10–15 | Diff, restore, konflik |
| Admin shell (nav, tabel, filter, bulk) | 20–30 | Aksesibilitas, keyboard, dark mode |
| Migrasi + sinkron skema | 8–12 | Data lama tidak boleh hilang |
| i18n | 8–12 | Jika nanti dibutuhkan |
| 2FA + rate limit + header | 5–8 | Wajib untuk data sensitif |
| Audit log | 4–6 | Wajib untuk kepatuhan |
| Preview bertoken | 3–5 | Sering diremehkan |
| Search | 4–6 | Jika perlu |
| **Subtotal paritas** | **135–200** | Belum satu pun fitur Kala |

Lalu tambahkan domain Kala: 32 blok (+25–35), template (+8–12), review medis (+5–8), multi-site (+10–15), SEO engine (+8–12), deploy (+5–8).

**Total realistis: 175–260 dev-day.** Dengan 2 dev = **4–6 bulan** sebelum parity, dan itu belum termasuk bug yang akan Anda temukan sendiri karena tidak ada 10.000 pengguna lain yang menguji lebih dulu.

**Biaya tersembunyi yang paling mahal:** *Anda menjadi vendor.* Setiap celah keamanan menjadi tanggung jawab Anda sendiri, tanpa patch dari komunitas. Untuk aplikasi yang menyentuh data ibu hamil, ini bukan risiko yang wajar diambil oleh bisnis non-software.

**Kapan jalur A benar:** hanya jika **CMS adalah produk yang dijual**. KalaWeb adalah layanan homecare; CMS-nya adalah alat internal. Membangun alat internal dari nol adalah definisi *undifferentiated heavy lifting*.

**Verdict:** ❌ tolak.

---

### 6.2 B — Fork CMS open source

**Ide:** ambil Payload/Strapi, ubah inti agar pas.

**Realita:** Anda mewarisi 100K+ baris yang harus di-*merge* setiap upgrade. Payload 4 sudah di beta; setiap rilis membawa perubahan internal. Fork berarti Anda memelihara dua basis kode dan kehilangan jalur upgrade.

**Verdict:** ❌ tolak. Jalur ini secara praktis adalah "bangun sendiri" dengan tambahan utang teknis.

---

### 6.3 C1 — WordPress penuh (bukan headless)

**Yang Anda dapat:** ekosistem terbesar, editor paling familiar, plugin SEO/media/form/keamanan, multisite, revisions, media library, talent pool luas. Untuk operator non-teknis, ini **benchmark** pengalaman.

**Yang Anda kehilangan:**

| Aset Kala | Nasib di WordPress |
|---|---|
| Astro + Cloudflare | Diganti tema PHP; CWV dan arsitektur berubah |
| 32 blok + 32 renderer | Ditulis ulang sebagai block patterns / ACF |
| SEO engine + skor | Diganti Yoast; skor tidak sama |
| Deploy hook + status | Diganti plugin cache/deploy, tidak identik |
| Multi-site build per domain | Multisite ada, tetapi build per `SITE_SLUG` tetap kustom |
| Tipe data ketat | PHP + meta longgar; validasi via plugin |

**Biaya:** 30–50 dev-day migrasi + desain ulang + pengujian visual. Kehilangan otomasi/MCP yang sekarang ada.

**Kapan benar:** jika tim engineering tinggal < 0,5 FTE dan prioritasnya "operator bisa bekerja tanpa developer". Dalam kondisi itu, kehilangan performa dan Astro adalah harga yang wajar.

**Verdict:** ❌ untuk sekarang; ✅ sebagai *fallback* jika tripwire di Bagian 13 terpicu.

---

### 6.4 C2 — WordPress headless (Astro tetap)

**Yang Anda dapat:** editor WordPress + ACF untuk field, CPT untuk layanan/area, WPGraphQL/REST ke Astro, multisite.

**Gesekan nyata:**

1. **Gutenberg → komponen Astro.** Blok Gutenberg menghasilkan HTML; memetakannya ke 32 komponen Kala butuh lapisan transformasi yang rapuh. Ini pekerjaan yang tidak pernah selesai.
2. **Preview draft** butuh SSR + application password; jalur kedua yang harus dijaga.
3. **Dua runtime** (PHP + Node) dan dua sistem login.
4. **Plugin yang mencetak HTML** merusak konsistensi.

**Biaya:** 35–55 dev-day, dan sebagian besar habis di lapisan pemetaan blok — bukan di fitur.

**Verdict:** ❌ untuk semua konten. 🟡 hanya sebagai **blog-only hybrid** jika Fase 0–3 gagal.

---

### 6.5 C3 — Ghost

**Yang terbaik di daftar:** pengalaman menulis. Editor fokus, satu tombol terbit, model sempit.

**Yang tidak bisa ditawar:**

| Batas | Dampak |
|---|---|
| 6 resource tetap (post, page, tag, author, tier, settings) | Tidak ada layanan, area, bidan, testimoni, FAQ |
| Tanpa custom field konten | Reviewer medis, STR, disclaimer, CTA tidak tersimpan |
| Satu domain per instalasi | `main` + `ads` = 2 instalasi + 2 MySQL |
| Content API read-only, tanpa draft | Preview butuh Admin API |
| `limit=all` dihapus di 6.0 | Build harus paginasi (100/halaman) |
| Cards ≠ layout builder | Landing page tidak mungkin |
| Members/newsletter | Tidak berguna jika headless |

**Biaya:** 20–30 dev-day **untuk blog saja**, dan Anda tetap memerlukan Payload untuk sisanya → **tiga sistem, dua editor**.

**Verdict:** ❌ sebagai CMS. ✅ sebagai **guru**: tiru kesederhanaan modelnya (lihat Bagian 7).

---

### 6.6 C4 — Strapi 5

**Kekuatan:** schema di UI (tambah field tanpa deploy), content-type, dynamic zone, i18n bawaan, RBAC, media library, content history.

**Kelemahan untuk Kala:**

- **Multi-site tidak ada.** Harus plugin/kustom.
- **Page builder** hanya dynamic zone — bukan kanvas, bukan 32 blok Kala.
- **SEO scoring** tidak ada.
- **Migrasi** 45–70 dev-day karena semua blok, template, dan renderer harus dibangun ulang.
- **Schema di UI** justru risiko: setiap orang bisa menambah field → form membengkak (persis masalah yang sekarang).

**Verdict:** ❌. Menyelesaikan "tambah field tanpa deploy" tetapi membuang multi-site, builder, dan SEO engine.

---

### 6.7 C5 — Directus 12

**Kekuatan:** modeling data terbaik (introspeksi DB), permissions granular, Flows untuk otomasi, observability.

**Kelemahan:** **tidak punya konsep halaman.** Semua layout harus jadi kode. Untuk Kala yang 60% pekerjaannya adalah halaman & blok, ini kehilangan setengah produk.

**Verdict:** ❌ untuk CMS utama. ✅ sebagai **guru** untuk visibilitas filter dan observabilitas.

---

### 6.8 C6 — TinaCMS

**Kekuatan:** visual editing di atas file MDX/JSON, schema TypeScript.

**Kelemahan:** model file tidak cocok untuk 17 koleksi berelasi; tidak ada workflow review; self-host kehilangan media; butuh SSR untuk visual editing; tidak ada multi-site; tidak ada deploy hook.

**Verdict:** ❌.

---

### 6.9 C7 — Webstudio

**Kekuatan:** kanvas CSS terbaik di daftar, template marketplace, MCP.

**Kelemahan:** menggantikan Astro, Content Engine berbasis file dengan batas dokumen, tanpa workflow editorial, tanpa role granular, tanpa review medis.

**Verdict:** ❌. Ini alat desain situs, bukan CMS konten terstruktur.

---

### 6.10 C8 — Puck (lapisan, bukan CMS)

**Peran:** pengganti *builder* di dalam Payload, bukan pengganti CMS.

**Yang menarik:** kanvas drag-drop, config komponen (`fields` + `render`), inline edit, viewport, riwayat.

**Risiko:** migrasi 32 blok ke format Puck, penyelarasan token desain, kehilangan kontrol atas JSON-LD/SEO per blok, dan waktu 3–4 minggu.

**Verdict:** 🟡 **PoC setelah** preview/publish stabil. Jangan sekarang.

---

### 6.11 C9 — GrapesJS (lapisan)

**Peran:** editor HTML/CSS bebas.

**Kelemahan fatal untuk Kala:** output-nya HTML/CSS, bukan komponen Astro bertoken. Setiap desain bisa melanggar design system, JSON-LD, dan aksesibilitas. Validasi HTML yang sekarang ada akan kewalahan.

**Verdict:** ❌.

---

### 6.12 D — Payload + adaptasi mekanisme

**Yang sudah dimiliki (dan tidak perlu dibangun ulang):** auth, RBAC, REST/GraphQL, Lexical, media+R2, versions/drafts/autosave, admin shell, migrations, access control, local API, custom components, MCP-ready API.

**Yang perlu ditambahkan (26 dev-day):** kebenaran sumber, model ramping, guidance, preview, konsolidasi landing, kontrak.

**Risiko jalur ini (jujur):**

| Risiko | Tingkat | Mitigasi |
|---|---|---|
| Kode kustom terus tumbuh | Tinggi | `kit:check` di CI; batas "jangan tambah koleksi sebelum Pages dirampingkan" |
| Upgrade Payload 4 memaksa perubahan | Sedang | Pin 3.91; upgrade terkontrol; export contract |
| Kit menjadi framework dalam framework | Sedang | Batasi Fase 5 jadi 2 hari (Bagian 14) |
| Keamanan tetap tertinggal | **Tinggi** | Tambah fase keamanan 2 hari — **tidak ada di rencana lama** |
| Bus factor | Sedang | Dokumentasi + `kit:doctor` + export |

**Verdict:** ✅ pilihan.

---

## 7. Keputusan inti: lapisan mana dimiliki, mana disewa

Ini jawaban sebenarnya atas pertanyaan Anda. Bukan "Payload vs CMS lain", tetapi **pembagian lapisan**:

| Lapisan | Contoh di Kala | Keputusan | Alasan |
|---|---|---|---|
| Runtime & API | Next.js, REST/GraphQL | **Sewa** (Payload) | Komoditas; 30–50 dev-day jika ditulis |
| Auth, sesi, API key | `Users`, cookie | **Sewa** + plugin TOTP | Risiko keamanan tertinggi |
| Database & migrasi | Postgres, 17 migrasi | **Sewa** | Komoditas |
| Admin shell | nav, tabel, filter | **Sewa** | 20–30 dev-day jika ditulis |
| Rich text | Lexical | **Sewa** | Sanitasi & paste itu sulit |
| Media | R2, resize, alt | **Sewa** + kebijakan sendiri | Komoditas |
| Versions/draft | autosave, restore | **Sewa** | Konflik versi itu sulit |
| **Multi-site** | `Sites` + cookie + build | **Miliki** | Tidak ada padanan yang menangani build per domain |
| **Blok & renderer** | 32 blok → Astro | **Miliki** | Ini design system Anda |
| **Template halaman** | 4 template + field set | **Miliki** (adaptasi WP) | Inti pekerjaan editorial |
| **Alur editorial** | checklist, reviewer, publish box | **Miliki** (adaptasi WP/Ghost) | Kepatuhan medis = diferensiasi |
| **SEO scoring** | engine + panel | **Miliki** | Tidak ada di CMS lain |
| **Deploy** | hook, debounce, status | **Miliki** | Infrastruktur Kala |
| **Diagnostik** | "Sumber Konten", doctor | **Miliki** | Masalah spesifik Kala |
| Audit log, 2FA, rate limit | keamanan | **Sewa plugin** | Komoditas + risiko tinggi |

**Aturan yang lahir dari tabel ini:**

> **Jangan menulis sendiri apa pun yang akan ditulis ulang oleh 10.000 proyek lain.**
> **Tulis sendiri apa pun yang hanya masuk akal untuk KalaWeb.**

Contoh penerapan:
- Redirect engine → 10.000 proyek lain juga butuh → sewa/plugin.
- Skor SEO untuk artikel kebidanan berbahasa Indonesia → hanya Kala → miliki.
- Kanvas drag-drop → Puck sudah melakukannya → sewa (nanti).
- Template "Landing Iklan dengan refCode + pixel + disclaimer medis" → hanya Kala → miliki.

---

## 8. Biaya membangun sendiri, dihitung jujur

| Komponen | Dev-day | Bisa dihindari? |
|---|---:|---|
| Paritas mesin (Bagian 6.1) | 135–200 | Tidak, jika bespoke |
| Domain Kala (blok, template, SEO, multi-site) | 40–60 | Tidak |
| Migrasi data & cutover | 15–25 | Tidak |
| Keamanan (2FA, audit, rate limit, CSP) | 8–12 | Tidak — wajib |
| QA & UAT | 15–25 | Tidak |
| **Total** | **213–322** | |

Bandingkan:

| Jalur | Dev-day | Waktu (2 dev) | Risiko utama |
|---|---:|---|---|
| Bespoke | 213–322 | 5–8 bulan | Keamanan, bus factor |
| Fork | 120–180 + perawatan | 3–5 bulan | Konflik upgrade |
| WP penuh | 45–75 | 1,5–2,5 bulan | Kehilangan Astro/blok/SEO |
| WP headless | 50–80 | 1,5–3 bulan | Pemetaan blok, dua runtime |
| Ghost (blog saja) | 25–35 | 1 bulan | Tetap butuh Payload |
| Strapi | 70–110 | 2–3,5 bulan | Rebuild builder & multi-site |
| Directus | 80–120 | 2,5–4 bulan | Tidak ada halaman |
| Tina | 65–100 | 2–3,5 bulan | Model file, workflow |
| Webstudio | 55–90 | 2–3 bulan | Kehilangan Astro |
| **Payload + adaptasi** | **26** | **3 minggu** | Disiplin model |

**Poin yang sering terlewat:** biaya setelah rilis. Bespoke = 3–5 dev-day/bulan untuk perbaikan & keamanan. Compose = 2–3 dev-day/bulan. WordPress = 1–3 dev-day/bulan (plugin), tetapi dengan kejadian tak terduga (plugin conflict, update PHP).

**TCO 3 tahun (indeks, Compose = 100):**

| Jalur | Build | Ops 3 tahun | Total | Indeks |
|---|---:|---:|---:|---:|
| **Payload + adaptasi** | 26 | 72–108 | 98–134 | **100** |
| WP penuh | 45–75 | 36–108 | 81–183 | 120 |
| WP headless | 50–80 | 72–144 | 122–224 | 160 |
| Strapi | 70–110 | 54–108 | 124–218 | 160 |
| Directus | 80–120 | 54–108 | 134–228 | 170 |
| Webstudio | 55–90 | 36–72 | 91–162 | 120* |
| Ghost (blog saja) | 25–35 | 36 | 61–71 | **+55 (aditif)** |
| Bespoke | 213–322 | 108–180 | 321–502 | **290** |
| Fork | 120–180 | 108–180 | 228–360 | 250 |

\* Webstudio terlihat murah, tetapi indeksnya tidak memasukkan kehilangan Astro, SEO 21 halaman, dan 32 blok — biaya yang tidak terlihat.

**Kesimpulan angka:** jalur compose unggul bukan karena "paling canggih", tetapi karena **memakai aset yang sudah dibayar**. Biaya terbesarnya sudah *sunk* dan masih sehat.

---

## 9. Di mana "punya sendiri" tetap benar

Audit ini tidak anti-kustom. Ada lima area di mana membangun sendiri adalah keputusan yang **tepat**, dan harus dipertahankan:

| Area | Kenapa harus sendiri | Ukuran keberhasilan |
|---|---|---|
| **Model halaman & blok** | Tidak ada CMS yang punya 32 blok homecare + token desain Kala | Blok baru < 1 jam; 0 renderer yatim |
| **Alur review medis** | Reviewer, STR, tanggal tinjau, disclaimer — tidak ada di Ghost/Strapi/Directus | 0 artikel terbit tanpa reviewer |
| **SEO scoring** | Spesifik bahasa & konteks lokal | Skor turun sebelum publish, bukan sesudah |
| **Multi-site build** | `main` + `ads` dengan deploy terpisah | 0 konten lintas situs bocor |
| **Diagnostik** | 4 sumber konten + filter tak terlihat | < 10 detik untuk menjawab "kenapa tidak tayang" |

**Yang tidak boleh** dibangun sendiri: auth, editor, media pipeline, versions, audit log, 2FA, rate limit, search, redirects engine.

---

## 10. Di mana "adaptasi" berhenti menjadi adaptasi

Risiko nyata dari jalur D: Anda meminjam mekanisme, lalu perlahan membangun CMS baru di dalam Payload — dan kembali ke masalah awal.

**Tanda-tanda over-engineering:**

| Tanda | Ambang | Tindakan |
|---|---|---|
| Koleksi bertambah tanpa menghapus yang lama | > 1 koleksi baru / bulan | Bekukan; wajib hapus satu |
| Kit punya DSL sendiri | `defineBlock` > 60 baris | Stop; pakai registry biasa |
| Custom admin > 40% kode CMS | 7.570 / 48.335 = **15,7%** sekarang | Batas wajar 25% |
| Waktu build > 5 menit | — | Pangkas, jangan tambah |
| Field tanpa `condition` di halaman | > 3 | Rapikan sebelum fitur baru |

**Ambang saat ini sehat (15,7%)**, tetapi naik cepat jika Fase 5 tidak dibatasi.

---

## 11. Counter-audit: argumen terkuat untuk tiap sisi

Agar keputusan ini tidak menjadi echo chamber.

### "Bangun sendiri lebih tepat karena persis kebutuhan"

**Argumen kuat:** tidak ada CMS yang punya 32 blok, review medis, dan multi-site build. Kustom = tidak ada kompromi.

**Bantahan:** yang benar-benar unik hanya lapisan domain (15,7% kode). 84% sisanya adalah mesin generik yang sudah diuji orang lain. Membangun 84% itu dari nol bukan "persis kebutuhan", melainkan **membayar ulang untuk hal yang sudah benar**.

### "WordPress lebih matang dan talentanya banyak"

**Argumen kuat:** siapa pun bisa merawat; plugin menyelesaikan hampir semua; operator sudah tahu.

**Bantahan:** benar, tetapi itu menjawab pertanyaan *"siapa yang merawat"*, bukan *"apakah produknya tetap sama"*. WordPress penuh berarti meninggalkan Astro, 32 blok, dan SEO engine. Itu bukan migrasi CMS; itu **membangun ulang produk**.

### "Payload masih muda, berisiko"

**Argumen kuat:** Payload 4 beta; ekosistem lebih kecil dari WordPress.

**Bantahan:** risiko ini nyata, dan itulah alasan **tidak boleh menambah ketergantungan yang tidak perlu** (mis. Puck sekarang). Mitigasinya: pin versi, export contract, dan jangan menyentuh inti. Bandingkan dengan risiko bespoke: di sana **Anda** adalah maintainer, dan tidak ada patch keamanan dari siapa pun.

### "Cukup perbaiki UX, tidak perlu audit"

**Argumen kuat:** 26 hari sudah cukup; audit menambah waktu.

**Bantahan:** audit ini menemukan **satu celah yang tidak ada di rencana lama**: keamanan (2FA, audit log, rate limit, CSP). Tanpa itu, CMS yang menyimpan data pasien tetap belum layak operasional, sebaik apa pun UX-nya.

---

## 12. Keputusan yang tidak bisa dibatalkan vs yang bisa

| Keputusan | Reversibel? | Biaya membatalkan | Implikasi |
|---|---|---|---|
| Tetap di Payload | ✅ | Rendah (export) | Aman |
| Ganti ke WordPress | ❌ | 45–75 hari | Jangan dilakukan tanpa tripwire |
| Bangun bespoke | ❌ | 200+ hari | Hampir tidak mungkin dibatalkan |
| Tambah Puck | ✅ | Sedang (migrasi blok) | Boleh sebagai PoC |
| Hapus fallback Markdown | 🟡 | Rendah (flag) | Aman dengan feature flag |
| Hapus `LandingPages` | 🟡 | Sedang | Backup 1 rilis |
| Tambah 2FA | ✅ | Rendah | Lakukan sekarang |

**Prinsip:** ambil keputusan ireversibel sesudah yang reversibel terbukti. Karena itu urutannya: kebenaran data → model → keamanan → UX → (baru) builder baru.

---

## 13. Tripwire: kapan jawaban ini berubah

Audit yang jujur harus menyebut kondisi di mana kesimpulannya salah.

| Tripwire | Ambang | Jika terpicu |
|---|---|---|
| Kapasitas engineering | < 0,5 FTE selama 2 bulan | Pindah ke WordPress penuh (bukan headless) |
| Waktu terbit artikel | median > 20 menit setelah Fase 2 | Evaluasi hybrid WP untuk blog |
| "Kenapa tidak tayang" | > 30% konten pernah mengalaminya | Hentikan fitur; selesaikan diagnosa |
| Biaya perawatan | > 5 dev-day/bulan selama 3 bulan | Sederhanakan; buang kustom non-diferensiasi |
| Payload 4 | upgrade memaksa > 15 dev-day | Pertimbangkan versi LTS/pin lebih lama |
| Kebutuhan situs | > 5 site atau penulis eksternal | Evaluasi multi-tenant plugin / WP multisite |
| Insiden keamanan | 1 kali | Audit keamanan eksternal sebelum fitur baru |

**Yang harus selalu dijaga agar tripwire bisa dieksekusi:** **export contract**. Semua konten harus bisa diekspor ke Markdown/JSON + media dalam < 1 hari. Tanpa itu, "pindah" hanya teori.

---

## 14. Revisi terhadap rencana 26 hari

Audit ini mengubah rencana sebelumnya di tiga titik.

| Perubahan | Alasan | Dampak |
|---|---|---|
| **+ Fase keamanan (2 hari)** | 2FA, audit log, rate limit, CSP tidak ada di repo **dan** tidak ada di rencana lama | Wajib sebelum operasional |
| **− Fase 5 dipangkas (4 → 2 hari)** | `defineBlock` + generator + docs auto-gen adalah over-engineering untuk 32 blok yang sudah stabil | Cukup `kit:check` + `kit:e2e` |
| **+ Export contract (1 hari)** | Tanpa ini, tripwire tidak bisa dieksekusi | Menjaga reversibilitas |

**Total baru: 26 − 2 + 3 = 27 dev-day.**

Urutan yang direvisi:

```
Fase 0  Kebenaran & visibilitas      4
Fase 0b Keamanan baseline            2   ← baru
Fase 1  Model ramping                4,5
Fase 2  Guidance                     4
Fase 3  Preview & publish            3
Fase 4  Landing & media              3
Fase 5  Kontrak minimum              2   ← dipangkas
Fase 6  Export & portability         1   ← baru
Buffer 15%                           3,5
────────────────────────────────────────
Total                               27
```

**Yang sengaja tidak ditambahkan:** Puck, AI generation, i18n, search baru, redesign admin. Semua itu fitur, bukan fondasi.

---

## 15. Verdict akhir

### 15.1 Keputusan

**Adaptasi ke Payload (compose), bukan bangun sendiri, bukan ganti CMS.**

Dengan pembagian tegas:

| Lapisan | Keputusan |
|---|---|
| Mesin (auth, DB, API, editor, media, versions, admin) | **Sewa dari Payload** |
| Keamanan (2FA, audit, rate limit) | **Sewa plugin**, konfigurasi sendiri |
| Domain (blok, template, review medis, SEO, multi-site, deploy) | **Miliki** |
| Mekanisme (publish box, meta box, filter terlihat, model sempit) | **Adaptasi** dari WordPress/Ghost/Directus |

### 15.2 Alasan dalam tiga kalimat

1. **Anda sudah membangun sendiri 48K baris** — tetapi di lapisan yang benar (domain) dan sebagian di lapisan yang salah (redirects, preview ganda). Audit ini mengoreksi komposisinya, bukan membuangnya.
2. **Membangun mesin dari nol berbiaya 5–8×** dan memindahkan risiko keamanan ke pundak tim non-keamanan.
3. **Mengganti CMS membuang aset yang justru menjadi pembeda** — 32 blok, multi-site, SEO scoring, review medis — dan menukarnya dengan masalah baru (pemetaan blok, dua runtime, model tetap).

### 15.3 Satu kalimat untuk tim

> **Kita tidak membangun CMS. Kita membangun *cara kerja* di atas CMS — dan meminjam cara kerja yang sudah terbukti dari orang lain.**

---

## 16. Lampiran

### A. Ringkasan skor keputusan (bobot: fit 30, biaya 25, risiko 20, reversibilitas 15, perawatan 10)

| Opsi | Fit | Biaya | Risiko | Reversibel | Rawat | **/5** |
|---:|---:|---:|---:|---:|---:|---:|
| **Payload + adaptasi** | 5,0 | 5,0 | 3,5 | 4,5 | 3,5 | **4,45** |
| Payload apa adanya | 4,0 | 4,5 | 3,0 | 4,5 | 3,0 | 3,84 |
| WP penuh | 3,5 | 2,5 | 3,0 | 1,5 | 3,0 | 2,88 |
| WP headless | 3,8 | 2,0 | 2,5 | 2,0 | 3,0 | 2,77 |
| Strapi | 3,0 | 1,8 | 3,0 | 2,0 | 3,0 | 2,52 |
| Directus | 2,5 | 1,5 | 3,5 | 2,0 | 3,5 | 2,44 |
| Ghost | 2,0 | 3,5 | 3,0 | 3,5 | 4,0 | 2,86* |
| Webstudio | 2,5 | 3,0 | 2,5 | 2,0 | 4,0 | 2,70 |
| Tina | 2,2 | 1,8 | 2,5 | 2,0 | 3,0 | 2,25 |
| Bespoke | 4,5 | 0,5 | 1,0 | 0,5 | 1,5 | 1,95 |
| Fork | 4,5 | 1,0 | 1,5 | 1,0 | 1,0 | 2,10 |

\* Ghost hanya untuk blog; skornya tidak sebanding sebagai CMS penuh.

### B. Bukti yang diukur (10 Des 2026)

| Metrik | Nilai | Sumber |
|---|---:|---|
| File `apps/cms/src` | 135 | `Get-ChildItem` |
| LOC `apps/cms/src` | 48.335 | agregasi baris |
| LOC admin+fields | 7.570 | filter path |
| LOC collections | 3.638 | filter path |
| LOC blocks | 5.175 | filter path |
| Koleksi | 17 | `src/collections` |
| Renderer blok Astro | 32 | `web-kala/src/components/blocks` |
| Entri registry blok | 44 (≈36 unik) | `registry.ts` |
| Endpoint kustom | 1 (`preview.ts`) | `src/endpoints` |
| Migrasi | 17 | `src/migrations` |
| Unit test di `src` | 0 | pencarian `*.test.ts` |
| Skrip tes manual | 8 | `package.json` |
| Payload / Next / React | 3.91.0 / 15.4.11 / 19 | `package.json` |
| Plugin resmi dipakai | 1 (`s3Storage`) | `payload.config.ts:317` |
| 2FA / rate limit / audit / CSP | 0 | pencarian teks |

### C. Sumber eksternal

**Resmi**
- Payload — plugins (SEO, redirects, multi-tenant, MCP), access, versions, custom components.
- Ghost — Content API, JAMstack guide, batas 100 item/halaman.
- Astro — panduan CMS Ghost & WordPress.
- Puck, TinaCMS, Webstudio, GrapesJS — dokumentasi resmi.

**Sekunder (2026, untuk konteks, bukan dasar keputusan)**
- Perbandingan Strapi/Directus/Payload (Rubik, CodeCudos, Focus Reactive, LyEve).
- Ulasan Ghost & CVE (busyless, ghost-theme).
- Payload plugin ecosystem (payload.market, awesome-payload).

**Internal**
- `docs/audit-admin-cms-2026-11.md`
- `docs/rencana-perbaikan-payload-2026-12.md`
- `docs/perbandingan-mendalam-cms-inc-ghost-2026-12.md`
- `docs/referensi-desain-rencana-2026-12.md`

---

## 17. Satu halaman untuk dikirim ke stakeholder

**Pertanyaan:** bangun CMS sendiri atau ganti CMS?

**Jawaban:** tidak keduanya. Pertahankan Payload sebagai mesin, miliki lapisan konten Kala, pinjam mekanisme yang sudah terbukti.

**Angka:**
- Kode yang sudah ada: 48K baris (aset, bukan utang).
- Membangun mesin dari nol: 175–260 dev-day.
- Rencana adaptasi: 27 dev-day.
- Rasio: ± 7×.
- Celah yang harus ditutup sekarang: keamanan (2FA, audit, rate limit).

**Yang diminta:**
1. Setujui arah compose (bukan bespoke, bukan ganti CMS).
2. Setujui 27 dev-day + 2 hari keamanan.
3. Tetapkan tripwire: jika < 0,5 FTE selama 2 bulan, pindah ke WordPress penuh.
4. Jaga export contract agar keputusan ini tetap bisa dibatalkan.

**Yang tidak diminta:** anggaran untuk Puck, AI generation, atau redesign admin.
