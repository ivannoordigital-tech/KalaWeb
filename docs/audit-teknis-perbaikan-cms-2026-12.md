# Audit Teknis & Rencana Perbaikan CMS KalaWeb

**Tanggal:** 10 Desember 2026
**Basis:** pembacaan kode `apps/cms` dan `apps/web-kala` pada commit saat ini, ditambah pengukuran langsung.
**Cakupan:** cacat teknis CMS — kebenaran data, model form, akses, keamanan, alur publish, kontrak blok, observability, performa build.
**Di luar cakupan:** pemilihan merek CMS, lisensi, biaya, struktur organisasi, keputusan migrasi. Dokumen ini tidak membahas hal-hal itu.

---

## 1. Metode

1. **Baca kode, bukan dokumen lama.** Setiap temuan punya `file:line`.
2. **Ukur yang bisa diukur.** LOC, jumlah koleksi, jumlah field, jumlah kondisi, jumlah renderer.
3. **Bedakan bug vs desain.** Kalau perilaku itu disengaja, ditulis "perlu verifikasi", bukan "bug".
4. **Setiap perbaikan punya acceptance criteria (AC) yang bisa diuji.**
5. **Tidak ada perbaikan tanpa rollback.**

---

## 2. Ringkasan temuan

| Severity | Jumlah | Definisi |
|---|---:|---|
| **P0** | 4 | Menyebabkan konten hilang/tidak tayang, atau risiko keamanan langsung |
| **P1** | 8 | Menyebabkan data tidak konsisten, konten terpotong, atau alur kerja putus |
| **P2** | 4 | Menyebabkan regresi sulit dideteksi atau biaya perawatan naik |

| ID | Severity | Temuan | Area |
|---|---|---|---|
| CMS-001 | **P0** | Artikel "hantu": halaman membaca CMS + Markdown sekaligus | Sumber konten |
| CMS-002 | **P0** | Tiga jalur isi halaman (`content`, `builder`, `layout`) + `editorMode` | Model |
| CMS-003 | **P0** | `site` opsional + filter cookie tak terlihat | Data/multi-site |
| CMS-004 | **P0** | Tidak ada 2FA, rate limit, audit log, CSP | Keamanan |
| CMS-005 | P1 | Konten terpotong diam-diam di `limit=100` | Build |
| CMS-006 | P1 | `siteQuery` kosong = tanpa filter → konten lintas situs | Data isolasi |
| CMS-007 | P1 | `LandingPages` ganda + dua jalur baca di `/sales` | Sumber konten |
| CMS-008 | P1 | `Pages` tidak membuat redirect saat slug berubah (Articles punya) | Routing |
| CMS-009 | P1 | Preview: token di query string, dua jalur, tanpa single-use | Publish |
| CMS-010 | P1 | Penyembunyian field tidak sistematis (5 `condition` untuk 16 field + 32 blok) | Model |
| CMS-011 | P1 | Kontrak blok tersebar di 4 tempat tanpa assertion renderer | Kontrak |
| CMS-012 | P1 | Role `midwife_coordinator` tidak bisa mengelola artikel — perlu verifikasi niat | Akses |
| CMS-013 | P2 | 0 unit test untuk 48K baris | Test |
| CMS-014 | P2 | Query `depth=3` + `limit=100` membengkakkan payload build | Performa |
| CMS-015 | P2 | Deploy punya status nyata, tetapi tanpa retry/notifikasi gagal | Operasional |
| CMS-016 | P2 | Media: `alt` wajib & `imageSizes` ada, tetapi aset legacy tak diaudit | Media |

### 2.1 Provenance tiap perbaikan

Kolom **Jenis** memisahkan tiga hal yang sering dicampur:

- **Bug internal** — cacat di repo ini. Tidak "diadaptasi" dari mana pun; diperbaiki karena salah.
- **Native Payload** — primitif yang sudah ada di mesin, tinggal dipakai.
- **Adaptasi mekanisme** — pola dari CMS lain yang diterjemahkan ke primitif Payload.
- **Praktik engineering** — bukan fitur CMS; disiplin kerja.

| ID | Perbaikan | Jenis | Diadaptasi dari | Kenapa diadaptasi | Harapan (terukur) |
|---|---|---|---|---|---|
| CMS-001 | Satu sumber artikel | **Adaptasi** | WordPress (satu post type = satu sumber) + Ghost (satu model konten) | Dua sumber membuat halaman bisa menampilkan konten yang tidak ada di CMS; gejala tidak bisa dibedakan dari bug | CMS 0 artikel → build **gagal**, bukan diam-diam merender Markdown; 3 artikel → tepat 3 |
| CMS-002 | Satu jalur isi halaman | **Native Payload** + adaptasi | WordPress (judul + satu area konten) + Gutenberg (blok sebagai isi) | Tiga jalur (`content`/`builder`/`layout`) menyimpan data yang tidak terlihat saat mode berganti | Tidak ada halaman dengan dua field isi yang bisa diedit; HTML migrasi identik 100% |
| CMS-003 | `site` wajib + banner konteks | **Bug internal** + adaptasi | Directus (field wajib + filter terlihat) + WordPress Multisite (nama situs di admin bar) | Dokumen tanpa `site` tidak pernah muncul di situs mana pun **dan** tidak muncul di daftar saat situs lain aktif | 0 dokumen `site=null`; create tanpa pilih site → terisi otomatis; list menampilkan jumlah dokumen tersembunyi |
| CMS-004 | 2FA, rate limit, audit log, CSP | **Adaptasi** | WordPress (2FA plugin, Site Health) + praktik keamanan standar | Empat kontrol dasar tidak ada sama sekali pada aplikasi yang menyimpan data klien | Login role teknis tanpa TOTP ditolak; 6 gagal → 429; setiap perubahan tercatat |
| CMS-005 | Paginasi query | **Bug internal** + adaptasi | Ghost 6 (batas 100/halaman → wajib paginasi) + WordPress (query pagination) | `limit=100` tanpa loop membuat konten ke-101 hilang tanpa error | 150 artikel uji → 150 halaman; jika belum paginasi → build gagal |
| CMS-006 | `siteQuery` wajib | **Bug internal** | Directus (scope permission eksplisit) | `siteId` kosong menghasilkan string kosong = **tanpa filter** = konten lintas situs tercampur | Build tanpa `site.id` gagal; build `ads` tidak memuat slug `main` |
| CMS-007 | Hapus `LandingPages` | **Bug internal** + adaptasi | WordPress (satu konsep = satu post type) | Tiga sumber untuk satu URL (`Pages`, `LandingPages`, `fallbackCampaigns`) | Setiap slug `/sales/*` punya tepat 1 dokumen; 0 referensi legacy di runtime |
| CMS-008 | Redirect saat slug berubah | **Bug internal** + adaptasi | WordPress (Redirection/Yoast) + `@payloadcms/plugin-redirects` | `Articles` sudah punya hook; `Pages` tidak → ubah slug = 404 permanen | Ubah slug → dokumen redirect dibuat; URL lama 301; tidak ada redirect ganda |
| CMS-009 | Preview via cookie | **Adaptasi** | WordPress (preview sesi, bukan URL publik) + preview native Payload | Token di query bocor lewat log akses, referrer, dan riwayat browser | URL akhir tanpa token; token sekali pakai → percobaan kedua 401 |
| CMS-010 | Fieldset + `condition` | **Adaptasi** + native | WordPress (meta box kondisional) + Strapi (field grouping) + `admin.condition` Payload | Hanya 5 `condition` untuk 16 field; field iklan tetap muncul di halaman biasa | Halaman standard ≤ 7 input; field iklan hanya muncul untuk `landing` |
| CMS-011 | Manifest blok tunggal | **Adaptasi** + native | Strapi (content-type sebagai sumber tunggal) + `payload generate:types` | Kontrak tersebar di 4 tempat; parity tidak memeriksa renderer | Tambah blok tanpa renderer → CI merah dengan nama slug; 0 renderer yatim |
| CMS-012 | Tes matriks role | **Bug internal** + adaptasi | WordPress capabilities + RBAC baseline | Matriks role di dokumen dan di kode bisa berbeda tanpa terdeteksi | Tabel role = hasil tes otomatis; tidak ada eskalasi role |
| CMS-013 | Unit test inti | **Praktik engineering** | Bukan dari CMS | 0 tes untuk 48K baris dan 17 migrasi; regresi tidak terdeteksi | `npm test` < 30 detik; 5 fungsi berisiko punya ≥ 3 kasus |
| CMS-014 | `depth` + `populate` | **Praktik engineering** + native | Directus (pemilihan field eksplisit) | `depth=3` + 10 fetcher memuat relasi yang belum tentu dirender | Build ≥ 20% lebih cepat atau payload turun ≥ 30%, tanpa field hilang |
| CMS-015 | Retry + notifikasi deploy | **Adaptasi** | Directus Flows (observability & alert) + Cloudflare API | Status nyata sudah ada, tetapi kegagalan tidak pernah memberi tahu siapa pun | Build gagal → notifikasi < 1 menit; retry mencatat deployment id baru |
| CMS-016 | Audit media legacy | **Adaptasi** | WordPress Media Library + konsep image processing Ghost | Aturan `alt` wajib baru berlaku untuk aset baru; aset lama tidak diaudit | 0 media tanpa `alt` dan 0 gambar 404 pada 50 halaman teratas |

**Rekap provenance:**

| Jenis | Jumlah | ID |
|---|---:|---|
| Bug internal murni | 3 | CMS-003, CMS-006, CMS-008 |
| Bug internal + adaptasi | 5 | CMS-001, CMS-005, CMS-007, CMS-012, CMS-016 |
| Adaptasi mekanisme | 5 | CMS-004, CMS-009, CMS-010, CMS-011, CMS-015 |
| Native Payload / praktik | 3 | CMS-002, CMS-013, CMS-014 |

**Catatan penting:** 8 dari 16 perbaikan berakar pada **cacat di repo ini**, bukan pada kekurangan CMS lain. Memaksakan narasi "adaptasi" untuk kedelapan item itu akan mengaburkan akar masalah — dan membuat perbaikan terlihat seperti penambahan fitur, padahal sebenarnya penutupan bug.

---

## 3. Register temuan

### CMS-001 — Artikel "hantu" (P0)

**Gejala:** artikel tampil di `/blog`, tetapi tidak ada di daftar CMS.

**Bukti:**

| File | Baris | Isi |
|---|---:|---|
| `apps/web-kala/src/pages/blog/index.astro` | 21–52 | `cmsArticles` digabung `getCollection('blog')` |
| `apps/web-kala/src/pages/blog/[...slug].astro` | 24–35 | `getStaticPaths` dibangun dari CMS **dan** Markdown |

**Akar masalah:** halaman tidak punya satu sumber. Jika CMS kosong, Markdown tetap dirender — sehingga "konten ada di halaman" adalah perilaku normal, bukan bukti CMS bekerja.

**Perbaikan (berurutan, tidak boleh dibalik):**

1. Jalankan `npm run import:articles` (dry-run dulu), verifikasi 3 slug identik.
2. Tambahkan flag `ARTICLES_CMS_ONLY`.
3. Saat flag aktif: hapus fallback runtime; jika CMS mengembalikan 0 artikel terbit, **build gagal** dengan pesan eksplisit.
4. Arsipkan `src/content/blog/*.md` (jangan dihapus; pindahkan ke `content-archive/`).

**AC:**

- CMS berisi 0 artikel + flag aktif → build exit ≠ 0, pesan menyebut koleksi `articles`.
- CMS berisi 3 artikel → `/blog` menampilkan tepat 3, tanpa duplikat slug.
- Matikan flag → perilaku lama kembali (rollback terbukti).

**Estimasi:** 1 dev-day.

---

### CMS-002 — Tiga jalur isi halaman (P0)

**Gejala:** operator melihat tiga cara mengisi konten dan satu pilihan mode teknis.

**Bukti:**

| Field | `Pages.ts` | Masalah |
|---|---:|---|
| `content` (richText) | ±L247 | Isi jalur 1 |
| `builder` (UI kustom) | ±L271 | Isi jalur 2 |
| `layout` (blocks) | ±L281 | Isi jalur 3 |
| `editorMode` | ±L257 | Menentukan mana yang tampil |

`condition` yang ada hanya bergantung pada `editorMode` (`L277`, `L285`) — artinya **data di jalur yang tidak aktif tetap tersimpan tetapi tidak terlihat**. Ini bukan sekadar UX: ini risiko kehilangan data saat mode diganti.

**Akar masalah:** migrasi bertahap yang tidak pernah diselesaikan. Tiga jalur dibiarkan hidup bersama.

**Perbaikan:**

1. Tetapkan `layout` sebagai satu-satunya isi.
2. Migrasi `content` → blok `richText` (dry-run + diff HTML per halaman).
3. `content` menjadi read-only khusus `superadmin`, label "Arsip (jangan diedit)".
4. Hapus `editorMode`; builder selalu aktif.
5. Setelah 1 rilis tanpa keluhan, hapus field `content` dan migrasi kolomnya.

**AC:**

- Tidak ada halaman dengan dua field isi yang bisa diedit.
- Migrasi: HTML sebelum = HTML sesudah untuk 100% halaman uji.
- Rollback: restore kolom `content` dari backup ≤ 30 menit.

**Estimasi:** 1,5 dev-day.

---

### CMS-003 — `site` opsional + filter tak terlihat (P0)

**Gejala:** dokumen "hilang" dari daftar admin.

**Bukti:**

| File | Baris | Isi |
|---|---:|---|
| `apps/cms/src/fields/siteField.ts` | 11 | `required: false` |
| `apps/cms/src/collections/Articles.ts` | 22 | `baseFilter: activeSiteFilter()` |
| `apps/cms/src/utilities/activeSite.ts` | 74–82 | filter `site equals <cookie>` |

**Akar masalah:** kepemilikan dokumen tidak wajib, sementara daftar difilter oleh cookie. Kombinasi ini membuat dokumen tanpa `site` tidak pernah muncul di situs mana pun dan tidak muncul di daftar saat situs lain aktif.

**Perbaikan (urutan ketat):**

1. **Backfill dulu** — perluas `audit:backfill` untuk mengisi `site` kosong dari relasi atau `main`.
2. **Default hook** — `beforeValidate`: jika kosong, isi dari situs aktif request.
3. **Baru** ubah `required: true`.
4. **Banner konteks** di list view: `Situs: ads · 3 dokumen main tersembunyi · [Ganti]`.

Urutan ini penting: menaikkan `required` sebelum backfill akan memblokir edit dokumen lama.

**AC:**

- 0 dokumen konten dengan `site = null` (query SQL).
- Create artikel tanpa memilih site → tersimpan dengan situs aktif.
- List menampilkan jumlah dokumen di situs lain dan tombol ganti.

**Estimasi:** 1 dev-day.

---

### CMS-004 — Keamanan dasar belum ada (P0)

**Bukti (pencarian teks di `apps/cms/src`):**

| Kontrol | Hasil |
|---|---:|
| 2FA/TOTP | 0 |
| Rate limit | 0 |
| Audit log | 0 |
| CSP / security headers | 0 |

Ini bukan kekurangan fitur; ini **permukaan serangan** pada aplikasi yang menyimpan data klien.

**Perbaikan:**

1. **2FA** untuk role `superadmin`, `operator`, `seo`, `automation` (TOTP, backup code).
2. **Rate limit** pada login, reset password, dan endpoint preview.
3. **Audit log** untuk create/update/delete di `Users`, `Articles`, `Pages`, `Sites`, plus event login.
4. **CSP + header** (`X-Content-Type-Options`, `Referrer-Policy`, `frame-ancestors`).
5. Rotasi `PAYLOAD_SECRET` dan `PREVIEW_SECRET`; pastikan tidak ada di repo.

**AC:**

- Login tanpa kode TOTP ditolak untuk role wajib 2FA.
- 6 percobaan login gagal berturut-turut → 429 dengan `Retry-After`.
- Setiap perubahan dokumen muncul di audit log dengan user, waktu, diff field.
- Header keamanan terverifikasi di response produksi.

**Estimasi:** 2 dev-day.

---

### CMS-005 — Konten terpotong diam-diam di 100 (P1)

**Bukti:**

| File | Baris | Query |
|---|---:|---|
| `apps/web-kala/src/lib/payload.ts` | 302 | `articles?…&limit=100` |
| sama | 547 | `pages?…&limit=100` |
| sama | 521 | `landing-pages?…&limit=100` |
| sama | 482 | `redirects?…&limit=500` |

Tidak ada loop paginasi dan tidak ada peringatan saat `totalDocs > limit`. Artikel ke-101 dan seterusnya **hilang dari build tanpa error**.

**Perbaikan:** helper `fetchAll(path, params)` yang membaca `totalDocs` lalu mengambil halaman berikutnya; atau minimal gagal build jika `totalDocs > limit`.

**AC:**

- 150 artikel uji → 150 halaman terbangun.
- Log build menyebut total dokumen per koleksi.
- Jika `totalDocs > limit` dan paginasi belum aktif → build gagal, bukan terpotong.

**Estimasi:** 0,5 dev-day.

---

### CMS-006 — `siteQuery` kosong = tanpa filter (P1)

**Bukti:**

```ts
// apps/web-kala/src/lib/payload.ts
return siteId ? `&where[site][equals]=${encodeURIComponent(String(siteId))}` : ''
```

Dipanggil dengan `site.id || undefined` (`blog/index.astro`, `sales/[slug].astro`, dll.). Jika `site.id` kosong, query **tidak memfilter apa pun** → konten semua situs tercampur di satu build.

**Perbaikan:**

1. `getSiteConfig()` wajib mengembalikan `id`; jika tidak, build gagal.
2. `siteQuery` melempar error saat `siteId` kosong (kecuali mode eksplisit `ALL_SITES`).
3. Tambah assertion build: setiap halaman menyebut `site.id` yang dipakai.

**AC:**

- Build tanpa `SITE_SLUG`/`site.id` → gagal dengan pesan jelas.
- Build `ads` tidak memuat slug yang hanya ada di `main`.
- Ada log `site=<id>` per build.

**Estimasi:** 0,5 dev-day.

---

### CMS-007 — `LandingPages` ganda (P1)

**Bukti:**

| File | Baris | Isi |
|---|---:|---|
| `apps/cms/src/collections/LandingPages.ts` | 25 | `hidden: () => true` |
| `apps/web-kala/src/pages/sales/[slug].astro` | 309–324 | Prioritas `Pages`, fallback legacy via flag |
| `apps/web-kala/src/pages/sales/[slug].astro` | 36 | `fallbackCampaigns` hardcoded |

Tiga sumber untuk satu URL: `Pages(pageType=landing)`, `LandingPages`, dan array fallback di kode.

**Perbaikan:**

1. Migrasi sisa dokumen `LandingPages` → `Pages` (`migrate:landing` sudah ada; verifikasi cakupan).
2. Hapus `fallbackCampaigns` setelah semua slug ada di CMS.
3. Matikan flag legacy, lalu hapus koleksi dari `payload.config.ts`.
4. Arsipkan tabel 1 rilis.

**AC:**

- Setiap slug `/sales/*` punya tepat satu dokumen di `Pages`.
- 0 referensi `LandingPages` di runtime web.
- Visual regression 10 halaman `/sales/*` tidak berubah.

**Estimasi:** 1,5 dev-day.

---

### CMS-008 — Slug `Pages` berubah tanpa redirect (P1)

**Bukti:**

| Koleksi | Hook redirect | Baris |
|---|---|---:|
| `Articles` | ✅ ada | 133–136 |
| `Pages` | ❌ tidak ada | — |

Artinya mengubah slug halaman menyebabkan 404 permanen, sementara artikel aman. Inkonsistensi ini akan makin terasa setelah template halaman dipakai lebih luas.

**Perbaikan:** ekstrak hook `createRedirectOnSlugChange` ke `utilities/`, pasang di `Pages`, `LandingPages` (selama transisi), `Services`, `ServiceAreas`.

**AC:**

- Ubah slug halaman → dokumen `redirects` baru (`from`, `to`, `site`, `active`).
- Request URL lama → 301 ke URL baru.
- Tidak ada redirect ganda untuk slug yang sama.

**Estimasi:** 0,5 dev-day.

---

### CMS-009 — Preview: token di query, dua jalur (P1)

**Bukti:**

| Aspek | Status |
|---|---|
| Secret minimum 32 karakter | ✅ `preview.ts:53-60` |
| Expiry | ✅ 15 menit (`:70`) |
| Token di query string | ⚠️ `?token=` (`:77`) |
| Single-use | ❌ tidak ada |
| Dua jalur preview | ⚠️ endpoint kustom + preview bawaan |

Token di URL bocor lewat log akses, referrer, dan riwayat browser. Untuk draft yang belum terbit, ini masalah nyata.

**Perbaikan:**

1. Endpoint menukar token → `HttpOnly; Secure; SameSite=Lax` cookie, lalu 302 ke path **tanpa** token.
2. Token menyimpan `jti`; pakai sekali lalu hapus (cache/DB).
3. Bind token ke `site` + `collection` + `docId`.
4. Hapus jalur preview kedua; satu mekanisme saja.

**AC:**

- URL akhir tidak mengandung token.
- Token dipakai dua kali → 401 pada percobaan kedua.
- Token site `ads` tidak bisa membuka dokumen `main`.

**Estimasi:** 1 dev-day.

---

### CMS-010 — Penyembunyian field tidak sistematis (P1)

**Bukti terukur:**

| Metrik | Nilai |
|---|---:|
| Field tingkat atas `Pages` | 16 |
| `condition` di `Pages.ts` | **5** |
| Tab | 1 (3 tab) |
| Blok di registry | 38 slug unik |
| Field blok dirender di | `SectionSettings.tsx` (±45 KB) |

Dari 16 field, yang punya kondisi hanya yang bergantung pada `editorMode` dan `pageType`. Field seperti `pageLayout`, `showWhatsAppCta`, `whatsappCustomMessage` bergantung pada kondisi yang tidak lengkap — sebagian hanya muncul untuk `landing`, tetapi tetap berada di form yang sama.

**Perbaikan:**

1. Kelompokkan: `Konten` (judul, slug, situs, blok), `SEO`, `Pengaturan Iklan` (khusus `landing`), `Lanjutan` (khusus role teknis).
2. Setiap field yang tersisa wajib punya `admin.condition` eksplisit.
3. Template halaman menentukan fieldset yang dirender (bukan semua field sekaligus).
4. Target: halaman `standard` ≤ 7 input + blok.

**AC:**

- Halaman `standard` tidak menampilkan `refCode`, `variant`, `activePixels`, `pageLayout`.
- Halaman `landing` menampilkan group iklan.
- Tidak ada field tanpa label/description ≤ 120 karakter.

**Estimasi:** 1,5 dev-day.

---

### CMS-011 — Kontrak blok tersebar (P1)

**Bukti:**

| Tempat | Isi | Risiko |
|---|---|---|
| `apps/cms/src/blocks/registry.ts` | 38 slug unik | Sumber A |
| `apps/cms/src/blocks/*` | definisi field | Sumber B |
| `apps/web-kala/src/components/blocks/BlockRenderer.astro` | `KNOWN_BLOCK_TYPES` (array string) + 31 import | Sumber C |
| `apps/cms/scripts/check-builder-parity.ts` | cek defaults ↔ field | Tidak cek renderer |

`BlockRenderer.astro:95-97` melempar error di produksi untuk tipe tak dikenal — guardrail bagus, tetapi **baru ketahuan saat build**, bukan saat blok ditambahkan. Dan `check:parity` tidak memverifikasi bahwa setiap slug punya renderer.

**Perbaikan:**

1. Generate `blocks.generated.ts` (daftar slug + tipe) dari registry; jangan tulis manual di `KNOWN_BLOCK_TYPES`.
2. Perluas `check:parity`: setiap slug registry harus ada di manifest renderer; setiap renderer harus dipakai minimal satu slug.
3. Jalankan di CI sebelum build.

**AC:**

- Tambah blok baru tanpa renderer → `check:parity` gagal dengan nama slug.
- Renderer yatim → gagal.
- Tidak ada lagi array tipe manual di `BlockRenderer.astro`.

**Estimasi:** 1 dev-day.

---

### CMS-012 — Role artikel (P1, perlu verifikasi)

**Bukti:** `apps/cms/src/access/roles.ts:49-52` — `canManageArticles` hanya mengizinkan `superadmin`, `author`, `seo`, `operator`, `automation`. `midwife_coordinator` **tidak** termasuk.

Ini bukan bug selama memang disengaja. Yang perlu dipastikan: apakah matriks role yang tertulis di dokumen sama dengan yang dieksekusi kode. Jika koordinator bidan memang harus menulis artikel, ini cacat akses; jika tidak, cukup tambahkan catatan di UI agar tidak membingungkan.

**Perbaikan:** verifikasi matriks role, lalu tambahkan tes otomatis `test:role` yang menguji setiap role × koleksi (read/create/update/delete).

**AC:**

- Tabel role di dokumentasi = hasil tes otomatis.
- Tidak ada role yang bisa mengubah `role` pengguna lain kecuali `superadmin`.

**Estimasi:** 0,5 dev-day.

---

### CMS-013 — Tidak ada unit test (P2)

**Bukti:** 0 file `*.test.ts`/`*.spec.ts` di `apps/cms/src`; pengujian berupa 8 skrip di `package.json`.

**Risiko:** 48K baris dengan 17 migrasi; satu perubahan hook bisa merusak validasi tanpa terdeteksi.

**Perbaikan (minimal, bukan menyeluruh):** unit test untuk 5 fungsi paling berisiko:

1. `formatSlug` / reserved slug.
2. `activeSiteFilter` + `scopedReadAccess`.
3. `pageBuilderValidators`.
4. `calculateSeoScore` (snapshot).
5. `mediaUrl`.

**AC:**

- `npm test` berjalan < 30 detik.
- Setiap fungsi di atas punya minimal 3 kasus (normal, batas, gagal).

**Estimasi:** 1 dev-day.

---

### CMS-014 — Payload query berat (P2)

**Bukti:** `depth=3` pada `pages` dan `landing-pages`, `limit=100`, 10 fetcher terpisah (`payload.ts`). Setiap build memuat relasi berlapis yang belum tentu dipakai.

**Perbaikan:** turunkan `depth` ke 2, ambil relasi yang benar-benar dirender lewat `populate` eksplisit; ukur waktu build sebelum/sesudah.

**AC:**

- Waktu build turun ≥ 20% atau payload response turun ≥ 30%.
- Tidak ada field yang hilang di 10 halaman uji.

**Estimasi:** 0,5 dev-day.

---

### CMS-015 — Deploy tanpa retry/notifikasi (P2)

**Bukti:** `triggerDeployHook.ts` sudah memetakan status nyata Cloudflare (`success`, `failed`, dll.) dan punya cache polling. Yang belum ada: retry otomatis dan notifikasi kegagalan.

**Perbaikan:** tombol retry di `Deployments`, notifikasi kegagalan (email/Telegram/webhook), dan status di sidebar dokumen.

**AC:**

- Build gagal → notifikasi < 1 menit.
- Retry menghasilkan deployment baru dengan id yang tercatat.

**Estimasi:** 0,5 dev-day.

---

### CMS-016 — Media legacy (P2)

**Bukti:** `Media.ts` sudah baik — `alt` wajib (`:87-89`), `focalPoint: true` (`:38`), `imageSizes` (`:47`), folder (`:98`), PDF didukung.

Yang belum: audit aset lama (alt kosong sebelum aturan wajib), audit 404, dan konversi ukuran.

**Perbaikan:** skrip audit yang memindai dokumen + file, laporkan `alt` kosong dan URL 404.

**AC:**

- 0 media tanpa `alt` pada 50 halaman teratas.
- 0 gambar 404 pada 50 halaman teratas.

**Estimasi:** 0,5 dev-day.

---

## 4. Yang sudah benar (jangan diubah tanpa alasan)

| Aspek | Bukti | Catatan |
|---|---|---|
| Preview secret & expiry | `preview.ts:53-70` | 32 char, 15 menit |
| `alt` wajib | `Media.ts:87-89` | Guardrail bagus |
| Blok tak dikenal = gagal build | `BlockRenderer.astro:95-97` | Mencegah section hilang |
| Status deploy nyata | `triggerDeployHook.ts:103-108` | Bukan "success palsu" |
| Urutan konten | `payload.ts:320,338,356` | `sort=order` |
| Sinkron harga | `Services.ts:54-75` | Label mengikuti angka |
| Jadwal banner | `BaseLayout.astro:130-149` | Ada validasi tanggal |
| Parity script | `scripts/check-builder-parity.ts` | Perlu diperluas, bukan diganti |
| Migrasi | 17 file | Skema sudah pernah berevolusi |

---

## 5. Urutan perbaikan

Ketergantungan teknis menentukan urutan. Tidak boleh dilompati.

```
Gelombang 0 — Kebenaran data (2,5 hari)
  CMS-003 backfill site  →  CMS-006 siteQuery wajib  →  CMS-001 satu sumber artikel
        │
Gelombang 0b — Keamanan (2 hari)
  CMS-004 2FA, rate limit, audit log, CSP
        │
Gelombang 1 — Model (3 hari)
  CMS-002 satu jalur isi  →  CMS-010 fieldset & condition
        │
Gelombang 2 — Alur (2,5 hari)
  CMS-009 preview bertoken  →  CMS-008 redirect slug  →  CMS-015 retry/notifikasi
        │
Gelombang 3 — Konsolidasi (2,5 hari)
  CMS-005 paginasi  →  CMS-007 hapus LandingPages  →  CMS-016 audit media
        │
Gelombang 4 — Kontrak & test (2 hari)
  CMS-011 manifest blok  →  CMS-013 unit test  →  CMS-012 tes role
        │
Gelombang 5 — Performa (0,5 hari)
  CMS-014 depth/populate
```

| Gelombang | Perbaikan | Diadaptasi dari | Harapan (gate) |
|---|---|---|---|
| **0 — Kebenaran data** (2,5d) | CMS-003, CMS-006, CMS-001 | Directus (wajib + filter terlihat), WordPress (satu post type), Ghost (satu model) | 0 dokumen `site=null`; build tanpa `site.id` gagal; CMS 0 artikel → gagal, bukan tampil Markdown |
| **0b — Keamanan** (2d) | CMS-004 | WordPress (2FA/Site Health) + praktik keamanan standar | Role teknis wajib TOTP; 6 gagal login → 429; audit log terisi; header terverifikasi |
| **1 — Model** (3d) | CMS-002, CMS-010 | WordPress (satu area konten + meta box), Strapi (grouping), `admin.condition` | Halaman standard ≤ 7 input; tidak ada dua field isi; field iklan hanya di `landing` |
| **2 — Alur** (2,5d) | CMS-009, CMS-008, CMS-015 | WordPress (preview sesi, Redirection), Directus Flows (alert) | URL preview tanpa token; token sekali pakai; slug lama 301; gagal deploy diberitahukan < 1 menit |
| **3 — Konsolidasi** (2,5d) | CMS-005, CMS-007, CMS-016 | Ghost 6 (batas 100), WordPress (satu konsep = satu tipe, Media Library) | 150 artikel → 150 halaman; 0 referensi `LandingPages`; 0 media 404 |
| **4 — Kontrak & test** (2d) | CMS-011, CMS-013, CMS-012 | Strapi (sumber tunggal), `generate:types`, praktik test | Blok tanpa renderer → CI merah; `npm test` < 30 detik; matriks role = hasil tes |
| **5 — Performa** (0,5d) | CMS-014 | Directus (pemilihan field eksplisit) | Build ≥ 20% lebih cepat tanpa field hilang |

**Total: 15 hari kerja bersih.**

Dengan buffer 15% (2,5 hari) = **17,5 dev-day**.

Catatan: ini lebih kecil dari rencana 27 hari sebelumnya karena dokumen ini **hanya berisi perbaikan cacat**, bukan pembangunan fitur baru (Puck, kit generator, dsb.).

---

## 6. Gate per gelombang

| Gelombang | Gate (harus lulus sebelum lanjut) |
|---|---|
| 0 | 0 dokumen `site=null`; CMS 0 artikel → build gagal; 3 artikel → tampil 3 |
| 0b | Login wajib 2FA untuk role teknis; 429 setelah 6 gagal; audit log terisi |
| 1 | Halaman standard ≤ 7 input; tidak ada dua field isi; HTML migrasi identik |
| 2 | URL preview tanpa token; token sekali pakai; slug lama 301 |
| 3 | 150 artikel terbangun; 0 referensi `LandingPages`; 0 media 404 |
| 4 | Tambah blok tanpa renderer → CI merah; `npm test` < 30 detik |
| 5 | Build ≥ 20% lebih cepat tanpa field hilang |

---

## 7. Rencana pengujian

| Level | Alat | Cakupan | Kapan |
|---|---|---|---|
| Unit | `vitest`/`tsx` | slug, site filter, validator, SEO, mediaUrl | Gelombang 4 |
| Kontrak | `check:parity` + manifest | registry ↔ renderer ↔ defaults | Setiap PR |
| Integrasi | skrip `test:integration` | create → publish → fetch | Gelombang 2 |
| E2E | Playwright | preview → publish → live → unpublish | Gelombang 2 |
| Data | SQL/API check | `site=null`, duplikat slug, totalDocs | Setiap deploy |
| Visual | screenshot diff | 10 `/sales/*`, 5 halaman standard, 3 artikel | Gelombang 3 |

**Aturan:** bug yang ditemukan setelah perbaikan **wajib** mendapat tes regresi sebelum ditutup.

---

## 8. Rollback

| Perbaikan | Flag / cara kembali |
|---|---|
| CMS-001 | `ARTICLES_CMS_ONLY=0` → fallback Markdown aktif |
| CMS-002 | Restore kolom `content` dari backup; `editorMode` dikembalikan |
| CMS-003 | `SITE_REQUIRED=0`; backfill tidak dihapus |
| CMS-007 | Flag prioritas legacy di `/sales` |
| CMS-009 | Endpoint preview lama tetap ada 1 rilis |
| CMS-011 | Manifest dibangkitkan ulang; tidak mengubah data |

**Aturan:** tidak ada migrasi destruktif sebelum backup terverifikasi.

---

## 9. Definition of Done

Sebuah perbaikan dianggap selesai jika:

1. Kode + tes + AC terpenuhi.
2. Ada bukti sebelum/sesudah (query, screenshot, atau log).
3. Rollback tertulis dan diuji minimal sekali.
4. Tidak menambah koleksi baru.
5. Tidak menambah field tanpa `condition` atau label.
6. `check:parity` hijau.

---

## 10. Lampiran — baseline terukur

| Metrik | Nilai | Sumber |
|---|---:|---|
| File `apps/cms/src` | 135 | `Get-ChildItem` |
| LOC `apps/cms/src` | 48.335 | agregasi |
| LOC admin+fields | 7.570 (15,7%) | filter path |
| Koleksi | 17 | `src/collections` |
| Migrasi | 17 | `src/migrations` |
| Field atas `Pages` | 16 | `Pages.ts` |
| `condition` di `Pages` | 5 | `Pages.ts` |
| Slug blok unik | 38 | `registry.ts` |
| Renderer blok | 31 | `components/blocks` |
| Endpoint | 1 (`preview.ts`) | `src/endpoints` |
| Unit test | 0 | pencarian |
| `site` wajib | tidak | `siteField.ts:11` |
| Limit query | 100 (tanpa paginasi) | `payload.ts:302,521,547` |
| 2FA / rate limit / audit / CSP | 0 | pencarian |

---

## 11. Satu paragraf

CMS ini tidak rusak secara arsitektur; ia rusak karena **empat hal yang tidak pernah diselesaikan**: sumber konten ganda (CMS + Markdown), model halaman yang menyimpan tiga cara mengisi konten sekaligus, `site` yang opsional sementara daftar difilter cookie, dan tidak adanya kontrol keamanan dasar. Ditambah tiga cacat yang belum terlihat karena data masih sedikit: konten terpotong di 100, query tanpa filter saat `site.id` kosong, dan `LandingPages` yang masih hidup di samping `Pages`. Semua bisa diperbaiki dalam **17,5 dev-day** tanpa mengganti mesin, tanpa koleksi baru, dan tanpa menyentuh 32 blok.
