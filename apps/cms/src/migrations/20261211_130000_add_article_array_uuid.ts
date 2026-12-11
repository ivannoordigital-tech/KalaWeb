import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * Perbaikan migrasi 20261211_120000: tabel array baru (articles_tags,
 * articles_quick_summary dan versi _articles_v) wajib punya kolom _uuid
 * yang dibaca query draft Payload. Tanpa kolom ini query draft=true 500.
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "articles_tags" ADD COLUMN IF NOT EXISTS "_uuid" varchar;
    ALTER TABLE "articles_quick_summary" ADD COLUMN IF NOT EXISTS "_uuid" varchar;
    ALTER TABLE "_articles_v_version_tags" ADD COLUMN IF NOT EXISTS "_uuid" varchar;
    ALTER TABLE "_articles_v_version_quick_summary" ADD COLUMN IF NOT EXISTS "_uuid" varchar;
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "_articles_v_version_quick_summary" DROP COLUMN IF EXISTS "_uuid";
    ALTER TABLE "_articles_v_version_tags" DROP COLUMN IF EXISTS "_uuid";
    ALTER TABLE "articles_quick_summary" DROP COLUMN IF EXISTS "_uuid";
    ALTER TABLE "articles_tags" DROP COLUMN IF EXISTS "_uuid";
  `)
}
