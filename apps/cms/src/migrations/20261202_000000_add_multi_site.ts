import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * MULTI-SITE-001: fondasi multi-site.
 *
 * - Membuat koleksi `sites` + array `sites_domains`.
 * - Menambahkan relasi `site` ke pages, _pages_v, redirects, deployments, media.
 * - Mengisi site `main` dan mem-backfill seluruh dokumen lama.
 * - Mengubah unique slug pages dari global menjadi per-site.
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    CREATE TYPE "public"."enum_sites_status" AS ENUM('active', 'draft', 'archived');
    CREATE TYPE "public"."enum_sites_tracking_mode" AS ENUM('builtin', 'external-tracker', 'none');
    CREATE TYPE "public"."enum_sites_tracking_meta_pixel_owner" AS ENUM('builtin', 'external-tracker');
    CREATE TYPE "public"."enum_sites_tracking_consent_mode" AS ENUM('after-consent', 'always');
    CREATE TYPE "public"."enum_sites_seo_robots" AS ENUM('index', 'noindex');

    CREATE TABLE "sites" (
      "id" serial PRIMARY KEY NOT NULL,
      "name" varchar NOT NULL,
      "slug" varchar NOT NULL,
      "status" "enum_sites_status" DEFAULT 'active',
      "brand_logo_url" varchar,
      "brand_primary_color" varchar,
      "brand_accent_color" varchar,
      "tracking_mode" "enum_sites_tracking_mode" DEFAULT 'builtin',
      "tracking_external_tracker_url" varchar DEFAULT 'https://app.kalababyspa.online/assets/external-tracker.js',
      "tracking_tenant_hint" varchar,
      "tracking_cta_base_url" varchar DEFAULT 'https://app.kalababyspa.online/cta',
      "tracking_cta_divisi" varchar DEFAULT 'iklan-utama',
      "tracking_meta_pixel_id" varchar,
      "tracking_meta_pixel_owner" "enum_sites_tracking_meta_pixel_owner" DEFAULT 'builtin',
      "tracking_gtm_id" varchar,
      "tracking_ga4_id" varchar,
      "tracking_clarity_id" varchar,
      "tracking_consent_mode" "enum_sites_tracking_consent_mode" DEFAULT 'after-consent',
      "whatsapp_number" varchar,
      "whatsapp_formatted" varchar,
      "whatsapp_greeting" varchar,
      "seo_title_suffix" varchar,
      "seo_default_description" varchar,
      "seo_robots" "enum_sites_seo_robots" DEFAULT 'index',
      "seo_sitemap_enabled" boolean DEFAULT true,
      "deploy_hook_url" varchar,
      "deploy_project_name" varchar,
      "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
      "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
    );

    CREATE TABLE "sites_domains" (
      "id" serial PRIMARY KEY NOT NULL,
      "_order" integer NOT NULL,
      "_parent_id" integer NOT NULL,
      "host" varchar NOT NULL,
      "is_primary" boolean
    );

    CREATE UNIQUE INDEX "sites_slug_idx" ON "sites" USING btree ("slug");
    CREATE INDEX "sites_updated_at_idx" ON "sites" USING btree ("updated_at");
    CREATE INDEX "sites_created_at_idx" ON "sites" USING btree ("created_at");
    CREATE INDEX "sites_domains_order_idx" ON "sites_domains" USING btree ("_order");
    CREATE INDEX "sites_domains_parent_id_idx" ON "sites_domains" USING btree ("_parent_id");

    ALTER TABLE "sites_domains" ADD CONSTRAINT "sites_domains_parent_id_fk"
      FOREIGN KEY ("_parent_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;

    -- Site default (hanya jika belum ada).
    INSERT INTO "sites" (
      "name", "slug", "status",
      "tracking_mode", "tracking_meta_pixel_id", "tracking_meta_pixel_owner",
      "tracking_cta_base_url", "tracking_cta_divisi", "tracking_consent_mode",
      "whatsapp_number", "seo_robots", "seo_sitemap_enabled"
    )
    SELECT
      'Kala Moms and Baby Spa', 'main', 'active',
      'builtin', '1465457801784141', 'builtin',
      'https://app.kalababyspa.online/cta', 'iklan-utama', 'after-consent',
      '6285794210526', 'index', true
    WHERE NOT EXISTS (SELECT 1 FROM "sites" WHERE "slug" = 'main');

    INSERT INTO "sites_domains" ("_order", "_parent_id", "host", "is_primary")
    SELECT 1, "id", 'kalababyspa.com', true
    FROM "sites"
    WHERE "slug" = 'main'
      AND NOT EXISTS (
        SELECT 1 FROM "sites_domains" d
        WHERE d."_parent_id" = "sites"."id" AND d."host" = 'kalababyspa.com'
      );

    -- Relasi site pada konten.
    ALTER TABLE "pages" ADD COLUMN "site_id" integer;
    ALTER TABLE "_pages_v" ADD COLUMN "version_site_id" integer;
    ALTER TABLE "redirects" ADD COLUMN "site_id" integer;
    ALTER TABLE "deployments" ADD COLUMN "site_id" integer;
    ALTER TABLE "media" ADD COLUMN "site_id" integer;

    -- Backfill ke site main.
    UPDATE "pages" SET "site_id" = (SELECT "id" FROM "sites" WHERE "slug" = 'main') WHERE "site_id" IS NULL;
    UPDATE "_pages_v" SET "version_site_id" = (SELECT "id" FROM "sites" WHERE "slug" = 'main') WHERE "version_site_id" IS NULL;
    UPDATE "redirects" SET "site_id" = (SELECT "id" FROM "sites" WHERE "slug" = 'main') WHERE "site_id" IS NULL;
    UPDATE "deployments" SET "site_id" = (SELECT "id" FROM "sites" WHERE "slug" = 'main') WHERE "site_id" IS NULL;

    ALTER TABLE "pages" ADD CONSTRAINT "pages_site_id_sites_id_fk"
      FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE restrict ON UPDATE no action;
    ALTER TABLE "_pages_v" ADD CONSTRAINT "_pages_v_version_site_id_sites_id_fk"
      FOREIGN KEY ("version_site_id") REFERENCES "public"."sites"("id") ON DELETE restrict ON UPDATE no action;
    ALTER TABLE "redirects" ADD CONSTRAINT "redirects_site_id_sites_id_fk"
      FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE set null ON UPDATE no action;
    ALTER TABLE "deployments" ADD CONSTRAINT "deployments_site_id_sites_id_fk"
      FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE set null ON UPDATE no action;
    ALTER TABLE "media" ADD CONSTRAINT "media_site_id_sites_id_fk"
      FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE set null ON UPDATE no action;

    CREATE INDEX "pages_site_idx" ON "pages" USING btree ("site_id");
    CREATE INDEX "_pages_v_version_site_idx" ON "_pages_v" USING btree ("version_site_id");
    CREATE INDEX "redirects_site_idx" ON "redirects" USING btree ("site_id");
    CREATE INDEX "deployments_site_idx" ON "deployments" USING btree ("site_id");
    CREATE INDEX "media_site_idx" ON "media" USING btree ("site_id");

    -- Payload menambahkan kolom relasi untuk setiap koleksi baru pada tabel lock.
    ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "sites_id" integer;
    ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_sites_id_sites_id_fk"
      FOREIGN KEY ("sites_id") REFERENCES "public"."sites"("id") ON DELETE set null ON UPDATE no action;
    CREATE INDEX "payload_locked_documents_rels_sites_id_idx" ON "payload_locked_documents_rels" USING btree ("sites_id");

    -- Slug unik per situs.
    DROP INDEX IF EXISTS "pages_slug_idx";
    CREATE UNIQUE INDEX "pages_site_slug_idx" ON "pages" USING btree ("site_id", "slug");
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    DROP INDEX IF EXISTS "pages_site_slug_idx";
    CREATE UNIQUE INDEX IF NOT EXISTS "pages_slug_idx" ON "pages" USING btree ("slug");

    DROP INDEX IF EXISTS "payload_locked_documents_rels_sites_id_idx";
    ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_sites_id_sites_id_fk";
    ALTER TABLE "payload_locked_documents_rels" DROP COLUMN IF EXISTS "sites_id";

    DROP INDEX IF EXISTS "media_site_idx";
    DROP INDEX IF EXISTS "deployments_site_idx";
    DROP INDEX IF EXISTS "redirects_site_idx";
    DROP INDEX IF EXISTS "_pages_v_version_site_idx";
    DROP INDEX IF EXISTS "pages_site_idx";

    ALTER TABLE "media" DROP CONSTRAINT IF EXISTS "media_site_id_sites_id_fk";
    ALTER TABLE "deployments" DROP CONSTRAINT IF EXISTS "deployments_site_id_sites_id_fk";
    ALTER TABLE "redirects" DROP CONSTRAINT IF EXISTS "redirects_site_id_sites_id_fk";
    ALTER TABLE "_pages_v" DROP CONSTRAINT IF EXISTS "_pages_v_version_site_id_sites_id_fk";
    ALTER TABLE "pages" DROP CONSTRAINT IF EXISTS "pages_site_id_sites_id_fk";

    ALTER TABLE "media" DROP COLUMN IF EXISTS "site_id";
    ALTER TABLE "deployments" DROP COLUMN IF EXISTS "site_id";
    ALTER TABLE "redirects" DROP COLUMN IF EXISTS "site_id";
    ALTER TABLE "_pages_v" DROP COLUMN IF EXISTS "version_site_id";
    ALTER TABLE "pages" DROP COLUMN IF EXISTS "site_id";

    DROP TABLE IF EXISTS "sites_domains" CASCADE;
    DROP TABLE IF EXISTS "sites" CASCADE;

    DROP TYPE IF EXISTS "public"."enum_sites_seo_robots";
    DROP TYPE IF EXISTS "public"."enum_sites_tracking_consent_mode";
    DROP TYPE IF EXISTS "public"."enum_sites_tracking_meta_pixel_owner";
    DROP TYPE IF EXISTS "public"."enum_sites_tracking_mode";
    DROP TYPE IF EXISTS "public"."enum_sites_status";
  `)
}
