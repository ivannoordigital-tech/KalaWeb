import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * Perbaikan migrasi 20261211_120000/130000: tabel array versi articles
 * (_articles_v_version_tags, _articles_v_version_quick_summary) memakai
 * "id" serial + "_uuid" (pola _articles_v_version_keywords), bukan varchar.
 * Tabel-tabel ini masih kosong karena insert pertama gagal, jadi aman
 * dibuat ulang. Tabel root articles_tags/articles_quick_summary tetap
 * memakai id varchar seperti articles_keywords.
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    DROP TABLE IF EXISTS "_articles_v_version_quick_summary";
    DROP TABLE IF EXISTS "_articles_v_version_tags";

    CREATE TABLE "_articles_v_version_tags" (
      "_order" integer NOT NULL,
      "_parent_id" integer NOT NULL,
      "id" serial PRIMARY KEY NOT NULL,
      "tag" varchar,
      "_uuid" varchar
    );
    CREATE INDEX "_articles_v_version_tags_order_idx" ON "_articles_v_version_tags" USING btree ("_order");
    CREATE INDEX "_articles_v_version_tags_parent_id_idx" ON "_articles_v_version_tags" USING btree ("_parent_id");
    ALTER TABLE "_articles_v_version_tags" ADD CONSTRAINT "_articles_v_version_tags_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_articles_v"("id") ON DELETE cascade ON UPDATE no action;

    CREATE TABLE "_articles_v_version_quick_summary" (
      "_order" integer NOT NULL,
      "_parent_id" integer NOT NULL,
      "id" serial PRIMARY KEY NOT NULL,
      "point" varchar,
      "_uuid" varchar
    );
    CREATE INDEX "_articles_v_version_quick_summary_order_idx" ON "_articles_v_version_quick_summary" USING btree ("_order");
    CREATE INDEX "_articles_v_version_quick_summary_parent_id_idx" ON "_articles_v_version_quick_summary" USING btree ("_parent_id");
    ALTER TABLE "_articles_v_version_quick_summary" ADD CONSTRAINT "_articles_v_version_quick_summary_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_articles_v"("id") ON DELETE cascade ON UPDATE no action;
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    DROP TABLE IF EXISTS "_articles_v_version_quick_summary";
    DROP TABLE IF EXISTS "_articles_v_version_tags";

    CREATE TABLE "_articles_v_version_tags" (
      "_order" integer NOT NULL,
      "_parent_id" integer NOT NULL,
      "id" varchar PRIMARY KEY NOT NULL,
      "tag" varchar,
      "_uuid" varchar
    );
    CREATE TABLE "_articles_v_version_quick_summary" (
      "_order" integer NOT NULL,
      "_parent_id" integer NOT NULL,
      "id" varchar PRIMARY KEY NOT NULL,
      "point" varchar,
      "_uuid" varchar
    );
  `)
}
