import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * Rev doc2: tags, keywords, dan quickSummary berubah dari field array
 * menjadi text field biasa (koma / per baris). Kategori berubah dari
 * select enum menjadi teks bebas (bisa menambah kategori baru).
 * Media mendapat field description (detail attachment).
 *
 * Backfill memakai string_agg agar data lama di tabel array tidak hilang.
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "articles"
      ADD COLUMN IF NOT EXISTS "quick_summary" varchar,
      ADD COLUMN IF NOT EXISTS "tags" varchar,
      ADD COLUMN IF NOT EXISTS "keywords" varchar;
    ALTER TABLE "_articles_v"
      ADD COLUMN IF NOT EXISTS "version_quick_summary" varchar,
      ADD COLUMN IF NOT EXISTS "version_tags" varchar,
      ADD COLUMN IF NOT EXISTS "version_keywords" varchar;

    UPDATE "articles" a
      SET "quick_summary" = sub.q
      FROM (
        SELECT "_parent_id", string_agg("point", E'\n' ORDER BY "_order") AS q
        FROM "articles_quick_summary" GROUP BY "_parent_id"
      ) sub
      WHERE sub."_parent_id" = a."id" AND a."quick_summary" IS NULL;

    UPDATE "articles" a
      SET "tags" = sub.q
      FROM (
        SELECT "_parent_id", string_agg("tag", ', ' ORDER BY "_order") AS q
        FROM "articles_tags" GROUP BY "_parent_id"
      ) sub
      WHERE sub."_parent_id" = a."id" AND a."tags" IS NULL;

    UPDATE "articles" a
      SET "keywords" = sub.q
      FROM (
        SELECT "_parent_id", string_agg("keyword", ', ' ORDER BY "_order") AS q
        FROM "articles_keywords" GROUP BY "_parent_id"
      ) sub
      WHERE sub."_parent_id" = a."id" AND a."keywords" IS NULL;

    UPDATE "_articles_v" v
      SET "version_quick_summary" = sub.q
      FROM (
        SELECT "_parent_id", string_agg("point", E'\n' ORDER BY "_order") AS q
        FROM "_articles_v_version_quick_summary" GROUP BY "_parent_id"
      ) sub
      WHERE sub."_parent_id" = v."id" AND v."version_quick_summary" IS NULL;

    UPDATE "_articles_v" v
      SET "version_tags" = sub.q
      FROM (
        SELECT "_parent_id", string_agg("tag", ', ' ORDER BY "_order") AS q
        FROM "_articles_v_version_tags" GROUP BY "_parent_id"
      ) sub
      WHERE sub."_parent_id" = v."id" AND v."version_tags" IS NULL;

    UPDATE "_articles_v" v
      SET "version_keywords" = sub.q
      FROM (
        SELECT "_parent_id", string_agg("keyword", ', ' ORDER BY "_order") AS q
        FROM "_articles_v_version_keywords" GROUP BY "_parent_id"
      ) sub
      WHERE sub."_parent_id" = v."id" AND v."version_keywords" IS NULL;

    ALTER TABLE "articles" ALTER COLUMN "category" TYPE varchar USING "category"::text;
    ALTER TABLE "_articles_v" ALTER COLUMN "version_category" TYPE varchar USING "version_category"::text;

    ALTER TABLE "media" ADD COLUMN IF NOT EXISTS "description" varchar;

    DROP TABLE IF EXISTS "articles_quick_summary";
    DROP TABLE IF EXISTS "articles_tags";
    DROP TABLE IF EXISTS "articles_keywords";
    DROP TABLE IF EXISTS "_articles_v_version_quick_summary";
    DROP TABLE IF EXISTS "_articles_v_version_tags";
    DROP TABLE IF EXISTS "_articles_v_version_keywords";
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS "articles_quick_summary" (
      "_order" integer NOT NULL, "_parent_id" integer NOT NULL,
      "id" varchar PRIMARY KEY NOT NULL, "point" varchar, "_uuid" varchar
    );
    CREATE TABLE IF NOT EXISTS "articles_tags" (
      "_order" integer NOT NULL, "_parent_id" integer NOT NULL,
      "id" varchar PRIMARY KEY NOT NULL, "tag" varchar, "_uuid" varchar
    );
    CREATE TABLE IF NOT EXISTS "articles_keywords" (
      "_order" integer NOT NULL, "_parent_id" integer NOT NULL,
      "id" varchar PRIMARY KEY NOT NULL, "keyword" varchar, "_uuid" varchar
    );
    CREATE TABLE IF NOT EXISTS "_articles_v_version_quick_summary" (
      "_order" integer NOT NULL, "_parent_id" integer NOT NULL,
      "id" serial PRIMARY KEY NOT NULL, "point" varchar, "_uuid" varchar
    );
    CREATE TABLE IF NOT EXISTS "_articles_v_version_tags" (
      "_order" integer NOT NULL, "_parent_id" integer NOT NULL,
      "id" serial PRIMARY KEY NOT NULL, "tag" varchar, "_uuid" varchar
    );
    CREATE TABLE IF NOT EXISTS "_articles_v_version_keywords" (
      "_order" integer NOT NULL, "_parent_id" integer NOT NULL,
      "id" serial PRIMARY KEY NOT NULL, "keyword" varchar, "_uuid" varchar
    );

    ALTER TABLE "media" DROP COLUMN IF EXISTS "description";
    ALTER TABLE "articles" DROP COLUMN IF EXISTS "keywords";
    ALTER TABLE "articles" DROP COLUMN IF EXISTS "tags";
    ALTER TABLE "articles" DROP COLUMN IF EXISTS "quick_summary";
    ALTER TABLE "_articles_v" DROP COLUMN IF EXISTS "version_keywords";
    ALTER TABLE "_articles_v" DROP COLUMN IF EXISTS "version_tags";
    ALTER TABLE "_articles_v" DROP COLUMN IF EXISTS "version_quick_summary";
  `)
}
