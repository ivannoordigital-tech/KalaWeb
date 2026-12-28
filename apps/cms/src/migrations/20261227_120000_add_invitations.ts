import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * Fase 1 Undangan Digital Kala: fondasi data.
 *
 * Menambahkan:
 * - Tabel `invitations` + `invitations_rels` (foto hasMany ke media).
 * - Tabel `invitation_rsvps` (FK cascade ke invitations).
 * - Tabel `invitation_tombstones` (customer_slug unik).
 * - Tabel `invitation_audit_logs` (invitation_id string tanpa FK).
 * - Kolom `media.invitation_id` + FK + index.
 * - Kolom relasi pada `payload_locked_documents_rels` untuk 4 koleksi baru.
 *
 * Catatan: select disimpan sebagai varchar (mengikuti konvensi migrasi terbaru repo);
 * `event_date` disimpan sebagai varchar YYYY-MM-DD.
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    -- ============================================================
    -- 1. invitations
    -- ============================================================
    CREATE TABLE IF NOT EXISTS "invitations" (
      "id" serial PRIMARY KEY NOT NULL,
      "customer_name" varchar NOT NULL,
      "customer_slug" varchar NOT NULL,
      "edit_token_hash" varchar NOT NULL,
      "status" varchar DEFAULT 'draft' NOT NULL,
      "template_id" varchar DEFAULT 'kala-01' NOT NULL,
      "event_title" varchar,
      "celebrated_name" varchar,
      "event_date" varchar,
      "event_time" varchar,
      "location_name" varchar,
      "maps_url" varchar,
      "opening_text" varchar,
      "greeting_text" varchar,
      "closing_text" varchar,
      "published_at" timestamp(3) with time zone,
      "purge_at" timestamp(3) with time zone,
      "draft_expires_at" timestamp(3) with time zone,
      "view_count" numeric DEFAULT 0,
      "cta_click_count" numeric DEFAULT 0,
      "created_by_id" integer,
      "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
      "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
    );

    CREATE TABLE IF NOT EXISTS "invitations_rels" (
      "id" serial PRIMARY KEY NOT NULL,
      "order" integer,
      "parent_id" integer NOT NULL,
      "path" varchar NOT NULL,
      "media_id" integer
    );

    CREATE UNIQUE INDEX IF NOT EXISTS "invitations_customer_slug_idx" ON "invitations" USING btree ("customer_slug");
    CREATE UNIQUE INDEX IF NOT EXISTS "invitations_edit_token_hash_idx" ON "invitations" USING btree ("edit_token_hash");
    CREATE INDEX IF NOT EXISTS "invitations_status_idx" ON "invitations" USING btree ("status");
    CREATE INDEX IF NOT EXISTS "invitations_purge_at_idx" ON "invitations" USING btree ("purge_at");
    CREATE INDEX IF NOT EXISTS "invitations_draft_expires_at_idx" ON "invitations" USING btree ("draft_expires_at");
    CREATE INDEX IF NOT EXISTS "invitations_updated_at_idx" ON "invitations" USING btree ("updated_at");
    CREATE INDEX IF NOT EXISTS "invitations_created_at_idx" ON "invitations" USING btree ("created_at");

    CREATE INDEX IF NOT EXISTS "invitations_rels_order_idx" ON "invitations_rels" USING btree ("order");
    CREATE INDEX IF NOT EXISTS "invitations_rels_parent_idx" ON "invitations_rels" USING btree ("parent_id");
    CREATE INDEX IF NOT EXISTS "invitations_rels_path_idx" ON "invitations_rels" USING btree ("path");
    CREATE INDEX IF NOT EXISTS "invitations_rels_media_id_idx" ON "invitations_rels" USING btree ("media_id");

    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'invitations_created_by_id_users_id_fk'
      ) THEN
        ALTER TABLE "invitations" ADD CONSTRAINT "invitations_created_by_id_users_id_fk"
          FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'invitations_rels_parent_fk'
      ) THEN
        ALTER TABLE "invitations_rels" ADD CONSTRAINT "invitations_rels_parent_fk"
          FOREIGN KEY ("parent_id") REFERENCES "public"."invitations"("id") ON DELETE cascade ON UPDATE no action;
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'invitations_rels_media_id_media_id_fk'
      ) THEN
        ALTER TABLE "invitations_rels" ADD CONSTRAINT "invitations_rels_media_id_media_id_fk"
          FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
      END IF;
    END $$;

    -- ============================================================
    -- 2. invitation_rsvps (hard delete, cascade saat undangan dihapus)
    -- ============================================================
    CREATE TABLE IF NOT EXISTS "invitation_rsvps" (
      "id" serial PRIMARY KEY NOT NULL,
      "invitation_id" integer NOT NULL,
      "guest_name" varchar NOT NULL,
      "attendance" varchar NOT NULL,
      "message" varchar,
      "consent_at" timestamp(3) with time zone NOT NULL,
      "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
      "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
    );

    CREATE INDEX IF NOT EXISTS "invitation_rsvps_invitation_idx" ON "invitation_rsvps" USING btree ("invitation_id");
    CREATE INDEX IF NOT EXISTS "invitation_rsvps_updated_at_idx" ON "invitation_rsvps" USING btree ("updated_at");
    CREATE INDEX IF NOT EXISTS "invitation_rsvps_created_at_idx" ON "invitation_rsvps" USING btree ("created_at");

    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'invitation_rsvps_invitation_id_invitations_id_fk'
      ) THEN
        ALTER TABLE "invitation_rsvps" ADD CONSTRAINT "invitation_rsvps_invitation_id_invitations_id_fk"
          FOREIGN KEY ("invitation_id") REFERENCES "public"."invitations"("id") ON DELETE cascade ON UPDATE no action;
      END IF;
    END $$;

    -- ============================================================
    -- 3. invitation_tombstones (kunci slug + penanda 410)
    -- ============================================================
    CREATE TABLE IF NOT EXISTS "invitation_tombstones" (
      "id" serial PRIMARY KEY NOT NULL,
      "customer_slug" varchar NOT NULL,
      "purged_at" timestamp(3) with time zone NOT NULL,
      "reason" varchar NOT NULL,
      "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
      "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS "invitation_tombstones_customer_slug_idx" ON "invitation_tombstones" USING btree ("customer_slug");
    CREATE INDEX IF NOT EXISTS "invitation_tombstones_updated_at_idx" ON "invitation_tombstones" USING btree ("updated_at");
    CREATE INDEX IF NOT EXISTS "invitation_tombstones_created_at_idx" ON "invitation_tombstones" USING btree ("created_at");

    -- ============================================================
    -- 4. invitation_audit_logs (tanpa FK agar bertahan setelah purge)
    -- ============================================================
    CREATE TABLE IF NOT EXISTS "invitation_audit_logs" (
      "id" serial PRIMARY KEY NOT NULL,
      "invitation_id" varchar NOT NULL,
      "invitation_slug" varchar,
      "actor_type" varchar DEFAULT 'system' NOT NULL,
      "actor_id" varchar,
      "action" varchar NOT NULL,
      "meta" jsonb,
      "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
      "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
    );

    CREATE INDEX IF NOT EXISTS "invitation_audit_logs_invitation_id_idx" ON "invitation_audit_logs" USING btree ("invitation_id");
    CREATE INDEX IF NOT EXISTS "invitation_audit_logs_updated_at_idx" ON "invitation_audit_logs" USING btree ("updated_at");
    CREATE INDEX IF NOT EXISTS "invitation_audit_logs_created_at_idx" ON "invitation_audit_logs" USING btree ("created_at");

    -- ============================================================
    -- 5. media.invitation_id
    -- ============================================================
    ALTER TABLE "media" ADD COLUMN IF NOT EXISTS "invitation_id" integer;

    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'media_invitation_id_invitations_id_fk'
      ) THEN
        ALTER TABLE "media" ADD CONSTRAINT "media_invitation_id_invitations_id_fk"
          FOREIGN KEY ("invitation_id") REFERENCES "public"."invitations"("id") ON DELETE set null ON UPDATE no action;
      END IF;
    END $$;

    CREATE INDEX IF NOT EXISTS "media_invitation_idx" ON "media" USING btree ("invitation_id");

    -- ============================================================
    -- 6. payload_locked_documents_rels (relasi koleksi baru)
    -- ============================================================
    ALTER TABLE "payload_locked_documents_rels" ADD COLUMN IF NOT EXISTS "invitations_id" integer;
    ALTER TABLE "payload_locked_documents_rels" ADD COLUMN IF NOT EXISTS "invitation_rsvps_id" integer;
    ALTER TABLE "payload_locked_documents_rels" ADD COLUMN IF NOT EXISTS "invitation_tombstones_id" integer;
    ALTER TABLE "payload_locked_documents_rels" ADD COLUMN IF NOT EXISTS "invitation_audit_logs_id" integer;

    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'payload_locked_documents_rels_invitations_fk'
      ) THEN
        ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_invitations_fk"
          FOREIGN KEY ("invitations_id") REFERENCES "public"."invitations"("id") ON DELETE cascade ON UPDATE no action;
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'payload_locked_documents_rels_invitation_rsvps_fk'
      ) THEN
        ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_invitation_rsvps_fk"
          FOREIGN KEY ("invitation_rsvps_id") REFERENCES "public"."invitation_rsvps"("id") ON DELETE cascade ON UPDATE no action;
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'payload_locked_documents_rels_invitation_tombstones_fk'
      ) THEN
        ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_invitation_tombstones_fk"
          FOREIGN KEY ("invitation_tombstones_id") REFERENCES "public"."invitation_tombstones"("id") ON DELETE cascade ON UPDATE no action;
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'payload_locked_documents_rels_invitation_audit_logs_fk'
      ) THEN
        ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_invitation_audit_logs_fk"
          FOREIGN KEY ("invitation_audit_logs_id") REFERENCES "public"."invitation_audit_logs"("id") ON DELETE cascade ON UPDATE no action;
      END IF;
    END $$;

    CREATE INDEX IF NOT EXISTS "payload_locked_documents_rels_invitations_id_idx" ON "payload_locked_documents_rels" USING btree ("invitations_id");
    CREATE INDEX IF NOT EXISTS "payload_locked_documents_rels_invitation_rsvps_id_idx" ON "payload_locked_documents_rels" USING btree ("invitation_rsvps_id");
    CREATE INDEX IF NOT EXISTS "payload_locked_documents_rels_invitation_tombstones_id_idx" ON "payload_locked_documents_rels" USING btree ("invitation_tombstones_id");
    CREATE INDEX IF NOT EXISTS "payload_locked_documents_rels_invitation_audit_logs_id_idx" ON "payload_locked_documents_rels" USING btree ("invitation_audit_logs_id");
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    DROP INDEX IF EXISTS "payload_locked_documents_rels_invitation_audit_logs_id_idx";
    DROP INDEX IF EXISTS "payload_locked_documents_rels_invitation_tombstones_id_idx";
    DROP INDEX IF EXISTS "payload_locked_documents_rels_invitation_rsvps_id_idx";
    DROP INDEX IF EXISTS "payload_locked_documents_rels_invitations_id_idx";

    ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_invitation_audit_logs_fk";
    ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_invitation_tombstones_fk";
    ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_invitation_rsvps_fk";
    ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_invitations_fk";

    ALTER TABLE "payload_locked_documents_rels" DROP COLUMN IF EXISTS "invitation_audit_logs_id";
    ALTER TABLE "payload_locked_documents_rels" DROP COLUMN IF EXISTS "invitation_tombstones_id";
    ALTER TABLE "payload_locked_documents_rels" DROP COLUMN IF EXISTS "invitation_rsvps_id";
    ALTER TABLE "payload_locked_documents_rels" DROP COLUMN IF EXISTS "invitations_id";

    DROP INDEX IF EXISTS "media_invitation_idx";
    ALTER TABLE "media" DROP CONSTRAINT IF EXISTS "media_invitation_id_invitations_id_fk";
    ALTER TABLE "media" DROP COLUMN IF EXISTS "invitation_id";

    DROP TABLE IF EXISTS "invitation_audit_logs" CASCADE;
    DROP TABLE IF EXISTS "invitation_tombstones" CASCADE;
    DROP TABLE IF EXISTS "invitation_rsvps" CASCADE;
    DROP TABLE IF EXISTS "invitations_rels" CASCADE;
    DROP TABLE IF EXISTS "invitations" CASCADE;
  `)
}
