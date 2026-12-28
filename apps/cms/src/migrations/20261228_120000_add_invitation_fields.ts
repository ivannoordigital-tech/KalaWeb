import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * Undangan Digital Kala — perluasan field opsional (8 template & foto maks 6).
 *
 * Menambahkan kolom nullable pada tabel `invitations`:
 * - `tagline`       varchar(100)  — eyebrow/tagline pendek
 * - `quote_text`    varchar(300)  — kutipan/ayat opsional
 * - `quote_source`  varchar(80)   — sumber kutipan opsional
 * - `dress_code`    varchar(120)  — teks dress code opsional
 *
 * Semua kolom nullable sehingga data undangan lama tetap valid tanpa backfill.
 * Batas jumlah foto (maks 6) hanya aturan aplikasi (kolom relasi tidak berubah).
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "invitations" ADD COLUMN IF NOT EXISTS "tagline" varchar(100);
    ALTER TABLE "invitations" ADD COLUMN IF NOT EXISTS "quote_text" varchar(300);
    ALTER TABLE "invitations" ADD COLUMN IF NOT EXISTS "quote_source" varchar(80);
    ALTER TABLE "invitations" ADD COLUMN IF NOT EXISTS "dress_code" varchar(120);
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "invitations" DROP COLUMN IF EXISTS "dress_code";
    ALTER TABLE "invitations" DROP COLUMN IF EXISTS "quote_source";
    ALTER TABLE "invitations" DROP COLUMN IF EXISTS "quote_text";
    ALTER TABLE "invitations" DROP COLUMN IF EXISTS "tagline";
  `)
}
