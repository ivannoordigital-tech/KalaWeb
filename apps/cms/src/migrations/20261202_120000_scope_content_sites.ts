import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * SITE-CONTEXT-001: scope koleksi konten inti ke site.
 *
 * - articles (+ _articles_v)
 * - services
 * - testimonials
 * - faq
 * - service_areas
 * - midwives
 *
 * Unique global lama diubah menjadi unik per site.
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "articles" ADD COLUMN "site_id" integer;
    ALTER TABLE "_articles_v" ADD COLUMN "version_site_id" integer;
    ALTER TABLE "services" ADD COLUMN "site_id" integer;
    ALTER TABLE "testimonials" ADD COLUMN "site_id" integer;
    ALTER TABLE "faq" ADD COLUMN "site_id" integer;
    ALTER TABLE "service_areas" ADD COLUMN "site_id" integer;
    ALTER TABLE "midwives" ADD COLUMN "site_id" integer;

    UPDATE "articles" SET "site_id" = (SELECT "id" FROM "sites" WHERE "slug" = 'main') WHERE "site_id" IS NULL;
    UPDATE "_articles_v" SET "version_site_id" = (SELECT "id" FROM "sites" WHERE "slug" = 'main') WHERE "version_site_id" IS NULL;
    UPDATE "services" SET "site_id" = (SELECT "id" FROM "sites" WHERE "slug" = 'main') WHERE "site_id" IS NULL;
    UPDATE "testimonials" SET "site_id" = (SELECT "id" FROM "sites" WHERE "slug" = 'main') WHERE "site_id" IS NULL;
    UPDATE "faq" SET "site_id" = (SELECT "id" FROM "sites" WHERE "slug" = 'main') WHERE "site_id" IS NULL;
    UPDATE "service_areas" SET "site_id" = (SELECT "id" FROM "sites" WHERE "slug" = 'main') WHERE "site_id" IS NULL;
    UPDATE "midwives" SET "site_id" = (SELECT "id" FROM "sites" WHERE "slug" = 'main') WHERE "site_id" IS NULL;

    ALTER TABLE "articles" ADD CONSTRAINT "articles_site_id_sites_id_fk"
      FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE restrict ON UPDATE no action;
    ALTER TABLE "_articles_v" ADD CONSTRAINT "_articles_v_version_site_id_sites_id_fk"
      FOREIGN KEY ("version_site_id") REFERENCES "public"."sites"("id") ON DELETE restrict ON UPDATE no action;
    ALTER TABLE "services" ADD CONSTRAINT "services_site_id_sites_id_fk"
      FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE restrict ON UPDATE no action;
    ALTER TABLE "testimonials" ADD CONSTRAINT "testimonials_site_id_sites_id_fk"
      FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE restrict ON UPDATE no action;
    ALTER TABLE "faq" ADD CONSTRAINT "faq_site_id_sites_id_fk"
      FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE restrict ON UPDATE no action;
    ALTER TABLE "service_areas" ADD CONSTRAINT "service_areas_site_id_sites_id_fk"
      FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE restrict ON UPDATE no action;
    ALTER TABLE "midwives" ADD CONSTRAINT "midwives_site_id_sites_id_fk"
      FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE restrict ON UPDATE no action;

    CREATE INDEX "articles_site_idx" ON "articles" USING btree ("site_id");
    CREATE INDEX "_articles_v_version_site_idx" ON "_articles_v" USING btree ("version_site_id");
    CREATE INDEX "services_site_idx" ON "services" USING btree ("site_id");
    CREATE INDEX "testimonials_site_idx" ON "testimonials" USING btree ("site_id");
    CREATE INDEX "faq_site_idx" ON "faq" USING btree ("site_id");
    CREATE INDEX "service_areas_site_idx" ON "service_areas" USING btree ("site_id");
    CREATE INDEX "midwives_site_idx" ON "midwives" USING btree ("site_id");

    -- Unique per site.
    DROP INDEX IF EXISTS "articles_slug_idx";
    CREATE UNIQUE INDEX "articles_site_slug_idx" ON "articles" USING btree ("site_id", "slug");

    DROP INDEX IF EXISTS "services_slug_idx";
    DROP INDEX IF EXISTS "services_ref_code_idx";
    CREATE UNIQUE INDEX "services_site_slug_idx" ON "services" USING btree ("site_id", "slug");
    CREATE UNIQUE INDEX "services_site_ref_code_idx" ON "services" USING btree ("site_id", "ref_code");

    DROP INDEX IF EXISTS "testimonials_external_ref_idx";
    CREATE UNIQUE INDEX "testimonials_site_external_ref_idx" ON "testimonials" USING btree ("site_id", "external_ref");

    DROP INDEX IF EXISTS "service_areas_slug_idx";
    CREATE UNIQUE INDEX "service_areas_site_slug_idx" ON "service_areas" USING btree ("site_id", "slug");

    DROP INDEX IF EXISTS "midwives_slug_idx";
    DROP INDEX IF EXISTS "midwives_str_number_idx";
    CREATE UNIQUE INDEX "midwives_site_slug_idx" ON "midwives" USING btree ("site_id", "slug");
    CREATE UNIQUE INDEX "midwives_site_str_number_idx" ON "midwives" USING btree ("site_id", "str_number");
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    DROP INDEX IF EXISTS "midwives_site_str_number_idx";
    DROP INDEX IF EXISTS "midwives_site_slug_idx";
    DROP INDEX IF EXISTS "service_areas_site_slug_idx";
    DROP INDEX IF EXISTS "testimonials_site_external_ref_idx";
    DROP INDEX IF EXISTS "services_site_ref_code_idx";
    DROP INDEX IF EXISTS "services_site_slug_idx";
    DROP INDEX IF EXISTS "articles_site_slug_idx";

    CREATE UNIQUE INDEX IF NOT EXISTS "articles_slug_idx" ON "articles" USING btree ("slug");
    CREATE UNIQUE INDEX IF NOT EXISTS "services_slug_idx" ON "services" USING btree ("slug");
    CREATE UNIQUE INDEX IF NOT EXISTS "services_ref_code_idx" ON "services" USING btree ("ref_code");
    CREATE UNIQUE INDEX IF NOT EXISTS "testimonials_external_ref_idx" ON "testimonials" USING btree ("external_ref");
    CREATE UNIQUE INDEX IF NOT EXISTS "service_areas_slug_idx" ON "service_areas" USING btree ("slug");
    CREATE UNIQUE INDEX IF NOT EXISTS "midwives_slug_idx" ON "midwives" USING btree ("slug");
    CREATE UNIQUE INDEX IF NOT EXISTS "midwives_str_number_idx" ON "midwives" USING btree ("str_number");

    DROP INDEX IF EXISTS "midwives_site_idx";
    DROP INDEX IF EXISTS "service_areas_site_idx";
    DROP INDEX IF EXISTS "faq_site_idx";
    DROP INDEX IF EXISTS "testimonials_site_idx";
    DROP INDEX IF EXISTS "services_site_idx";
    DROP INDEX IF EXISTS "_articles_v_version_site_idx";
    DROP INDEX IF EXISTS "articles_site_idx";

    ALTER TABLE "midwives" DROP CONSTRAINT IF EXISTS "midwives_site_id_sites_id_fk";
    ALTER TABLE "service_areas" DROP CONSTRAINT IF EXISTS "service_areas_site_id_sites_id_fk";
    ALTER TABLE "faq" DROP CONSTRAINT IF EXISTS "faq_site_id_sites_id_fk";
    ALTER TABLE "testimonials" DROP CONSTRAINT IF EXISTS "testimonials_site_id_sites_id_fk";
    ALTER TABLE "services" DROP CONSTRAINT IF EXISTS "services_site_id_sites_id_fk";
    ALTER TABLE "_articles_v" DROP CONSTRAINT IF EXISTS "_articles_v_version_site_id_sites_id_fk";
    ALTER TABLE "articles" DROP CONSTRAINT IF EXISTS "articles_site_id_sites_id_fk";

    ALTER TABLE "midwives" DROP COLUMN IF EXISTS "site_id";
    ALTER TABLE "service_areas" DROP COLUMN IF EXISTS "site_id";
    ALTER TABLE "faq" DROP COLUMN IF EXISTS "site_id";
    ALTER TABLE "testimonials" DROP COLUMN IF EXISTS "site_id";
    ALTER TABLE "services" DROP COLUMN IF EXISTS "site_id";
    ALTER TABLE "_articles_v" DROP COLUMN IF EXISTS "version_site_id";
    ALTER TABLE "articles" DROP COLUMN IF EXISTS "site_id";
  `)
}
