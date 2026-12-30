# ADR-002: Schema.org Non-Medis (LocalBusiness Rekreasional)

**Tanggal:** 16 Desember 2026
**Status:** Accepted
**Konteks terkait:** `apps/web-kala/src/lib/structured-data.ts`

---

## Konteks

Schema JSON-LD situs sebelumnya memakai tipe `MedicalBusiness` pada `Organization` dan `MedicalWebPage` pada setiap artikel blog. Tipe tersebut mengklaim Kala sebagai entitas layanan medis.

Layanan Kala sebenarnya adalah **pijat/wellness homecare** (pijat bayi, pijat ibu, postpartum care) yang bersifat rekreasional, bukan tindakan medis. Klaim tipe medis membawa pertanggungjawaban yang jauh lebih besar daripada cakupan layanan sebenarnya (mis. ekspektasi standar klinis, tanggung jawab profesi medis, dan interpretasi mesin pencari/AI bahwa situs ini penyedia layanan kesehatan).

## Keputusan

Ini keputusan bisnis dari pemilik Kala, bukan sekadar penyesuaian teknis.

1. Semua tipe `MedicalBusiness` dihapus dari `Organization`. Tipe yang dipakai sekarang hanya:

   ```json
   { "@type": ["Organization", "LocalBusiness"] }
   ```

2. Semua tipe `MedicalWebPage` dihapus. Halaman artikel memakai `WebPage` biasa; `BlogPosting` tetap dipertahankan sebagai entitas artikel.

3. Subtipe yang secara implisit mengklaim kompetensi medis **tidak** dipakai. Pilihan yang ditolak: `MedicalBusiness`, `MedicalWebPage`, `Physician`, `MedicalClinic`, `HealthAndBeautyBusiness`, `DaySpa`, `BeautySalon`, `SportsActivityLocation`, `EntertainmentBusiness`. Alasannya: `HealthAndBeautyBusiness` masih memakai kata "Health", sedangkan `DaySpa`/`BeautySalon`/`EntertainmentBusiness`/`SportsActivityLocation` tidak menggambarkan layanan pijat homecare secara akurat.

4. Profil bidan (`Person`) **dipertahankan apa adanya**: `jobTitle`, nomor STR, dan `knowsAbout`. Data ini faktual tentang tenaga yang memberikan layanan dan tidak mengklaim bahwa bisnisnya adalah entitas medis.

5. Yang tidak diubah: teks *medical disclaimer* dan *red flags* di artikel (itu konten edukasi, bukan schema). **Catatan update 2026-12-30:** validasi/guard "klaim medis" CMS (ED-003) yang disebut sebelumnya sudah **deprecated/dihapus** di CMS+Automation; klaim medis tidak lagi diblokir otomatis oleh validator (validasi struktural tetap).

## Konsekuensi

**Positif**

- Schema tidak lagi mengklaim tanggung jawab medis yang tidak dimiliki bisnis.
- Entitas tetap dikenali Google sebagai *local business* (rich result "Local businesses" tetap valid).
- Pesan brand konsisten: pijat/wellness, bukan pengobatan.

**Negatif / risiko yang harus dikelola**

- Kehilangan potensi tampilan yang khusus untuk entitas kesehatan. Ini diterima sebagai konsekuensi keputusan bisnis.
- `knowsAbout` dan nomor STR tetap menyebut konteks kebidanan. Bila kelak ingin menghapus seluruh jejak medis, hapus field tersebut di `buildPersonNode`.
- Setiap penambahan tipe schema baru harus diperiksa agar tidak memakai tipe medis.

## Tindak lanjut

- [x] Hapus `MedicalBusiness` dari `buildOrganizationNode`.
- [x] Ganti `MedicalWebPage` menjadi `WebPage` di `buildArticleGraph`.
- [x] Sesuaikan verifier `apps/web-kala/scripts/verify-seo-output.mjs`.
- [x] Perbarui README bagian Technical SEO.
- [x] Verifikasi live: `@type` Organization = `Organization` + `LocalBusiness`, artikel = `WebPage`.
