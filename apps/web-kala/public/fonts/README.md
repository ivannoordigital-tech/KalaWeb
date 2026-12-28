# Font self-host — Undangan Digital Kala

Font di folder ini dipakai oleh halaman `/undangan/*` melalui `src/styles/invitation.css`.
Tidak ada permintaan ke Google Fonts saat runtime.

| File | Font | Lisensi | Sumber unduhan |
|---|---|---|---|
| `cormorant-garamond-latin.woff2` | Cormorant Garamond (variable, weight 500–600, subset latin) | SIL Open Font License 1.1 (`OFL-CormorantGaramond.txt`) | Google Fonts CSS API v2 (`fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500;600&display=swap`), file WOFF2 dari `fonts.gstatic.com` (subset latin) |
| `fredoka-latin.woff2`, `fredoka-latin-ext.woff2` | Fredoka (variable, 300–700) | SIL Open Font License 1.1 (`OFL-Fredoka.txt`) | Google Fonts CSS API v2 (`fonts.googleapis.com/css2?family=Fredoka:wght@600;700`), file WOFF2 dari `fonts.gstatic.com` (subset latin & latin-ext) |
| `nunito-latin.woff2`, `nunito-latin-ext.woff2` | Nunito (variable, 200–1000) | SIL Open Font License 1.1 (`OFL-Nunito.txt`) | Google Fonts CSS API v2 (`fonts.googleapis.com/css2?family=Nunito:wght@400;600;700`), file WOFF2 dari `fonts.gstatic.com` (subset latin & latin-ext) |
| `pinyon-script-latin.woff2` | Pinyon Script (400, subset latin) | SIL Open Font License 1.1 (`OFL-PinyonScript.txt`) | Google Fonts CSS API v2 (`fonts.googleapis.com/css2?family=Pinyon+Script&display=swap`), file WOFF2 dari `fonts.gstatic.com` (subset latin) |

Tanggal unduh: 2026-12-27 (Cormorant Garamond ditambahkan 2026-12-28; Pinyon Script untuk aksen script template Kala Romantis ditambahkan 2026-12-28).

Catatan:
- Lisensi OFL disertakan apa adanya di `OFL-CormorantGaramond.txt`, `OFL-Fredoka.txt`, `OFL-Nunito.txt`, dan `OFL-PinyonScript.txt`.
- Halaman undangan hanya memuat file dari origin sendiri (`/fonts/...`), sesuai CSP `font-src 'self'`.
- File latin di-`preload` pada `InvitationLayout.astro`; latin-ext dimuat otomatis oleh browser bila teks memakai diakritik.
- Cormorant Garamond dipakai untuk judul/serif display (fallback `Georgia, serif`); Fredoka & Nunito tetap untuk body/label/tombol.
- Untuk memperbarui font: unduh ulang WOFF2 dari Google Fonts (atau rilis upstream), ganti nama file di sini, perbarui `@font-face` di `src/styles/invitation.css` dan daftar `preload` di layout, lalu jalankan ulang test/build.
