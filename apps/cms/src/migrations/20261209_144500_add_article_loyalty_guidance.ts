import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// [AG] Tambah kolom target panduan loyalty (opt-in, min/max usia bulan, tahap ibu)
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "articles"
      ADD COLUMN IF NOT EXISTS "show_in_loyalty_guidance" boolean DEFAULT false,
      ADD COLUMN IF NOT EXISTS "min_age_months" numeric,
      ADD COLUMN IF NOT EXISTS "max_age_months" numeric,
      ADD COLUMN IF NOT EXISTS "target_mom_stage" varchar;
    ALTER TABLE "_articles_v"
      ADD COLUMN IF NOT EXISTS "version_show_in_loyalty_guidance" boolean DEFAULT false,
      ADD COLUMN IF NOT EXISTS "version_min_age_months" numeric,
      ADD COLUMN IF NOT EXISTS "version_max_age_months" numeric,
      ADD COLUMN IF NOT EXISTS "version_target_mom_stage" varchar;
    UPDATE "articles"
      SET "show_in_loyalty_guidance" = true, "min_age_months" = 0, "max_age_months" = 4
      WHERE "slug" = 'bayi-kolik-malam-hari';
    UPDATE "articles"
      SET "show_in_loyalty_guidance" = true, "target_mom_stage" = 'lactating'
      WHERE "slug" = 'manfaat-pijat-oksitosin-ibu-menyusui';
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "_articles_v"
      DROP COLUMN IF EXISTS "version_target_mom_stage",
      DROP COLUMN IF EXISTS "version_max_age_months",
      DROP COLUMN IF EXISTS "version_min_age_months",
      DROP COLUMN IF EXISTS "version_show_in_loyalty_guidance";
    ALTER TABLE "articles"
      DROP COLUMN IF EXISTS "target_mom_stage",
      DROP COLUMN IF EXISTS "max_age_months",
      DROP COLUMN IF EXISTS "min_age_months",
      DROP COLUMN IF EXISTS "show_in_loyalty_guidance";
  `)
}
