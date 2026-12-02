import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * SITE-CONTEXT-002 (Phase 2): scope koleksi legacy `landing-pages` (+ versi) ke site.
 *
 * - Menambahkan kolom `site_id` pada `landing_pages` dan `version_site_id` pada `_landing_pages_v`.
 * - Backfill seluruh dokumen lama ke site `main`.
 * - Mengubah unique slug global menjadi unique per site `(site_id, slug)`.
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "landing_pages" ADD COLUMN IF NOT EXISTS "site_id" integer;
    ALTER TABLE "_landing_pages_v" ADD COLUMN IF NOT EXISTS "version_site_id" integer;

    UPDATE "landing_pages"
    SET "site_id" = (SELECT "id" FROM "sites" WHERE "slug" = 'main')
    WHERE "site_id" IS NULL;

    UPDATE "_landing_pages_v"
    SET "version_site_id" = (SELECT "id" FROM "sites" WHERE "slug" = 'main')
    WHERE "version_site_id" IS NULL;

    ALTER TABLE "landing_pages" ADD CONSTRAINT "landing_pages_site_id_sites_id_fk"
      FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE restrict ON UPDATE no action;
    ALTER TABLE "_landing_pages_v" ADD CONSTRAINT "_landing_pages_v_version_site_id_sites_id_fk"
      FOREIGN KEY ("version_site_id") REFERENCES "public"."sites"("id") ON DELETE restrict ON UPDATE no action;

    CREATE INDEX IF NOT EXISTS "landing_pages_site_idx" ON "landing_pages" USING btree ("site_id");
    CREATE INDEX IF NOT EXISTS "_landing_pages_v_version_site_idx" ON "_landing_pages_v" USING btree ("version_site_id");

    DROP INDEX IF EXISTS "landing_pages_slug_idx";
    CREATE UNIQUE INDEX "landing_pages_site_slug_idx" ON "landing_pages" USING btree ("site_id", "slug");
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    DROP INDEX IF EXISTS "landing_pages_site_slug_idx";
    CREATE UNIQUE INDEX IF NOT EXISTS "landing_pages_slug_idx" ON "landing_pages" USING btree ("slug");

    DROP INDEX IF EXISTS "_landing_pages_v_version_site_idx";
    DROP INDEX IF EXISTS "landing_pages_site_idx";

    ALTER TABLE "_landing_pages_v" DROP CONSTRAINT IF EXISTS "_landing_pages_v_version_site_id_sites_id_fk";
    ALTER TABLE "landing_pages" DROP CONSTRAINT IF EXISTS "landing_pages_site_id_sites_id_fk";

    ALTER TABLE "_landing_pages_v" DROP COLUMN IF EXISTS "version_site_id";
    ALTER TABLE "landing_pages" DROP COLUMN IF EXISTS "site_id";
  `)
}
