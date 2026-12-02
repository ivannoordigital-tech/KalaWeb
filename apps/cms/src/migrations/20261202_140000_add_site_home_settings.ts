import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * SITE-CONTEXT-003 (Phase 3): koleksi `site-home-settings` (Konten Beranda per site).
 *
 * - Membuat tabel `site_home_settings` beserta 6 tabel array anak.
 * - Menambahkan kolom `site_home_settings_id` pada `payload_locked_documents_rels`.
 * - Memigrasikan data dari global `site_settings` lama ke dokumen site `main`.
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS "site_home_settings" (
      "id" serial PRIMARY KEY NOT NULL,
      "site_id" integer,
      "title" varchar,
      "analytics_gtm_id" varchar,
      "analytics_meta_pixel_id" varchar,
      "analytics_ga4_measurement_id" varchar,
      "analytics_gads_conversion_id" varchar,
      "analytics_tiktok_pixel_id" varchar,
      "analytics_clarity_project_id" varchar,
      "whatsapp_number" varchar,
      "whatsapp_number_formatted" varchar,
      "instagram" varchar,
      "operational_hours" varchar,
      "structured_hours_opens" varchar DEFAULT '08:00',
      "structured_hours_closes" varchar DEFAULT '17:00',
      "banner_group_announcement_banner" varchar,
      "banner_group_banner_start_date" timestamp(3) with time zone,
      "banner_group_banner_end_date" timestamp(3) with time zone,
      "hero_badge_text" varchar,
      "social_proof_text" varchar,
      "homepage_hero_headline" varchar,
      "homepage_hero_tagline" varchar,
      "homepage_hero_description" varchar,
      "homepage_promotion_title" varchar,
      "homepage_promotion_description" varchar,
      "homepage_promotion_service_name" varchar,
      "homepage_promotion_price" varchar,
      "homepage_promotion_original_price" varchar,
      "homepage_promotion_badge" varchar,
      "homepage_promotion_note" varchar,
      "homepage_promotion_capacity_note" varchar,
      "homepage_promotion_ref_code" varchar,
      "homepage_promotion_message" varchar,
      "homepage_section_headings_services_title" varchar,
      "homepage_section_headings_services_subtitle" varchar,
      "homepage_section_headings_reviews_title" varchar,
      "homepage_section_headings_faq_title" varchar,
      "homepage_bottom_cta_headline" varchar,
      "homepage_bottom_cta_subheadline" varchar,
      "homepage_bottom_cta_button_text" varchar,
      "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
      "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
    );

    CREATE TABLE IF NOT EXISTS "site_home_settings_coverage_cities" (
      "_order" integer NOT NULL,
      "_parent_id" integer NOT NULL,
      "id" varchar PRIMARY KEY NOT NULL,
      "name" varchar NOT NULL
    );

    CREATE TABLE IF NOT EXISTS "site_home_settings_homepage_pain_points" (
      "_order" integer NOT NULL,
      "_parent_id" integer NOT NULL,
      "id" varchar PRIMARY KEY NOT NULL,
      "title" varchar NOT NULL,
      "description" varchar NOT NULL
    );

    CREATE TABLE IF NOT EXISTS "site_home_settings_homepage_benefits" (
      "_order" integer NOT NULL,
      "_parent_id" integer NOT NULL,
      "id" varchar PRIMARY KEY NOT NULL,
      "title" varchar NOT NULL,
      "description" varchar NOT NULL
    );

    CREATE TABLE IF NOT EXISTS "site_home_settings_homepage_booking_steps" (
      "_order" integer NOT NULL,
      "_parent_id" integer NOT NULL,
      "id" varchar PRIMARY KEY NOT NULL,
      "title" varchar NOT NULL,
      "description" varchar NOT NULL
    );

    CREATE TABLE IF NOT EXISTS "site_home_settings_homepage_trust_badges" (
      "_order" integer NOT NULL,
      "_parent_id" integer NOT NULL,
      "id" varchar PRIMARY KEY NOT NULL,
      "title" varchar NOT NULL,
      "description" varchar
    );

    CREATE TABLE IF NOT EXISTS "site_home_settings_homepage_differentiators" (
      "_order" integer NOT NULL,
      "_parent_id" integer NOT NULL,
      "id" varchar PRIMARY KEY NOT NULL,
      "title" varchar NOT NULL,
      "description" varchar NOT NULL
    );

    ALTER TABLE "site_home_settings" ADD CONSTRAINT "site_home_settings_site_id_sites_id_fk"
      FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE restrict ON UPDATE no action;

    ALTER TABLE "site_home_settings_coverage_cities" ADD CONSTRAINT "site_home_settings_coverage_cities_parent_id_fk"
      FOREIGN KEY ("_parent_id") REFERENCES "public"."site_home_settings"("id") ON DELETE cascade ON UPDATE no action;
    ALTER TABLE "site_home_settings_homepage_pain_points" ADD CONSTRAINT "site_home_settings_homepage_pain_points_parent_id_fk"
      FOREIGN KEY ("_parent_id") REFERENCES "public"."site_home_settings"("id") ON DELETE cascade ON UPDATE no action;
    ALTER TABLE "site_home_settings_homepage_benefits" ADD CONSTRAINT "site_home_settings_homepage_benefits_parent_id_fk"
      FOREIGN KEY ("_parent_id") REFERENCES "public"."site_home_settings"("id") ON DELETE cascade ON UPDATE no action;
    ALTER TABLE "site_home_settings_homepage_booking_steps" ADD CONSTRAINT "site_home_settings_homepage_booking_steps_parent_id_fk"
      FOREIGN KEY ("_parent_id") REFERENCES "public"."site_home_settings"("id") ON DELETE cascade ON UPDATE no action;
    ALTER TABLE "site_home_settings_homepage_trust_badges" ADD CONSTRAINT "site_home_settings_homepage_trust_badges_parent_id_fk"
      FOREIGN KEY ("_parent_id") REFERENCES "public"."site_home_settings"("id") ON DELETE cascade ON UPDATE no action;
    ALTER TABLE "site_home_settings_homepage_differentiators" ADD CONSTRAINT "site_home_settings_homepage_differentiators_parent_id_fk"
      FOREIGN KEY ("_parent_id") REFERENCES "public"."site_home_settings"("id") ON DELETE cascade ON UPDATE no action;

    CREATE UNIQUE INDEX IF NOT EXISTS "site_home_settings_site_idx" ON "site_home_settings" USING btree ("site_id");
    CREATE INDEX IF NOT EXISTS "site_home_settings_updated_at_idx" ON "site_home_settings" USING btree ("updated_at");
    CREATE INDEX IF NOT EXISTS "site_home_settings_created_at_idx" ON "site_home_settings" USING btree ("created_at");

    CREATE INDEX IF NOT EXISTS "site_home_settings_coverage_cities_order_idx" ON "site_home_settings_coverage_cities" USING btree ("_order");
    CREATE INDEX IF NOT EXISTS "site_home_settings_coverage_cities_parent_id_idx" ON "site_home_settings_coverage_cities" USING btree ("_parent_id");
    CREATE INDEX IF NOT EXISTS "site_home_settings_homepage_pain_points_order_idx" ON "site_home_settings_homepage_pain_points" USING btree ("_order");
    CREATE INDEX IF NOT EXISTS "site_home_settings_homepage_pain_points_parent_id_idx" ON "site_home_settings_homepage_pain_points" USING btree ("_parent_id");
    CREATE INDEX IF NOT EXISTS "site_home_settings_homepage_benefits_order_idx" ON "site_home_settings_homepage_benefits" USING btree ("_order");
    CREATE INDEX IF NOT EXISTS "site_home_settings_homepage_benefits_parent_id_idx" ON "site_home_settings_homepage_benefits" USING btree ("_parent_id");
    CREATE INDEX IF NOT EXISTS "site_home_settings_homepage_booking_steps_order_idx" ON "site_home_settings_homepage_booking_steps" USING btree ("_order");
    CREATE INDEX IF NOT EXISTS "site_home_settings_homepage_booking_steps_parent_id_idx" ON "site_home_settings_homepage_booking_steps" USING btree ("_parent_id");
    CREATE INDEX IF NOT EXISTS "site_home_settings_homepage_trust_badges_order_idx" ON "site_home_settings_homepage_trust_badges" USING btree ("_order");
    CREATE INDEX IF NOT EXISTS "site_home_settings_homepage_trust_badges_parent_id_idx" ON "site_home_settings_homepage_trust_badges" USING btree ("_parent_id");
    CREATE INDEX IF NOT EXISTS "site_home_settings_homepage_differentiators_order_idx" ON "site_home_settings_homepage_differentiators" USING btree ("_order");
    CREATE INDEX IF NOT EXISTS "site_home_settings_homepage_differentiators_parent_id_idx" ON "site_home_settings_homepage_differentiators" USING btree ("_parent_id");

    ALTER TABLE "payload_locked_documents_rels" ADD COLUMN IF NOT EXISTS "site_home_settings_id" integer;
    ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_site_home_settings_fk"
      FOREIGN KEY ("site_home_settings_id") REFERENCES "public"."site_home_settings"("id") ON DELETE cascade ON UPDATE no action;
    CREATE INDEX IF NOT EXISTS "payload_locked_documents_rels_site_home_settings_id_idx" ON "payload_locked_documents_rels" USING btree ("site_home_settings_id");

    DO $$
    DECLARE
      v_main_site_id integer;
      v_main_site_name varchar;
      v_old_id integer;
      v_new_id integer;
    BEGIN
      SELECT "id", "name" INTO v_main_site_id, v_main_site_name
      FROM "sites"
      WHERE "slug" = 'main'
      LIMIT 1;

      SELECT "id" INTO v_old_id
      FROM "site_settings"
      ORDER BY "id" ASC
      LIMIT 1;

      IF v_main_site_id IS NOT NULL
         AND v_old_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM "site_home_settings" WHERE "site_id" = v_main_site_id)
      THEN
        INSERT INTO "site_home_settings" (
          "site_id",
          "title",
          "analytics_gtm_id",
          "analytics_meta_pixel_id",
          "analytics_ga4_measurement_id",
          "analytics_gads_conversion_id",
          "analytics_tiktok_pixel_id",
          "analytics_clarity_project_id",
          "whatsapp_number",
          "whatsapp_number_formatted",
          "instagram",
          "operational_hours",
          "structured_hours_opens",
          "structured_hours_closes",
          "banner_group_announcement_banner",
          "banner_group_banner_start_date",
          "banner_group_banner_end_date",
          "hero_badge_text",
          "social_proof_text",
          "homepage_hero_headline",
          "homepage_hero_tagline",
          "homepage_hero_description",
          "homepage_promotion_title",
          "homepage_promotion_description",
          "homepage_promotion_service_name",
          "homepage_promotion_price",
          "homepage_promotion_original_price",
          "homepage_promotion_badge",
          "homepage_promotion_note",
          "homepage_promotion_capacity_note",
          "homepage_promotion_ref_code",
          "homepage_promotion_message",
          "homepage_section_headings_services_title",
          "homepage_section_headings_services_subtitle",
          "homepage_section_headings_reviews_title",
          "homepage_section_headings_faq_title",
          "homepage_bottom_cta_headline",
          "homepage_bottom_cta_subheadline",
          "homepage_bottom_cta_button_text",
          "updated_at",
          "created_at"
        )
        SELECT
          v_main_site_id,
          COALESCE('Konten Beranda — ' || v_main_site_name, 'Konten Beranda'),
          "analytics_gtm_id",
          "analytics_meta_pixel_id",
          "analytics_ga4_measurement_id",
          "analytics_gads_conversion_id",
          "analytics_tiktok_pixel_id",
          "analytics_clarity_project_id",
          "whatsapp_number",
          "whatsapp_number_formatted",
          "instagram",
          "operational_hours",
          "structured_hours_opens",
          "structured_hours_closes",
          "banner_group_announcement_banner",
          "banner_group_banner_start_date",
          "banner_group_banner_end_date",
          "hero_badge_text",
          "social_proof_text",
          "homepage_hero_headline",
          "homepage_hero_tagline",
          "homepage_hero_description",
          "homepage_promotion_title",
          "homepage_promotion_description",
          "homepage_promotion_service_name",
          "homepage_promotion_price",
          "homepage_promotion_original_price",
          "homepage_promotion_badge",
          "homepage_promotion_note",
          "homepage_promotion_capacity_note",
          "homepage_promotion_ref_code",
          "homepage_promotion_message",
          "homepage_section_headings_services_title",
          "homepage_section_headings_services_subtitle",
          "homepage_section_headings_reviews_title",
          "homepage_section_headings_faq_title",
          "homepage_bottom_cta_headline",
          "homepage_bottom_cta_subheadline",
          "homepage_bottom_cta_button_text",
          COALESCE("updated_at", now()),
          COALESCE("created_at", now())
        FROM "site_settings"
        WHERE "id" = v_old_id
        RETURNING "id" INTO v_new_id;

        IF v_new_id IS NOT NULL THEN
          INSERT INTO "site_home_settings_coverage_cities" ("_order", "_parent_id", "id", "name")
          SELECT "_order", v_new_id, "id", "name"
          FROM "site_settings_coverage_cities"
          WHERE "_parent_id" = v_old_id;

          INSERT INTO "site_home_settings_homepage_pain_points" ("_order", "_parent_id", "id", "title", "description")
          SELECT "_order", v_new_id, "id", "title", "description"
          FROM "site_settings_homepage_pain_points"
          WHERE "_parent_id" = v_old_id;

          INSERT INTO "site_home_settings_homepage_benefits" ("_order", "_parent_id", "id", "title", "description")
          SELECT "_order", v_new_id, "id", "title", "description"
          FROM "site_settings_homepage_benefits"
          WHERE "_parent_id" = v_old_id;

          INSERT INTO "site_home_settings_homepage_booking_steps" ("_order", "_parent_id", "id", "title", "description")
          SELECT "_order", v_new_id, "id", "title", "description"
          FROM "site_settings_homepage_booking_steps"
          WHERE "_parent_id" = v_old_id;

          INSERT INTO "site_home_settings_homepage_trust_badges" ("_order", "_parent_id", "id", "title", "description")
          SELECT "_order", v_new_id, "id", "title", "description"
          FROM "site_settings_homepage_trust_badges"
          WHERE "_parent_id" = v_old_id;

          INSERT INTO "site_home_settings_homepage_differentiators" ("_order", "_parent_id", "id", "title", "description")
          SELECT "_order", v_new_id, "id", "title", "description"
          FROM "site_settings_homepage_differentiators"
          WHERE "_parent_id" = v_old_id;
        END IF;
      END IF;
    END $$;
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    DROP INDEX IF EXISTS "payload_locked_documents_rels_site_home_settings_id_idx";
    ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_site_home_settings_fk";
    ALTER TABLE "payload_locked_documents_rels" DROP COLUMN IF EXISTS "site_home_settings_id";

    DROP TABLE IF EXISTS "site_home_settings_homepage_differentiators" CASCADE;
    DROP TABLE IF EXISTS "site_home_settings_homepage_trust_badges" CASCADE;
    DROP TABLE IF EXISTS "site_home_settings_homepage_booking_steps" CASCADE;
    DROP TABLE IF EXISTS "site_home_settings_homepage_benefits" CASCADE;
    DROP TABLE IF EXISTS "site_home_settings_homepage_pain_points" CASCADE;
    DROP TABLE IF EXISTS "site_home_settings_coverage_cities" CASCADE;
    DROP TABLE IF EXISTS "site_home_settings" CASCADE;
  `)
}
