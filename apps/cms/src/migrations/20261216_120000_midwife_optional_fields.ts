import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * Fase 4A: longgarkan field profil bidan agar profil baru (mis. Bidan Yusi)
 * dapat dibuat tanpa mengarang title/STR/bio.
 *
 * Kolom SQL aktual dibentuk dari migration awal 20261025_141832_add_seo_audit
 * (CREATE TABLE "midwives": "title" varchar NOT NULL, "str_number" varchar
 * NOT NULL, "bio" varchar NOT NULL).
 *
 * Indeks unik (site, strNumber) / midwives_str_number_idx TIDAK diubah:
 * Postgres memperlakukan NULL sebagai nilai berbeda pada unique index,
 * jadi beberapa bidan dengan strNumber NULL tidak bentrok.
 *
 * Tidak ada penambahan kolom reviewer apa pun pada migration ini.
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE IF EXISTS "midwives"
      ALTER COLUMN "title" DROP NOT NULL,
      ALTER COLUMN "str_number" DROP NOT NULL,
      ALTER COLUMN "bio" DROP NOT NULL;
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  // Sengaja no-op (AMAN): SET NOT NULL akan gagal bila sudah ada baris
  // midwives dengan title/str_number/bio NULL (mis. profil yang dibuat
  // setelah migration ini). Perilaku nullable dibiarkan; kembalikan
  // NOT NULL secara manual hanya setelah semua baris terisi penuh.
  void db
}
