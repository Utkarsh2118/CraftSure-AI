-- Phase D: Provenance Certificates table + Non-Recursive Row Level Security (RLS) & PostgREST Hardening

CREATE TABLE IF NOT EXISTS "provenance_certificates" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "certificate_code" text NOT NULL UNIQUE,
  "product_id" uuid NOT NULL REFERENCES "products"("id") ON DELETE CASCADE,
  "artisan_id" uuid NOT NULL REFERENCES "artisan_profiles"("id") ON DELETE RESTRICT,
  "craft_definition_id" uuid REFERENCES "craft_definitions"("id") ON DELETE SET NULL,
  "district_id" uuid REFERENCES "districts"("id") ON DELETE SET NULL,
  "issued_by_admin_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "verification_tier" "verification_tier" NOT NULL,
  "gi_authorization_status" "gi_authorization_status" NOT NULL,
  "gi_authorized_user_number" text,
  "craft_origin_summary" text NOT NULL,
  "provenance_hash" text NOT NULL,
  "status" text DEFAULT 'active' NOT NULL,
  "revocation_reason" text,
  "issued_at" timestamp with time zone DEFAULT now() NOT NULL,
  "revoked_at" timestamp with time zone
);

CREATE UNIQUE INDEX IF NOT EXISTS "provenance_certificates_code_idx" ON "provenance_certificates" ("certificate_code");
CREATE INDEX IF NOT EXISTS "provenance_certificates_product_idx" ON "provenance_certificates" ("product_id");
CREATE INDEX IF NOT EXISTS "provenance_certificates_artisan_idx" ON "provenance_certificates" ("artisan_id");

-- ── Non-Recursive SECURITY DEFINER Admin Helper Functions ─────────────────────
-- Owned by migration role (postgres, rolbypassrls = true) so querying public.users
-- inside these helpers never triggers users RLS policies.

CREATE OR REPLACE FUNCTION public.is_store_or_platform_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.id = auth.uid()
      AND u.role IN ('store_admin', 'platform_admin')
  );
$$;

REVOKE ALL ON FUNCTION public.is_store_or_platform_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_store_or_platform_admin() TO authenticated;

CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.id = auth.uid()
      AND u.role = 'platform_admin'
  );
$$;

REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated;

-- ── Enable Row Level Security on all 12 public tables ──────────────────────────

ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "districts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "craft_definitions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "craft_districts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "artisan_profiles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "products" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "product_images" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "admin_audit_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ai_inference_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "order_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "provenance_certificates" ENABLE ROW LEVEL SECURITY;

-- ── Revoke Direct PostgREST Write Privileges (All mutations go via Express API) ─

REVOKE INSERT, UPDATE, DELETE ON TABLE
  "users",
  "districts",
  "craft_definitions",
  "craft_districts",
  "artisan_profiles",
  "products",
  "product_images",
  "admin_audit_logs",
  "ai_inference_logs",
  "orders",
  "order_items",
  "provenance_certificates"
FROM PUBLIC, anon, authenticated;

-- ── Public Reference Catalogue Policies ──────────────────────────────────────

CREATE POLICY "districts_public_read" ON "districts"
  FOR SELECT USING ("is_active" = true);

CREATE POLICY "craft_definitions_public_read" ON "craft_definitions"
  FOR SELECT USING ("is_active" = true);

CREATE POLICY "craft_districts_public_read" ON "craft_districts"
  FOR SELECT USING (true);

-- ── Users Policies (No self-referential recursion) ─────────────────────────────

CREATE POLICY "users_self_or_admin_select" ON "users"
  FOR SELECT USING (
    "id" = auth.uid()
    OR public.is_store_or_platform_admin()
  );

-- ── Artisan Profiles Policies ────────────────────────────────────────────────

CREATE POLICY "artisan_profiles_public_or_owner_or_admin_select" ON "artisan_profiles"
  FOR SELECT USING (
    "approval_status" = 'approved'
    OR "user_id" = auth.uid()
    OR public.is_store_or_platform_admin()
  );

-- ── Products & Product Images Policies ───────────────────────────────────────

CREATE POLICY "products_public_or_owner_or_admin_select" ON "products"
  FOR SELECT USING (
    (
      "status" = 'active'
      AND (
        "artisan_id" IS NULL
        OR EXISTS (
          SELECT 1 FROM public.artisan_profiles ap
          WHERE ap.id = "products"."artisan_id" AND ap.approval_status = 'approved'
        )
      )
    )
    OR EXISTS (
      SELECT 1 FROM public.artisan_profiles ap
      WHERE ap.id = "products"."artisan_id" AND ap.user_id = auth.uid()
    )
    OR public.is_store_or_platform_admin()
  );

CREATE POLICY "product_images_public_or_owner_select" ON "product_images"
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = "product_images"."product_id"
        AND (
          (
            p.status = 'active'
            AND (
              p.artisan_id IS NULL
              OR EXISTS (
                SELECT 1 FROM public.artisan_profiles ap
                WHERE ap.id = p.artisan_id AND ap.approval_status = 'approved'
              )
            )
          )
          OR EXISTS (
            SELECT 1 FROM public.artisan_profiles ap
            WHERE ap.id = p.artisan_id AND ap.user_id = auth.uid()
          )
          OR public.is_store_or_platform_admin()
        )
    )
  );

-- ── Orders & Order Items Policies ────────────────────────────────────────────

CREATE POLICY "orders_buyer_or_admin_select" ON "orders"
  FOR SELECT USING (
    "buyer_id" = auth.uid()
    OR public.is_store_or_platform_admin()
  );

CREATE POLICY "order_items_buyer_or_admin_select" ON "order_items"
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = "order_items"."order_id"
        AND (
          o.buyer_id = auth.uid()
          OR public.is_store_or_platform_admin()
        )
    )
  );

-- ── Provenance Certificates, Audit Logs & AI Logs Policies ───────────────────

CREATE POLICY "provenance_certificates_public_read" ON "provenance_certificates"
  FOR SELECT USING (true);

CREATE POLICY "admin_audit_logs_platform_admin_select" ON "admin_audit_logs"
  FOR SELECT USING (public.is_platform_admin());

CREATE POLICY "ai_inference_logs_admin_select" ON "ai_inference_logs"
  FOR SELECT USING (public.is_store_or_platform_admin());
