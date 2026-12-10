import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * Fase 1 (T1.5, T1.7): Menambahkan relasi `template` pada `pages` (dan versi)
 * serta `defaultPageType` & `defaultPageLayout` pada `page_templates`.
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "pages" ADD COLUMN IF NOT EXISTS "template_id" integer;
    ALTER TABLE "_pages_v" ADD COLUMN IF NOT EXISTS "version_template_id" integer;

    ALTER TABLE "page_templates" ADD COLUMN IF NOT EXISTS "default_page_type" varchar DEFAULT 'landing';
    ALTER TABLE "page_templates" ADD COLUMN IF NOT EXISTS "default_page_layout" varchar DEFAULT 'canvas';

    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'pages_template_id_page_templates_id_fk'
      ) THEN
        ALTER TABLE "pages" ADD CONSTRAINT "pages_template_id_page_templates_id_fk"
          FOREIGN KEY ("template_id") REFERENCES "public"."page_templates"("id") ON DELETE set null ON UPDATE no action;
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = '_pages_v_version_template_id_page_templates_id_fk'
      ) THEN
        ALTER TABLE "_pages_v" ADD CONSTRAINT "_pages_v_version_template_id_page_templates_id_fk"
          FOREIGN KEY ("version_template_id") REFERENCES "public"."page_templates"("id") ON DELETE set null ON UPDATE no action;
      END IF;
    END $$;

    CREATE INDEX IF NOT EXISTS "pages_template_idx" ON "pages" USING btree ("template_id");
    CREATE INDEX IF NOT EXISTS "_pages_v_version_template_idx" ON "_pages_v" USING btree ("version_template_id");
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    DROP INDEX IF EXISTS "_pages_v_version_template_idx";
    DROP INDEX IF EXISTS "pages_template_idx";

    ALTER TABLE "_pages_v" DROP CONSTRAINT IF EXISTS "_pages_v_version_template_id_page_templates_id_fk";
    ALTER TABLE "pages" DROP CONSTRAINT IF EXISTS "pages_template_id_page_templates_id_fk";

    ALTER TABLE "page_templates" DROP COLUMN IF EXISTS "default_page_layout";
    ALTER TABLE "page_templates" DROP COLUMN IF EXISTS "default_page_type";
    ALTER TABLE "_pages_v" DROP COLUMN IF EXISTS "version_template_id";
    ALTER TABLE "pages" DROP COLUMN IF EXISTS "template_id";
  `)
}
