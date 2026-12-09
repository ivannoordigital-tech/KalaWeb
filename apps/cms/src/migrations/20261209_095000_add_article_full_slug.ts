import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// AG-002: Tambah kolom full_slug pada articles & _articles_v untuk nested post SEO
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "articles" ADD COLUMN IF NOT EXISTS "full_slug" varchar;
    ALTER TABLE "_articles_v" ADD COLUMN IF NOT EXISTS "version_full_slug" varchar;
    CREATE UNIQUE INDEX IF NOT EXISTS "articles_full_slug_idx" ON "articles" USING btree ("full_slug");
    CREATE INDEX IF NOT EXISTS "_articles_v_version_full_slug_idx" ON "_articles_v" USING btree ("version_full_slug");
    UPDATE "articles" SET "full_slug" = "slug" WHERE "full_slug" IS NULL AND "slug" IS NOT NULL;
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    DROP INDEX IF EXISTS "_articles_v_version_full_slug_idx";
    DROP INDEX IF EXISTS "articles_full_slug_idx";
    ALTER TABLE "_articles_v" DROP COLUMN IF EXISTS "version_full_slug";
    ALTER TABLE "articles" DROP COLUMN IF EXISTS "full_slug";
  `)
}
