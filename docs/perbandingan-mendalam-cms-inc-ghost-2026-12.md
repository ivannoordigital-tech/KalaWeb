# Perbandingan Mendalam Opsi CMS untuk KalaWeb (termasuk Ghost)

**Tanggal:** 10 Desember 2026
**Dokumen pendamping:** `docs/analisa-alternatif-cms-2026-12.md` (versi skor & roadmap)
**Fokus dokumen ini:** menjawab dua keluhan konkret — (1) form per halaman terlalu banyak dan tidak "general", (2) artikel tidak muncul di CMS tetapi ada di halaman — lalu membandingkan 9 opsi secara struktural, bukan hanya skor, dan menempatkan **Ghost** di posisinya yang sebenarnya.

---

## 0. Jawaban singkat soal Ghost

> **Ghost adalah alat menulis terbaik di daftar ini, dan alat pemodelan konten terburuk di daftar ini.**
>
> Ghost 6 (2026) hanya punya 6 resource: `posts`, `pages`, `tags`, `authors`, `tiers`, `settings`. Tidak ada custom post type, tidak ada custom field untuk konten (custom field yang baru dirilis di 6.76 hanya untuk **member**, bukan untuk post), tidak ada multi-site, dan Content API-nya read-only serta tidak mengembalikan draft.
>
> Artinya untuk KalaWeb, Ghost **hanya bisa menjadi mesin blog**. Ia tidak bisa menyimpan layanan, harga, area, bidan, testimoni, landing page iklan, atau blok halaman. Kalau Ghost dipasang, Anda tetap butuh CMS kedua — dan itu persis mengulang masalah "dua sumber kebenaran" yang sekarang membuat artikel terasa kacau.

Detail lengkapnya di Bagian 7.

---

## 1. Dua keluhan Anda — dibedah sampai ke kode

### 1.1 "Setiap page punya banyak inputan yang membingungkan"

Ini **bukan** sifat Payload. Ini desain koleksi `Pages` di repo ini. Bukti:

`apps/cms/src/collections/Pages.ts` — 460 baris, 16 field tingkat atas dalam 3 tab:

| Field | Untuk siapa | Masalah |
|---|---|---|
| `title`, `description`, `heroImage` | semua halaman | wajar |
| `content` (rich text) | halaman informasi | **duplikat** dengan `builder` |
| `editorMode` (builder/form) | teknis | **keputusan teknis** dilempar ke operator |
| `builder` (UI kustom) | semua | satu-satunya yang dipakai sehari-hari |
| `layout` (blocks) | mode form | **jalur kedua** untuk hal yang sama |
| `pageLayout` (default/canvas) | landing | seharusnya preset template |
| `showWhatsAppCta`, `whatsappCustomMessage` | landing | kondisi `pageType === 'landing'` |
| `refCode`, `variant`, `activePixels` | landing | kondisi `pageType === 'landing'` |
| `site`, `slug`, `pageType` | sistem | wajar |

Ditambah: `SectionSettings.tsx` (45 KB) merender **field khusus untuk 32 tipe blok**. Jadi saat operator membuka satu halaman, ia melihat:

- 3 cara mengisi konten (`content`, `builder`, `layout`),
- 1 pilihan mode editor yang tidak ia pahami,
- 6 field pelacakan iklan yang tidak relevan untuk halaman biasa,
- dan blok-blok dengan field yang berbeda-beda.

**Pembanding WordPress:** satu halaman = judul + satu area konten + meta box yang hanya muncul kalau relevan. Tidak ada "pilih editor mana". Tidak ada dua field yang saling menimpa.

**Kesimpulan:** masalahnya adalah **model konten yang menumpuk semua kemungkinan di satu form**, bukan mesinnya. Ini bisa dibereskan tanpa ganti CMS — dan harus, karena CMS mana pun akan terasa sama beratnya kalau modelnya dibiarkan begitu.

### 1.2 "Artikel tidak keluar di CMS, tapi ada di halaman"

Saya telusuri. Ada **tiga penyebab independen**, dan ketiganya nyata di kode:

**Penyebab A — halaman blog menggabungkan dua sumber.**

`apps/web-kala/src/pages/blog/index.astro:21-52`:

```js
const cmsArticles = await fetchPayloadArticles(site.id || undefined)
const markdownPosts = await getCollection('blog', ({ data }) => !data.draft)
// CMS dulu, lalu Markdown yang belum ada di CMS
const posts = [...cmsArticles, ...markdownPosts.filter(p => !cmsSlugs.has(p.slug))]
```

`apps/web-kala/src/pages/blog/[...slug].astro:24-35` juga membangun path dari **CMS + Markdown**.

Jadi jika CMS berisi 0 artikel, halaman tetap menampilkan 3 artikel dari folder `src/content/blog/*.md`. Persis seperti yang Anda lihat: **"artikel ada di page, tapi tidak ada di CMS"**.

**Penyebab B — daftar artikel di admin difilter cookie situs.**

`apps/cms/src/collections/Articles.ts:22` → `baseFilter: activeSiteFilter()`
`apps/cms/src/utilities/activeSite.ts:74-82` → filter `site equals <cookie>`

Kalau SiteSwitcher sedang di `ads` (atau artikel dibuat dengan `site = null`), artikelnya **hilang dari daftar** walaupun datanya ada. Tidak ada banner yang menjelaskan "Anda sedang melihat situs ads".

**Penyebab C — `site` tidak wajib.**

`apps/cms/src/fields/siteField.ts:11` → `required: false`.
Sementara frontend memfilter `site equals <id>` (`apps/web-kala/src/lib/payload.ts`). Artikel lama tanpa site akan **tidak pernah** muncul di build situs mana pun, tetapi tetap "ada" di database.

**Penyebab D — artikel bisa disembunyikan per role.**
`Articles.ts:24-27` → role `midwife_coordinator` tidak melihat koleksi Artikel sama sekali.

**Kesimpulan:** ini bukan bug Ghost-vs-Payload. Ini **tiga sumber kebenaran + filter tak terlihat**. Mengganti CMS tidak menghapusnya; ia hanya memindahkannya.

### 1.3 Kenapa "sangat banyak yang tidak ketahuan"

Karena tidak ada satu tempat yang menjawab: *"konten ini berasal dari mana, dan kenapa ia (tidak) tampil?"*

Yang dibutuhkan adalah **satu layar diagnosa**:

```
Sumber konten
  Artikel CMS (main)      : 0 terbit, 0 draf
  Artikel Markdown        : 3 file  ← yang tampil di /blog
  Halaman CMS             : 12
  Landing page CMS        : 4
Filter aktif
  Situs                   : ads   ← 3 artikel main tersembunyi
  Role                    : marketing
Konten tanpa situs        : 2 artikel, 1 halaman  [Perbaiki]
Build terakhir            : sukses, 10 Des 09.12
```

Ini 1 hari kerja, dan menghilangkan 80% kebingungan. Tidak ada CMS di daftar Anda yang memberi ini secara bawaan — termasuk WordPress. Ini pekerjaan "framework" yang memang harus Anda bangun.

---

## 2. Akar masalah: tiga pola yang membuat CMS terasa berat

| Pola | Di KalaWeb | Akibat | Perbaikan tanpa ganti CMS |
|---|---|---|---|
| **Monolit form** | 1 koleksi `Pages` untuk semua tipe halaman | 16 field + 32 blok tampil bersamaan | Pisahkan per template; pindahkan field ke blok; `admin.condition` + tab |
| **Sumber ganda** | CMS + Markdown untuk artikel | "ada di page, tidak di CMS" | Satu sumber; migrasi; hapus fallback di produksi |
| **Filter tak terlihat** | cookie situs + role + `_status` | dokumen "hilang" | Banner konteks + diagnostik + `site` wajib |

Ketiga pola ini **independen dari merek CMS**. WordPress menghindarinya karena modelnya sempit (post/page + meta box), bukan karena mesinnya lebih pintar.

---

## 3. Kerangka perbandingan (10 sumbu, bukan skor)

### Sumbu 1 — Di mana model data hidup

| Opsi | Lokasi schema | Tambah field tanpa deploy? | Tipe konten kustom? |
|---|---|---|---|
| Payload | TypeScript | ❌ | ✅ bebas |
| Payload + Kit | TypeScript + generator | ❌ | ✅ bebas, konsisten |
| Strapi 5 | Database (UI) | ✅ | ✅ |
| Directus 12 | Database (intropeksi) | ✅ | ✅ |
| WP Headless | Database (UI/ACF) | ✅ | ✅ CPT |
| WP penuh | Database (UI) | ✅ | ✅ CPT |
| **Ghost** | **Kode inti (fixed)** | ❌ | ❌ hanya tag/routes |
| Webstudio | File MDX/JSON | 🟡 (edit file) | 🟡 koleksi flat |
| TinaCMS | File + schema TS | ❌ | ✅ |
| GrapesJS | JSON di CMS lain | ❌ | ❌ |

**Implikasi:** "tambah field tanpa deploy" adalah keunggulan nyata Strapi/Directus/WP — dan justru **sumber masalah** kalau tanpa tata kelola (setiap orang bisa menambah field, form membengkak). Untuk KalaWeb, model konten justru sebaiknya **stabil**; yang perlu fleksibel adalah halaman, bukan tabel.

### Sumbu 2 — Beban kognitif per layar

| Opsi | Cara menyembunyikan field tak relevan | Hasil untuk bidan |
|---|---|---|
| Payload (sekarang) | `condition` dipakai 5×, belum sistematis | Berat |
| **Payload + Kit** | Template memilih field set; tab; mode sederhana | Ringan |
| Strapi | Content-type terpisah; dynamic zone | Sedang |
| Directus | Koleksi terpisah; field grouping | Sedang |
| WP | Meta box per CPT; conditional plugins | Ringan |
| **Ghost** | **Modelnya memang cuma 8 field** | **Sangat ringan** |
| Webstudio | Kanvas, bukan form | Ringan (tapi bukan konten terstruktur) |
| Tina | Form per koleksi | Sedang |
| GrapesJS | Panel properti per komponen | Sedang-berat |

**Pelajaran penting dari Ghost:** admin terasa mudah bukan karena editornya, tetapi karena **tidak ada yang bisa diisi selain yang relevan**. Anda bisa meniru 80% efek ini di Payload dengan menyembunyikan, bukan dengan pindah.

### Sumbu 3 — Alur artikel (draft → preview → jadwal → review → terbit)

| Opsi | Draft | Preview draft | Jadwal | Review medis | Revisi | Role |
|---|---|---|---|---|---|---|
| Payload sekarang | ✅ | 🟡 (token/401) | ✅ | ✅ field reviewer | ✅ 25 versi | ✅ 7 |
| Payload + Kit | ✅ | ✅ satu tombol | ✅ | ✅ + checklist | ✅ | ✅ |
| Strapi 5 | ✅ | ✅ | 🟡 plugin | 🟡 custom | ✅ content history | ✅ |
| Directus | ✅ | 🟡 | 🟡 | 🟡 | ✅ | ✅ |
| WP Headless | ✅ | 🟡 (SSR + app password) | ✅ | 🟡 ACF | ✅ | ✅ |
| **Ghost** | ✅ | ❌ **Content API tidak mengembalikan draft** | ✅ | ❌ | ✅ | ✅ 5 role |
| Webstudio | 🟡 | ✅ | ❌ | ❌ | 🟡 | ❌ |
| Tina | ✅ | ✅ | ❌ | ❌ | 🟡 Git | 🟡 |
| GrapesJS | ❌ | — | ❌ | ❌ | ❌ | ❌ |

**Catatan Ghost:** preview draft hanya bisa lewat Admin API dengan integration admin key — bukan Content API. Ini bisa dibuat, tetapi menambah lapisan kustom yang sama seperti yang sekarang Anda keluhkan di Payload.

### Sumbu 4 — Page building

| Opsi | Jenis | Kebebasan layout | Cocok untuk |
|---|---|---|---|
| Payload sekarang | Daftar blok + panel field | Sedang | 32 blok Kala |
| Payload + Puck | Kanvas drag-drop | Tinggi | landing page |
| Strapi | Dynamic Zone | Sedang | konten terstruktur |
| Directus | ❌ | — | — |
| WP Headless | Gutenberg (blok) | Sedang | artikel & halaman |
| WP penuh | Gutenberg + page builder | Tinggi | semua |
| Ghost | **Rich text + cards** | **Rendah** | artikel, bukan landing |
| Webstudio | Kanvas CSS penuh | Sangat tinggi | situs marketing |
| Tina | Blok terdefinisi | Sedang | halaman komponen |
| GrapesJS | Kanvas HTML/CSS | Sangat tinggi | landing bebas |

**Implikasi:** Ghost **tidak bisa** menggantikan builder landing page. Cards-nya (gallery, embed, callout) bukan layout builder; tidak ada kolom, grid, atau hero kustom.

### Sumbu 5 — Konten terstruktur (layanan, harga, area, bidan, testimoni)

| Opsi | Kemampuan | Catatan |
|---|---|---|
| Payload | ✅ 18 koleksi, relasi, validasi | sudah ada |
| Strapi | ✅ | perlu rebuild |
| Directus | ✅✅ (terbaik) | tapi tanpa builder |
| WP + ACF | ✅ | ACF Pro untuk field lanjutan |
| **Ghost** | ❌ | hanya post/page/tag |
| Webstudio | 🟡 koleksi flat | tanpa relasi |
| Tina | ✅ | via file |
| GrapesJS | ❌ | bukan CMS |

**Ini pembeda terbesar Ghost:** 5 dari 6 koleksi inti Kala (Services, ServiceAreas, Midwives, Testimonials, FAQ) tidak punya padanan di Ghost. Anda harus mengarang lewat tag internal + `routes.yaml` — fragile, tanpa validasi, dan tidak bisa direlasikan.

### Sumbu 6 — Multi-site

| Opsi | Dukungan | Realita |
|---|---|---|
| Payload | ✅ | koleksi `Sites` + cookie + build per `SITE_SLUG` (sudah jalan) |
| Strapi | ❌/🟡 | plugin/kustom |
| Directus | 🟡 | multi-tenant = instance/DB terpisah |
| WP | ✅ Multisite | tetapi mapping build per domain tetap kustom |
| **Ghost** | ❌ | **satu domain per instalasi**; Ghost(Pro) satu site per langganan |
| Webstudio | ❌ | project terpisah |
| Tina | ❌ | repo/branch |
| GrapesJS | ❌ | Anda yang bangun |

Ghost secara eksplisit menolak multi-domain: `url` satu per publikasi, dan permintaan domain lain akan di-redirect. Untuk `main` + `ads` Anda butuh dua instalasi Ghost + dua MySQL.

### Sumbu 7 — Kecocokan dengan Astro static + Cloudflare

| Opsi | Integrasi | Gesekan |
|---|---|---|
| Payload | REST/GraphQL saat build | sudah terpasang |
| Strapi | REST/GraphQL | sama |
| Directus | REST/GraphQL | sama |
| WP Headless | REST/WPGraphQL, loader resmi Astro | blok → komponen |
| **Ghost** | Content API resmi, klien resmi, panduan Astro resmi | **HTML utuh**, draft tak tersedia, 100/halaman |
| Webstudio | ❌ menggantikan Astro | — |
| Tina | GraphQL lokal/cloud | butuh SSR untuk visual edit |
| GrapesJS | JSON/HTML | output bukan komponen |

Ghost + Astro secara teknis **paling mudah** dari semua opsi non-Payload: `@tryghost/content-api`, `getStaticPaths`, `set:html`. Tapi Anda harus membangun ulang sitemap, OG, routing tag/author, dan pagination (Ghost 6 menghapus `limit=all`).

### Sumbu 8 — Media

| Opsi | Folder | Crop | Optimasi | Catatan |
|---|---|---|---|---|
| Payload | 🟡 | 🟡 | via R2/sharp | alt wajib (bagus) |
| Strapi | ✅ | ✅ | ✅ | |
| Directus | ✅ | ✅ | 🟡 | |
| WP | ✅✅ | ✅ | plugin | terbaik |
| **Ghost** | 🟡 | 🟡 | ✅ otomatis | URL absolut ke origin Ghost |
| Webstudio | ✅ | ✅ | ✅ | |
| Tina | 🟡 | ❌ | ❌ | self-host kehilangan media Git |

### Sumbu 9 — Otomasi/AI

| Opsi | API | MCP | Catatan |
|---|---|---|---|
| Payload | REST/GraphQL/Local | ✅ (sudah ada tool) | paling siap untuk agent |
| Strapi | REST/GraphQL | ✅ bawaan | |
| Directus | REST/GraphQL/WS | ✅ bawaan | |
| WP | REST/WPGraphQL | 🟡 plugin | |
| **Ghost** | Content (read-only) + Admin | ❌ | tidak ada MCP resmi |
| Webstudio | MCP | ✅ | untuk membangun situs |
| Tina | GraphQL | ❌ | |
| GrapesJS | — | ❌ | |

### Sumbu 10 — Operasional, keamanan, biaya, migrasi

| Opsi | Yang dioperasikan | Biaya | Risiko utama | Migrasi dari sekarang |
|---|---|---|---|---|
| Payload | VPS + PG + R2 + CF | rendah | bug glue | — |
| Payload + Kit | sama | rendah | disiplin Kit | 15–25 hari |
| Strapi | + service + PG | rendah-sedang | upgrade mayor (4 EOL Apr 2026) | 45–70 hari |
| Directus | + service + DB + lisensi | sedang | ambang lisensi | 55–80 hari |
| WP Headless | + PHP + plugin + JS | rendah-sedang | keamanan plugin, dua sistem | 35–55 hari |
| WP penuh | + PHP + plugin | rendah | sama | 30–50 hari |
| **Ghost** | + Node + MySQL | rendah (Pro $15/bln) | CVE-2026-26980 (SQLi unauth, dilaporkan pada rilis 3.24–6.19; diperbaiki 6.19.1), patch mandiri | 20–30 hari **untuk blog saja** |
| Webstudio | cloud/self-host | rendah | tinggalkan Astro | 35–60 hari |
| Tina | TinaCloud/self-host | $29/bln 3 user | model Git | 45–70 hari |
| GrapesJS | + builder | rendah | hanya builder | 35–55 hari |

---

## 4. "Kalau KalaWeb dibangun di X" — pemetaan konkret

| Opsi | Struktur yang akan ada | Editor harian | Yang hilang | Waktu |
|---|---|---|---|---|
| **Payload + Kit** | 4 template + blok + 12 koleksi (dikurangi) | pilih template → isi blok | — | 2–4 minggu |
| Strapi | 12 content type + dynamic zone | form per tipe | multi-site, builder, SEO engine | 6–8 minggu |
| Directus | tabel SQL + Flows | admin data | page builder, editorial | 8–10 minggu |
| WP Headless | CPT + ACF + 32 blok → Astro | Gutenberg | tracking, MCP, multi-site build | 6–9 minggu |
| WP penuh | theme + plugin | Gutenberg | Astro, CWV, custom tracking | 6–10 minggu |
| **Ghost** | posts + pages + tags | editor Ghost | **semua konten terstruktur**, builder, multi-site | 4–6 minggu (blog saja) |
| Webstudio | halaman kanvas | kanvas | Astro, CMS, workflow | 8–10 minggu |
| Tina | MDX di Git | klik-edit | relasi, workflow, multi-site | 8–10 minggu |
| GrapesJS | JSON di Payload | kanvas | — (hanya builder) | 6–8 minggu |

---

## 5. Yang paling sering rusak lebih dulu (failure modes)

| Opsi | Rusak pertama kali di |
|---|---|
| Payload (tanpa Kit) | preview & publish tidak sinkron; form membengkak; sumber ganda |
| Payload + Kit | Kit tidak dipakai konsisten; blok baru tanpa tes |
| Strapi | multi-site & page builder harus dikarang; upgrade mayor |
| Directus | tidak ada halaman; semua layout jadi kode |
| WP Headless | plugin yang mencetak HTML; preview draft; dua sistem |
| WP penuh | performa & keamanan plugin; kehilangan otomasi |
| **Ghost** | konten yang tidak muat di model (layanan/harga/area/landing); draft preview; satu domain |
| Webstudio | batas Content Engine; tidak ada workflow; multi-site |
| Tina | konflik Git & rebuild; self-host kehilangan fitur |
| GrapesJS | output HTML/CSS tidak cocok dengan komponen/token |

---

## 6. Perbandingan head-to-head yang paling relevan untuk Anda

### 6.1 Payload vs Ghost (untuk artikel)

| Aspek | Payload | Ghost |
|---|---|---|
| Model artikel | bebas (reviewer, disclaimer, CTA, relasi bidan) | fixed (title, excerpt, body, tags, authors, SEO) |
| Editor | Lexical, cukup | **lebih halus & fokus** |
| Preview draft | ada, perlu diperbaiki | **tidak ada di Content API** |
| Jadwal | ✅ | ✅ |
| Multi-site | ✅ | ❌ |
| Konten terstruktur | ✅ | ❌ |
| Ops | VPS + PG | VPS + MySQL |
| Keamanan | tanggung jawab Anda | CVE Content API 2026, patch mandiri |

**Kesimpulan:** Ghost menang di **pengalaman menulis**, kalah total di **model konten**. Jika yang Anda inginkan hanyalah "menulis artikel terasa enak", Ghost adalah guru yang bagus — **tiru kesederhanaannya**, jangan ganti mesinnya.

### 6.2 Ghost vs WordPress (jika hanya untuk blog)

| Aspek | Ghost | WordPress |
|---|---|---|
| Editor | modern, fokus | Gutenberg, familiar |
| Custom field artikel | ❌ | ✅ ACF |
| Plugin SEO | 🟡 bawaan terbatas | ✅ Yoast/Rank Math |
| Multi-site | ❌ | ✅ |
| Keamanan | 1 CVE kritis 2026 | permukaan plugin luas |
| Ops | Node + MySQL | PHP + MySQL |
| Headless preview | ❌ Content API | 🟡 butuh SSR |

**Kesimpulan:** untuk blog Kala yang butuh field medis (reviewer, STR, disclaimer, tanggal tinjau), WordPress + ACF lebih tepat daripada Ghost. Ghost lebih tepat kalau Anda ingin newsletter/analytics dan tidak butuh field tambahan.

### 6.3 Payload vs Strapi (jika ingin form lebih rapi)

| Aspek | Payload | Strapi |
|---|---|---|
| Schema | kode | UI |
| Multi-site | ✅ | ❌ |
| Page builder | ada (perlu dirapikan) | dynamic zone |
| Admin | generik | lebih "produk" |
| Migrasi | — | 45–70 hari |

**Kesimpulan:** Strapi menyelesaikan "ubah field tanpa deploy", tetapi **membuang multi-site & builder** yang sudah jadi. Bukan pertukaran yang baik sekarang.

---

## 7. Ghost secara mendalam

### 7.1 Apa yang Ghost lakukan dengan sangat baik

1. **Editor** — rich text + cards yang rapi, fokus menulis, tanpa panel properti.
2. **Alur terbit** — draft, jadwal, revisi, role (Owner/Admin/Editor/Author/Contributor), preview di tema.
3. **Bawaan penerbit** — sitemap, OG, Twitter card, RSS, analytics first-party (Ghost 6), newsletter, ActivityPub, komentar.
4. **Performa** — tema Handlebars ringan; CWV biasanya lebih baik dari WP.
5. **Kesederhanaan operasional** — satu Node + MySQL, CLI `ghost install`, update relatif mulus.

### 7.2 Batas keras Ghost (2026)

| Batas | Detail | Dampak untuk Kala |
|---|---|---|
| Resource tetap | posts, pages, tags, authors, tiers, settings | tidak bisa Services/Areas/Midwives/Testimonials |
| Tanpa custom field konten | masih benar di 2026 | reviewer medis, STR, disclaimer, CTA tidak bisa disimpan |
| Tanpa custom post type | routes.yaml + tag = workaround rapuh | konten bisa "hilang" dari site karena filter |
| Satu domain per instalasi | `url` tunggal, domain lain redirect | multi-site butuh 2 instalasi + 2 DB |
| Content API read-only | draft tidak tersedia | preview draft butuh Admin API |
| Max 100/halaman | `limit=all` dihapus di 6.0 | build harus paginasi |
| Memberships/newsletter headless | tidak kompatibel | kehilangan nilai utama Ghost |
| Ekosistem tema | Handlebars, bukan React/Astro | desain harus ditulis ulang |
| Keamanan | CVE-2026-26980 SQLi unauth (dilaporkan pada 3.24–6.19, diperbaiki 6.19.1) | self-hoster harus rajin patch |

### 7.3 Kapan Ghost masuk akal untuk Kala

Hanya dalam satu skenario: **"blog-only"**, yaitu:

- Ghost berdiri sendiri di `blog.kalababyspa.com` (atau `/blog` via proxy).
- Payload tetap mengelola layanan, area, bidan, landing page.
- Astro tetap untuk situs utama.

Tetapi itu berarti **tiga sistem** (Astro + Payload + Ghost) dan dua editor. Anda menambah kompleksitas untuk mendapatkan editor yang lebih enak — persis trade-off yang Anda keluhkan sekarang.

**Verdict Ghost:** 2,83/5 sebagai CMS penuh; ±4,2/5 sebagai modul blog murni. Untuk KalaWeb, **tidak direkomendasikan** kecuali blog dipisah total dan konten terstruktur tetap di tempat lain.

---

## 8. Skor (lampiran, bukan dasar keputusan)

| Kriteria (bobot) | Payload | +Kit | Strapi | Directus | WP Head | Ghost | Webstudio | Tina | GrapesJS |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Non-teknis (20) | 2,5 | 4,0 | 4,0 | 4,5 | 5,0 | 4,0 | 4,5 | 3,5 | 3,0 |
| Page builder (15) | 3,5 | 4,5 | 2,5 | 1,5 | 3,0 | 1,0 | 5,0 | 4,0 | 4,5 |
| Artikel/SEO (15) | 3,0 | 3,5 | 4,0 | 3,5 | 5,0 | 4,5 | 2,5 | 3,0 | 1,0 |
| Astro/CF (10) | 4,0 | 4,0 | 4,0 | 4,0 | 3,0 | 4,0 | 1,0 | 3,0 | 2,5 |
| Multi-site (10) | 4,0 | 4,0 | 1,5 | 2,0 | 4,0 | 1,0 | 1,0 | 1,0 | 2,0 |
| Biaya migrasi (15) | 5,0 | 3,5 | 1,5 | 1,5 | 1,0 | 2,0 | 0,5 | 1,5 | 2,0 |
| Operasional (10) | 3,0 | 3,0 | 3,0 | 3,0 | 1,5 | 3,0 | 4,0 | 2,5 | 3,0 |
| Otomasi/AI (5) | 4,0 | 4,5 | 4,0 | 4,0 | 2,5 | 2,0 | 3,5 | 2,0 | 2,0 |
| **/5** | **3,53** | **3,85** | **3,05** | **2,98** | **3,33** | **2,83** | **2,88** | **2,73** | **2,58** |

---

## 9. Pohon keputusan

```
Apa yang paling menyakitkan?
│
├─ "Bidan tidak bisa menulis & menerbitkan artikel"
│   ├─ dan butuh field medis (reviewer, STR, disclaimer)  → perbaiki Payload (Kit) / WP+ACF
│   ├─ dan hanya butuh menulis + newsletter               → Ghost (blog-only)
│   └─ dan tidak mau developer sama sekali                → WordPress penuh
│
├─ "Landing page iklan susah disusun"
│   ├─ tetap di Astro + desain Kala    → Puck / builder Payload dirapikan
│   └─ bebas HTML/CSS                  → Webstudio / GrapesJS (dengan biaya integrasi)
│
├─ "Form CMS membingungkan, field terlalu banyak"
│   └─ itu desain model, bukan merek  → refactor Pages + condition + template
│
├─ "Marketing ingin tambah field sendiri"
│   └─ Strapi / Directus / WP (tapi kehilangan multi-site/builder)
│
└─ "Saya tidak mau merawat kode kustom lagi"
    └─ WordPress penuh (bukan headless)
```

---

## 10. Rencana 14 hari yang menjawab kedua keluhan (tanpa migrasi)

### Hari 1–2 — Hentikan "artikel hantu"

1. `site` artikel: wajib, default situs aktif; backfill yang `null` (`audit:backfill` sudah ada).
2. Banner konteks di daftar: **"Situs: ads — 3 artikel main tersembunyi. Ganti ke Semua situs."**
3. Hapus fallback Markdown dari produksi **setelah** `npm run import:articles` berhasil; atau tandai kartu "dari file" + banner admin.
4. Tambah tes: `0 artikel CMS + 3 file` → halaman **tidak boleh** diam-diam menampilkan 3 artikel; build harus gagal atau menampilkan peringatan.

### Hari 3–5 — Rampingkan `Pages`

1. Hapus `editorMode`; satu jalur editor (builder).
2. Pindahkan `heroImage`/`description` ke blok `Hero`/`Heading`; `content` rich text jadi `RichTextBlock`.
3. `pageLayout`, CTA, `refCode`, `variant`, `activePixels` → tab **"Pengaturan Iklan"** yang hanya muncul untuk `pageType = landing`.
4. Hasil: halaman biasa = **judul, slug, situs, SEO, blok**. Tidak ada field iklan.

### Hari 6–8 — Template & guardrail

1. 4 template: Artikel, Landing Ads, Layanan, Area.
2. `admin.condition` untuk setiap field yang tersisa.
3. Checklist publish 5 item (meta, alt, CTA, disclaimer, reviewer).
4. Mode sederhana untuk role `author`/`midwife_coordinator`.

### Hari 9–11 — Diagnostik & kontrak

1. Layar **"Sumber Konten"** (CMS vs Markdown vs draft; filter aktif).
2. `kit:check`: registry parity, renderer yatim, alt, link, field tanpa label.
3. `kit:e2e`: publish tiap template → assert halaman.

### Hari 12–14 — Evaluasi

Ukur: waktu terbit artikel, jumlah bug "tersimpan tapi tidak tayang", jumlah field terlihat per halaman.

**Target:** halaman biasa ≤ 7 input + blok; artikel terbit < 10 menit; 0 konten "hantu".

---

## 11. Kesimpulan

1. **Ghost bukan jawaban untuk KalaWeb.** Ia hanya bisa menjadi blog; semua konten terstruktur, builder, dan multi-site tetap harus di tempat lain — menambah sistem, bukan mengurangi.
2. **Keluhan "banyak inputan" valid, dan itu desain `Pages`, bukan Payload.** 16 field + 32 blok + 3 cara mengisi konten di satu form. WordPress terasa mudah karena modelnya sempit, bukan karena mesinnya ajaib.
3. **"Artikel tidak keluar di CMS" punya tiga penyebab yang bisa ditunjuk di kode**: fallback Markdown, filter cookie situs, dan `site` opsional.
4. **Urutan yang benar:** rapikan model + tampilkan sumber konten + bangun guardrail (14 hari). Setelah itu, jika masih tidak nyaman, baru pertimbangkan hybrid WordPress/Ghost untuk blog — dengan data yang sudah bersih, sehingga migrasi pun lebih murah.
