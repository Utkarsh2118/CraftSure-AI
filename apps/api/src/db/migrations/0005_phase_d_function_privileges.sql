-- Phase D Migration 0005: Scope RLS policies by role, harden provenance & artisan privacy,
-- and restrict helper function EXECUTE privileges.
--
-- Why this migration is required:
-- 1. Supabase's default privileges on schema `public` (pg_default_acl) automatically
--    grant EXECUTE on newly created functions to `anon`, `authenticated`, `service_role`,
--    and `postgres`. Revoking from `PUBLIC` alone in 0004 left explicit `anon` grants.
--    Scoping owner/admin policies `TO authenticated` prevents `anon` SELECTs from
--    needing EXECUTE on admin/ownership helpers.
-- 2. `provenance_certificates` had a public `USING (true)` policy and table-level SELECT,
--    allowing PostgREST enumeration of certificate codes and `issued_by_admin_id`.
--    Public verification is served exclusively by Express `GET /api/provenance/verify/:code`.
-- 3. `artisan_profiles` had table-level SELECT for `anon`/`authenticated`, exposing
--    sensitive columns (`artisan_pehchan_card_number`, `approval_note`, `user_id`, etc.).
--    Column-level SELECT + `public.is_artisan_owner(uuid)` protects those columns while
--    keeping public catalogue policies and owner checks functional.

-- ── 1. Narrowly Scoped Artisan Ownership Helper (SECURITY DEFINER) ───────────
-- Owned by migration role (`postgres`, rolbypassrls = true) so ownership checks
-- succeed even after `user_id` column SELECT is revoked from `authenticated`.

CREATE OR REPLACE FUNCTION public.is_artisan_owner(p_artisan_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.artisan_profiles ap
    WHERE ap.id = p_artisan_id
      AND ap.user_id = auth.uid()
  );
$$;

REVOKE EXECUTE ON FUNCTION public.is_artisan_owner(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_artisan_owner(uuid) TO authenticated, postgres, service_role;

-- ── 2. Artisan Profiles: Separate public read from owner/admin read ───────────

DROP POLICY IF EXISTS "artisan_profiles_public_or_owner_or_admin_select" ON "artisan_profiles";

CREATE POLICY "artisan_profiles_public_read" ON "artisan_profiles"
  FOR SELECT TO anon, authenticated
  USING ("approval_status" = 'approved');

CREATE POLICY "artisan_profiles_owner_or_admin_select" ON "artisan_profiles"
  FOR SELECT TO authenticated
  USING (
    public.is_artisan_owner("id")
    OR public.is_store_or_platform_admin()
  );

-- ── 3. Products: Separate public catalogue read from owner/admin read ─────────

DROP POLICY IF EXISTS "products_public_or_owner_or_admin_select" ON "products";

CREATE POLICY "products_public_read" ON "products"
  FOR SELECT TO anon, authenticated
  USING (
    "status" = 'active'
    AND (
      "artisan_id" IS NULL
      OR EXISTS (
        SELECT 1 FROM public.artisan_profiles ap
        WHERE ap.id = "products"."artisan_id" AND ap.approval_status = 'approved'
      )
    )
  );

CREATE POLICY "products_owner_or_admin_select" ON "products"
  FOR SELECT TO authenticated
  USING (
    (
      "artisan_id" IS NOT NULL
      AND public.is_artisan_owner("artisan_id")
    )
    OR public.is_store_or_platform_admin()
  );

-- ── 4. Product Images: Separate public image read from owner/admin read ───────

DROP POLICY IF EXISTS "product_images_public_or_owner_select" ON "product_images";

CREATE POLICY "product_images_public_read" ON "product_images"
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = "product_images"."product_id"
        AND p.status = 'active'
        AND (
          p.artisan_id IS NULL
          OR EXISTS (
            SELECT 1 FROM public.artisan_profiles ap
            WHERE ap.id = p.artisan_id AND ap.approval_status = 'approved'
          )
        )
    )
  );

CREATE POLICY "product_images_owner_or_admin_select" ON "product_images"
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = "product_images"."product_id"
        AND (
          (
            p.artisan_id IS NOT NULL
            AND public.is_artisan_owner(p.artisan_id)
          )
          OR public.is_store_or_platform_admin()
        )
    )
  );

-- ── 5. Sensitive Tables: Scope SELECT policies strictly TO authenticated ──────

DROP POLICY IF EXISTS "users_self_or_admin_select" ON "users";

CREATE POLICY "users_self_or_admin_select" ON "users"
  FOR SELECT TO authenticated
  USING (
    "id" = auth.uid()
    OR public.is_store_or_platform_admin()
  );

DROP POLICY IF EXISTS "orders_buyer_or_admin_select" ON "orders";

CREATE POLICY "orders_buyer_or_admin_select" ON "orders"
  FOR SELECT TO authenticated
  USING (
    "buyer_id" = auth.uid()
    OR public.is_store_or_platform_admin()
  );

DROP POLICY IF EXISTS "order_items_buyer_or_admin_select" ON "order_items";

CREATE POLICY "order_items_buyer_or_admin_select" ON "order_items"
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = "order_items"."order_id"
        AND (
          o.buyer_id = auth.uid()
          OR public.is_store_or_platform_admin()
        )
    )
  );

DROP POLICY IF EXISTS "admin_audit_logs_platform_admin_select" ON "admin_audit_logs";

CREATE POLICY "admin_audit_logs_platform_admin_select" ON "admin_audit_logs"
  FOR SELECT TO authenticated
  USING (public.is_platform_admin());

DROP POLICY IF EXISTS "ai_inference_logs_admin_select" ON "ai_inference_logs";

CREATE POLICY "ai_inference_logs_admin_select" ON "ai_inference_logs"
  FOR SELECT TO authenticated
  USING (public.is_store_or_platform_admin());

-- ── 6. Provenance Certificates Privacy (Express API Only for Public Verify) ──

DROP POLICY IF EXISTS "provenance_certificates_public_read" ON "provenance_certificates";

CREATE POLICY "provenance_certificates_admin_select" ON "provenance_certificates"
  FOR SELECT TO authenticated
  USING (public.is_store_or_platform_admin());

REVOKE SELECT ON TABLE "provenance_certificates" FROM PUBLIC, anon, authenticated;

-- ── 7. Artisan Profiles Column-Level SELECT Hardening ─────────────────────────
-- Revoke full-table SELECT and grant only public catalogue/display columns.
-- `id` and `approval_status` are required by `products_public_read` and
-- `product_images_public_read`. Sensitive columns (`user_id`,
-- `artisan_pehchan_card_number`, `approval_note`, `pincode`, `tehsil`,
-- `gi_certificate_document_url`, `gi_certificate_url`, `gi_authorized_user_number`)
-- are excluded from PostgREST access.

REVOKE SELECT ON TABLE "artisan_profiles" FROM PUBLIC, anon, authenticated;

GRANT SELECT (
  "id",
  "shop_name",
  "bio",
  "district_id",
  "cluster_or_village",
  "location_city",
  "location_state",
  "craft_specializations",
  "approval_status",
  "verification_tier",
  "gi_authorization_status",
  "verified_at",
  "created_at",
  "updated_at"
) ON TABLE "artisan_profiles" TO anon, authenticated;

-- ── 8. Admin Helper Function Privileges: Revoke PUBLIC & anon EXECUTE ─────────

REVOKE EXECUTE ON FUNCTION public.is_platform_admin() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_store_or_platform_admin() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated, postgres, service_role;
GRANT EXECUTE ON FUNCTION public.is_store_or_platform_admin() TO authenticated, postgres, service_role;
