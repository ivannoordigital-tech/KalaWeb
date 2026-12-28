import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * Artikel: tags + ringkasan cepat + sticky.
 * Koleksi baru: newsletter_subscribers.
 * SiteHomeSettings: grup articlePromo (banner promo artikel).
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "articles"
      ADD COLUMN IF NOT EXISTS "is_sticky" boolean DEFAULT false;
    ALTER TABLE "_articles_v"
      ADD COLUMN IF NOT EXISTS "version_is_sticky" boolean DEFAULT false;

    CREATE TABLE IF NOT EXISTS "articles_tags" (
      "_order" integer NOT NULL,
      "_parent_id" integer NOT NULL,
      "id" varchar PRIMARY KEY NOT NULL,
      "tag" varchar
    );
    CREATE INDEX IF NOT EXISTS "articles_tags_order_idx" ON "articles_tags" USING btree ("_order");
    CREATE INDEX IF NOT EXISTS "articles_tags_parent_id_idx" ON "articles_tags" USING btree ("_parent_id");
    ALTER TABLE "articles_tags" ADD CONSTRAINT "articles_tags_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."articles"("id") ON DELETE cascade ON UPDATE no action;

    CREATE TABLE IF NOT EXISTS "_articles_v_version_tags" (
      "_order" integer NOT NULL,
      "_parent_id" integer NOT NULL,
      "id" varchar PRIMARY KEY NOT NULL,
      "tag" varchar
    );
    CREATE INDEX IF NOT EXISTS "_articles_v_version_tags_order_idx" ON "_articles_v_version_tags" USING btree ("_order");
    CREATE INDEX IF NOT EXISTS "_articles_v_version_tags_parent_id_idx" ON "_articles_v_version_tags" USING btree ("_parent_id");
    ALTER TABLE "_articles_v_version_tags" ADD CONSTRAINT "_articles_v_version_tags_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_articles_v"("id") ON DELETE cascade ON UPDATE no action;

    CREATE TABLE IF NOT EXISTS "articles_quick_summary" (
      "_order" integer NOT NULL,
      "_parent_id" integer NOT NULL,
      "id" varchar PRIMARY KEY NOT NULL,
      "point" varchar
    );
    CREATE INDEX IF NOT EXISTS "articles_quick_summary_order_idx" ON "articles_quick_summary" USING btree ("_order");
    CREATE INDEX IF NOT EXISTS "articles_quick_summary_parent_id_idx" ON "articles_quick_summary" USING btree ("_parent_id");
    ALTER TABLE "articles_quick_summary" ADD CONSTRAINT "articles_quick_summary_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."articles"("id") ON DELETE cascade ON UPDATE no action;

    CREATE TABLE IF NOT EXISTS "_articles_v_version_quick_summary" (
      "_order" integer NOT NULL,
      "_parent_id" integer NOT NULL,
      "id" varchar PRIMARY KEY NOT NULL,
      "point" varchar
    );
    CREATE INDEX IF NOT EXISTS "_articles_v_version_quick_summary_order_idx" ON "_articles_v_version_quick_summary" USING btree ("_order");
    CREATE INDEX IF NOT EXISTS "_articles_v_version_quick_summary_parent_id_idx" ON "_articles_v_version_quick_summary" USING btree ("_parent_id");
    ALTER TABLE "_articles_v_version_quick_summary" ADD CONSTRAINT "_articles_v_version_quick_summary_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_articles_v"("id") ON DELETE cascade ON UPDATE no action;

    CREATE TABLE IF NOT EXISTS "newsletter_subscribers" (
      "id" serial PRIMARY KEY NOT NULL,
      "email" varchar NOT NULL,
      "consent" boolean NOT NULL DEFAULT false,
      "source" varchar DEFAULT 'blog',
      "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
      "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
    );
    CREATE INDEX IF NOT EXISTS "newsletter_subscribers_email_idx" ON "newsletter_subscribers" USING btree ("email");

    ALTER TABLE "site_home_settings"
      ADD COLUMN IF NOT EXISTS "article_promo_enabled" boolean DEFAULT false,
      ADD COLUMN IF NOT EXISTS "article_promo_badge" varchar,
      ADD COLUMN IF NOT EXISTS "article_promo_title" varchar,
      ADD COLUMN IF NOT EXISTS "article_promo_text" varchar,
      ADD COLUMN IF NOT EXISTS "article_promo_cta_label" varchar,
      ADD COLUMN IF NOT EXISTS "article_promo_cta_url" varchar;
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "site_home_settings"
      DROP COLUMN IF EXISTS "article_promo_cta_url",
      DROP COLUMN IF EXISTS "article_promo_cta_label",
      DROP COLUMN IF EXISTS "article_promo_text",
      DROP COLUMN IF EXISTS "article_promo_title",
      DROP COLUMN IF EXISTS "article_promo_badge",
      DROP COLUMN IF EXISTS "article_promo_enabled";

    DROP TABLE IF EXISTS "newsletter_subscribers";

    DROP TABLE IF EXISTS "_articles_v_version_quick_summary";
    DROP TABLE IF EXISTS "articles_quick_summary";
    DROP TABLE IF EXISTS "_articles_v_version_tags";
    DROP TABLE IF EXISTS "articles_tags";

    ALTER TABLE "_articles_v" DROP COLUMN IF EXISTS "version_is_sticky";
    ALTER TABLE "articles" DROP COLUMN IF EXISTS "is_sticky";
  `)
}
