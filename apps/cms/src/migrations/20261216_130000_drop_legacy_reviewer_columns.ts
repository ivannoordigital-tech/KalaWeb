import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * Fase 4B (perbaikan temuan reviewer): reviewer dihapus total.
 *
 * Kolom reviewer lama dibentuk oleh migration historis:
 * - 20261025_141832_add_seo_audit: articles.medical_reviewer,
 *   _articles_v.version_medical_reviewer
 * - 20261104_003446_full_schema_sync: articles.reviewed_by_midwife_id,
 *   articles.reviewed_at, articles.review_notes,
 *   _articles_v.version_reviewed_by_midwife_id,
 *   _articles_v.version_reviewed_at, _articles_v.version_review_notes,
 *   plus FK articles_reviewed_by_midwife_id_midwives_id_fk /
 *   _articles_v_version_reviewed_by_midwife_id_midwives_id_fk dan index
 *   articles_reviewed_by_midwife_idx /
 *   _articles_v_version_version_reviewed_by_midwife_idx.
 *
 * Tidak ada field reviewer baru. Migration historis TIDAK diubah.
 * Semua DROP memakai IF EXISTS agar aman dijalankan ulang / pada DB
 * yang sebagian kolomnya sudah tidak ada.
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE IF EXISTS "articles"
      DROP CONSTRAINT IF EXISTS "articles_reviewed_by_midwife_id_midwives_id_fk";
  `)
  await db.execute(sql`
    ALTER TABLE IF EXISTS "_articles_v"
      DROP CONSTRAINT IF EXISTS "_articles_v_version_reviewed_by_midwife_id_midwives_id_fk";
  `)
  await db.execute(sql`
    DROP INDEX IF EXISTS "articles_reviewed_by_midwife_idx";
  `)
  await db.execute(sql`
    DROP INDEX IF EXISTS "_articles_v_version_version_reviewed_by_midwife_idx";
  `)
  await db.execute(sql`
    ALTER TABLE IF EXISTS "articles"
      DROP COLUMN IF EXISTS "medical_reviewer",
      DROP COLUMN IF EXISTS "reviewed_by_midwife_id",
      DROP COLUMN IF EXISTS "reviewed_at",
      DROP COLUMN IF EXISTS "review_notes";
  `)
  await db.execute(sql`
    ALTER TABLE IF EXISTS "_articles_v"
      DROP COLUMN IF EXISTS "version_medical_reviewer",
      DROP COLUMN IF EXISTS "version_reviewed_by_midwife_id",
      DROP COLUMN IF EXISTS "version_reviewed_at",
      DROP COLUMN IF EXISTS "version_review_notes";
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  // Sengaja no-op (AMAN): mengembalikan kolom reviewer lama secara otomatis
  // akan membuat rollback rapuh dan bertentangan dengan keputusan owner
  // bahwa reviewer dihapus total tanpa field reviewer baru. Bila rollback
  // benar-benar diperlukan, pulihkan dari backup DB dan buat migration
  // baru secara eksplisit.
  void db
}
