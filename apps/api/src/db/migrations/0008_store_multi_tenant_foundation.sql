-- Phase 1.3.3 Migration 0008: Store Multi-Tenant Foundation (Hybrid Marketplace Model)
-- Preserves all existing product, artisan, and order records without auto-assigning stores.

-- ── 1. Store & Membership Enums ──────────────────────────────────────────────

DO $$ BEGIN
  CREATE TYPE "public"."store_status" AS ENUM(
    'pending',
    'approved',
    'changes_requested',
    'rejected',
    'suspended',
    'archived'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "public"."store_application_status" AS ENUM(
    'pending',
    'approved',
    'changes_requested',
    'rejected'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "public"."store_member_role" AS ENUM('owner', 'manager', 'staff');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "public"."store_member_status" AS ENUM(
    'pending_invite',
    'active',
    'inactive',
    'revoked'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- ── 2. Stores Table ──────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "stores" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "slug" text NOT NULL UNIQUE,
  "name" text NOT NULL,
  "description" text DEFAULT '' NOT NULL,
  "district_id" uuid REFERENCES "districts"("id") ON DELETE RESTRICT,
  "location_city" text NOT NULL,
  "location_state" text DEFAULT 'Uttar Pradesh' NOT NULL,
  "status" "store_status" DEFAULT 'pending' NOT NULL,
  "created_by_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "reviewed_by_admin_id" uuid REFERENCES "users"("id") ON DELETE RESTRICT,
  "suspension_reason" text,
  "approved_at" timestamp with time zone,
  "suspended_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "stores_name_length_check" CHECK (char_length(trim("name")) >= 2)
);

CREATE UNIQUE INDEX IF NOT EXISTS "stores_slug_idx" ON "stores" ("slug");
CREATE INDEX IF NOT EXISTS "stores_status_idx" ON "stores" ("status");
CREATE INDEX IF NOT EXISTS "stores_district_idx" ON "stores" ("district_id");

-- ── 3. Store Applications Table ──────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "store_applications" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "applicant_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "proposed_slug" text NOT NULL,
  "proposed_name" text NOT NULL,
  "description" text DEFAULT '' NOT NULL,
  "district_id" uuid REFERENCES "districts"("id") ON DELETE RESTRICT,
  "location_city" text NOT NULL,
  "location_state" text DEFAULT 'Uttar Pradesh' NOT NULL,
  "status" "store_application_status" DEFAULT 'pending' NOT NULL,
  "reviewed_by_admin_id" uuid REFERENCES "users"("id") ON DELETE RESTRICT,
  "review_note" text,
  "approved_store_id" uuid REFERENCES "stores"("id") ON DELETE RESTRICT,
  "reviewed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "store_applications_name_length_check" CHECK (char_length(trim("proposed_name")) >= 2)
);

CREATE UNIQUE INDEX IF NOT EXISTS "store_applications_pending_slug_uidx"
  ON "store_applications" ("proposed_slug")
  WHERE "status" = 'pending';

CREATE UNIQUE INDEX IF NOT EXISTS "store_applications_pending_applicant_uidx"
  ON "store_applications" ("applicant_user_id")
  WHERE "status" = 'pending';

CREATE INDEX IF NOT EXISTS "store_applications_status_idx" ON "store_applications" ("status");
CREATE INDEX IF NOT EXISTS "store_applications_applicant_idx" ON "store_applications" ("applicant_user_id");

-- ── 4. Store Members Table ───────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "store_members" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "store_id" uuid NOT NULL REFERENCES "stores"("id") ON DELETE RESTRICT,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "member_role" "store_member_role" NOT NULL,
  "status" "store_member_status" DEFAULT 'pending_invite' NOT NULL,
  "invited_by_user_id" uuid REFERENCES "users"("id") ON DELETE RESTRICT,
  "accepted_at" timestamp with time zone,
  "revoked_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "store_members_store_user_uidx"
  ON "store_members" ("store_id", "user_id");
CREATE INDEX IF NOT EXISTS "store_members_user_status_idx"
  ON "store_members" ("user_id", "status");
CREATE INDEX IF NOT EXISTS "store_members_store_status_idx"
  ON "store_members" ("store_id", "status");

-- ── 5. Artisan-Store Authorizations Table ────────────────────────────────────

CREATE TABLE IF NOT EXISTS "artisan_store_authorizations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "artisan_id" uuid NOT NULL REFERENCES "artisan_profiles"("id") ON DELETE RESTRICT,
  "store_id" uuid NOT NULL REFERENCES "stores"("id") ON DELETE RESTRICT,
  "product_id" uuid REFERENCES "products"("id") ON DELETE RESTRICT,
  "status" text DEFAULT 'pending_artisan_consent' NOT NULL,
  "initiated_by_role" text NOT NULL,
  "artisan_consented_at" timestamp with time zone,
  "artisan_consent_actor_id" uuid REFERENCES "users"("id") ON DELETE RESTRICT,
  "expires_at" timestamp with time zone,
  "revoked_at" timestamp with time zone,
  "revocation_reason" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "artisan_store_auth_status_check"
    CHECK ("status" IN ('pending_artisan_consent', 'active', 'rejected', 'revoked', 'expired')),
  CONSTRAINT "artisan_store_auth_initiator_check"
    CHECK ("initiated_by_role" IN ('artisan', 'platform_admin')),
  CONSTRAINT "artisan_store_auth_consent_check"
    CHECK (
      "status" <> 'active'
      OR ("artisan_consented_at" IS NOT NULL AND "artisan_consent_actor_id" IS NOT NULL)
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS "artisan_store_auth_id_store_uidx"
  ON "artisan_store_authorizations" ("id", "store_id");

CREATE UNIQUE INDEX IF NOT EXISTS "artisan_store_auth_active_scope_uidx"
  ON "artisan_store_authorizations" (
    "artisan_id",
    "store_id",
    COALESCE("product_id", '00000000-0000-0000-0000-000000000000'::uuid)
  )
  WHERE "status" IN ('pending_artisan_consent', 'active');

CREATE INDEX IF NOT EXISTS "artisan_store_auth_store_status_idx"
  ON "artisan_store_authorizations" ("store_id", "status");
CREATE INDEX IF NOT EXISTS "artisan_store_auth_artisan_status_idx"
  ON "artisan_store_authorizations" ("artisan_id", "status");

-- ── 6. Store Products Table ──────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "store_products" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "store_id" uuid NOT NULL REFERENCES "stores"("id") ON DELETE RESTRICT,
  "product_id" uuid NOT NULL REFERENCES "products"("id") ON DELETE RESTRICT,
  "authorization_id" uuid,
  "listing_status" text DEFAULT 'draft' NOT NULL,
  "store_price_in_paise" integer NOT NULL,
  "stock_count" integer DEFAULT 0 NOT NULL,
  "sku" text,
  "is_featured" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "store_products_listing_status_check"
    CHECK ("listing_status" IN ('draft', 'active', 'paused', 'out_of_stock', 'archived')),
  CONSTRAINT "store_products_price_positive_check"
    CHECK ("store_price_in_paise" > 0),
  CONSTRAINT "store_products_stock_non_negative_check"
    CHECK ("stock_count" >= 0),
  CONSTRAINT "store_products_auth_store_fk"
    FOREIGN KEY ("authorization_id", "store_id")
    REFERENCES "artisan_store_authorizations"("id", "store_id")
    ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS "store_products_store_product_uidx"
  ON "store_products" ("store_id", "product_id");
CREATE INDEX IF NOT EXISTS "store_products_store_status_idx"
  ON "store_products" ("store_id", "listing_status");
CREATE INDEX IF NOT EXISTS "store_products_product_status_idx"
  ON "store_products" ("product_id", "listing_status");

-- ── 7. Store Inventory Ledger Table ──────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "store_inventory_ledger" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "store_product_id" uuid NOT NULL REFERENCES "store_products"("id") ON DELETE RESTRICT,
  "store_id" uuid NOT NULL REFERENCES "stores"("id") ON DELETE RESTRICT,
  "actor_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "delta" integer NOT NULL,
  "previous_stock" integer NOT NULL,
  "new_stock" integer NOT NULL,
  "reason" text NOT NULL,
  "reference_order_id" text REFERENCES "orders"("id") ON DELETE RESTRICT,
  "idempotency_key" text UNIQUE,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "store_inventory_ledger_delta_nonzero_check" CHECK ("delta" <> 0),
  CONSTRAINT "store_inventory_ledger_prev_non_negative_check" CHECK ("previous_stock" >= 0),
  CONSTRAINT "store_inventory_ledger_new_non_negative_check" CHECK ("new_stock" >= 0),
  CONSTRAINT "store_inventory_ledger_reason_check"
    CHECK ("reason" IN ('manual_adjustment', 'restock', 'order_reserved', 'order_cancelled_restore', 'initial_stock'))
);

CREATE INDEX IF NOT EXISTS "store_inventory_ledger_listing_created_idx"
  ON "store_inventory_ledger" ("store_product_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "store_inventory_ledger_store_created_idx"
  ON "store_inventory_ledger" ("store_id", "created_at" DESC);

-- ── 8. Additive Product Ownership Columns & Backfill ─────────────────────────

ALTER TABLE "products"
  ADD COLUMN IF NOT EXISTS "owner_type" text DEFAULT 'legacy_unowned' NOT NULL,
  ADD COLUMN IF NOT EXISTS "owner_store_id" uuid REFERENCES "stores"("id") ON DELETE RESTRICT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'products_ownership_integrity_check'
  ) THEN
    ALTER TABLE "products"
      ADD CONSTRAINT "products_ownership_integrity_check"
      CHECK (
        ("owner_type" = 'artisan' AND "artisan_id" IS NOT NULL AND "owner_store_id" IS NULL)
        OR ("owner_type" = 'store' AND "owner_store_id" IS NOT NULL AND "artisan_id" IS NULL)
        OR ("owner_type" = 'legacy_unowned' AND "artisan_id" IS NULL AND "owner_store_id" IS NULL)
      ) NOT VALID;
  END IF;
END $$;

UPDATE "products"
SET "owner_type" = 'artisan'
WHERE "artisan_id" IS NOT NULL AND "owner_type" = 'legacy_unowned';

ALTER TABLE "products" VALIDATE CONSTRAINT "products_ownership_integrity_check";

CREATE INDEX IF NOT EXISTS "products_owner_type_store_idx"
  ON "products" ("owner_type", "owner_store_id");

-- ── 9. Additive Order-Item Attribution & BIGINT Snapshot Columns ─────────────

ALTER TABLE "order_items"
  ADD COLUMN IF NOT EXISTS "store_id" uuid REFERENCES "stores"("id") ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS "store_product_id" uuid REFERENCES "store_products"("id") ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS "snapshot_owner_type" text,
  ADD COLUMN IF NOT EXISTS "snapshot_artisan_id" uuid,
  ADD COLUMN IF NOT EXISTS "snapshot_line_subtotal_in_paise" bigint,
  ADD COLUMN IF NOT EXISTS "fulfillment_status" text DEFAULT 'confirmed' NOT NULL,
  ADD COLUMN IF NOT EXISTS "shipped_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "delivered_at" timestamp with time zone;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'order_items_store_pair_check'
  ) THEN
    ALTER TABLE "order_items"
      ADD CONSTRAINT "order_items_store_pair_check"
      CHECK (
        ("store_id" IS NULL AND "store_product_id" IS NULL)
        OR ("store_id" IS NOT NULL AND "store_product_id" IS NOT NULL)
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'order_items_store_snapshot_check'
  ) THEN
    ALTER TABLE "order_items"
      ADD CONSTRAINT "order_items_store_snapshot_check"
      CHECK (
        "store_id" IS NULL
        OR (
          "snapshot_owner_type" IN ('artisan', 'store')
          AND ("snapshot_owner_type" <> 'artisan' OR "snapshot_artisan_id" IS NOT NULL)
          AND ("snapshot_owner_type" <> 'store' OR "snapshot_artisan_id" IS NULL)
          AND "snapshot_line_subtotal_in_paise" IS NOT NULL
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'order_items_quantity_positive_check'
  ) THEN
    ALTER TABLE "order_items"
      ADD CONSTRAINT "order_items_quantity_positive_check"
      CHECK ("quantity" > 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'order_items_price_non_negative_check'
  ) THEN
    ALTER TABLE "order_items"
      ADD CONSTRAINT "order_items_price_non_negative_check"
      CHECK ("snapshot_price_in_paise" >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'order_items_subtotal_math_check'
  ) THEN
    ALTER TABLE "order_items"
      ADD CONSTRAINT "order_items_subtotal_math_check"
      CHECK (
        "snapshot_line_subtotal_in_paise" IS NULL
        OR "snapshot_line_subtotal_in_paise" = ("quantity"::bigint * "snapshot_price_in_paise"::bigint)
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'order_items_fulfillment_status_check'
  ) THEN
    ALTER TABLE "order_items"
      ADD CONSTRAINT "order_items_fulfillment_status_check"
      CHECK ("fulfillment_status" IN ('pending', 'confirmed', 'shipped', 'delivered', 'cancelled', 'refunded'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "order_items_store_fulfillment_idx"
  ON "order_items" ("store_id", "fulfillment_status");
CREATE INDEX IF NOT EXISTS "order_items_order_store_idx"
  ON "order_items" ("order_id", "store_id");

-- ── 10. Additive Store Scope on Admin Audit Logs ─────────────────────────────

ALTER TABLE "admin_audit_logs"
  ADD COLUMN IF NOT EXISTS "store_id" uuid REFERENCES "stores"("id") ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS "admin_audit_store_idx"
  ON "admin_audit_logs" ("store_id", "created_at" DESC);

-- ── 11. Database Integrity Triggers (Plain SELECT, Zero Inverted Locks) ──────

CREATE OR REPLACE FUNCTION public.check_store_product_authorization()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_owner_type text;
  v_artisan_id uuid;
  v_owner_store_id uuid;
  v_auth record;
BEGIN
  SELECT p.owner_type, p.artisan_id, p.owner_store_id
  INTO v_owner_type, v_artisan_id, v_owner_store_id
  FROM public.products p
  WHERE p.id = NEW.product_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced product "%" does not exist.', NEW.product_id;
  END IF;

  IF v_owner_type = 'legacy_unowned' THEN
    RAISE EXCEPTION 'Legacy unowned products cannot be listed in store_products.';
  END IF;

  IF v_owner_type = 'store' THEN
    IF NEW.authorization_id IS NOT NULL THEN
      RAISE EXCEPTION 'Store-owned products must not reference an artisan authorization.';
    END IF;
    IF v_owner_store_id IS DISTINCT FROM NEW.store_id THEN
      RAISE EXCEPTION 'Store-owned product can only be listed by its owning store.';
    END IF;
    RETURN NEW;
  END IF;

  IF v_owner_type = 'artisan' THEN
    IF NEW.authorization_id IS NULL THEN
      RAISE EXCEPTION 'Artisan-owned product listings require an explicit authorization_id.';
    END IF;

    SELECT asa.*
    INTO v_auth
    FROM public.artisan_store_authorizations asa
    WHERE asa.id = NEW.authorization_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Referenced artisan_store_authorizations "%" not found.', NEW.authorization_id;
    END IF;

    IF v_auth.store_id IS DISTINCT FROM NEW.store_id THEN
      RAISE EXCEPTION 'Authorization store_id does not match listing store_id.';
    END IF;

    IF v_auth.artisan_id IS DISTINCT FROM v_artisan_id THEN
      RAISE EXCEPTION 'Authorization artisan_id does not match product artisan_id.';
    END IF;

    IF v_auth.product_id IS NOT NULL AND v_auth.product_id IS DISTINCT FROM NEW.product_id THEN
      RAISE EXCEPTION 'Product-specific authorization does not cover product "%".', NEW.product_id;
    END IF;

    IF NEW.listing_status = 'active' THEN
      IF v_auth.status <> 'active'
         OR v_auth.artisan_consented_at IS NULL
         OR v_auth.artisan_consent_actor_id IS NULL
         OR (v_auth.expires_at IS NOT NULL AND v_auth.expires_at <= now()) THEN
        RAISE EXCEPTION 'Cannot activate store listing without an active, non-expired artisan authorization.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS "trg_check_store_product_authorization" ON "store_products";
CREATE TRIGGER "trg_check_store_product_authorization"
  BEFORE INSERT OR UPDATE ON "store_products"
  FOR EACH ROW
  EXECUTE FUNCTION public.check_store_product_authorization();

CREATE OR REPLACE FUNCTION public.prevent_order_item_snapshot_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.product_id IS DISTINCT FROM OLD.product_id
     OR NEW.quantity IS DISTINCT FROM OLD.quantity
     OR NEW.snapshot_price_in_paise IS DISTINCT FROM OLD.snapshot_price_in_paise
     OR NEW.snapshot_line_subtotal_in_paise IS DISTINCT FROM OLD.snapshot_line_subtotal_in_paise
     OR NEW.snapshot_owner_type IS DISTINCT FROM OLD.snapshot_owner_type
     OR NEW.snapshot_artisan_id IS DISTINCT FROM OLD.snapshot_artisan_id
     OR NEW.store_id IS DISTINCT FROM OLD.store_id
     OR NEW.store_product_id IS DISTINCT FROM OLD.store_product_id THEN
    RAISE EXCEPTION 'Historical order_items purchase snapshots are immutable.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS "trg_prevent_order_item_snapshot_mutation" ON "order_items";
CREATE TRIGGER "trg_prevent_order_item_snapshot_mutation"
  BEFORE UPDATE ON "order_items"
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_order_item_snapshot_mutation();
