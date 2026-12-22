-- Phase 1.3.3 Migration 0009: Store RLS Hardening & Least-Privilege Isolation
-- Eliminates recursive RLS evaluation via SECURITY DEFINER helpers and retires
-- the overly broad is_store_or_platform_admin() function.

-- ── 1. Non-Recursive SECURITY DEFINER Store & Visibility Helpers ─────────────

CREATE OR REPLACE FUNCTION public.is_active_store_member(p_store_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.store_members sm
    JOIN public.stores s ON s.id = sm.store_id
    WHERE sm.store_id = p_store_id
      AND sm.user_id = auth.uid()
      AND sm.status = 'active'
      AND s.status = 'approved'
  );
$$;

REVOKE ALL ON FUNCTION public.is_active_store_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_store_member(uuid)
  TO authenticated, postgres, service_role;

CREATE OR REPLACE FUNCTION public.is_store_owner_or_manager(p_store_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.store_members sm
    JOIN public.stores s ON s.id = sm.store_id
    WHERE sm.store_id = p_store_id
      AND sm.user_id = auth.uid()
      AND sm.status = 'active'
      AND sm.member_role IN ('owner', 'manager')
      AND s.status = 'approved'
  );
$$;

REVOKE ALL ON FUNCTION public.is_store_owner_or_manager(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_store_owner_or_manager(uuid)
  TO authenticated, postgres, service_role;

CREATE OR REPLACE FUNCTION public.is_store_product_publicly_visible(
  p_store_id uuid,
  p_product_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.store_products sp
    JOIN public.stores s ON s.id = sp.store_id
    JOIN public.products p ON p.id = sp.product_id
    WHERE sp.store_id = p_store_id
      AND sp.product_id = p_product_id
      AND sp.listing_status = 'active'
      AND s.status = 'approved'
      AND p.status = 'active'
      AND (
        (
          p.owner_type = 'store'
          AND p.owner_store_id = p_store_id
          AND p.artisan_id IS NULL
          AND sp.authorization_id IS NULL
        )
        OR (
          p.owner_type = 'artisan'
          AND p.artisan_id IS NOT NULL
          AND p.owner_store_id IS NULL
          AND sp.authorization_id IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM public.artisan_profiles ap
            JOIN public.artisan_store_authorizations asa
              ON asa.id = sp.authorization_id
            WHERE ap.id = p.artisan_id
              AND ap.approval_status = 'approved'
              AND asa.store_id = p_store_id
              AND asa.artisan_id = p.artisan_id
              AND (asa.product_id IS NULL OR asa.product_id = p.id)
              AND asa.status = 'active'
              AND asa.artisan_consented_at IS NOT NULL
              AND asa.artisan_consent_actor_id IS NOT NULL
              AND (asa.expires_at IS NULL OR asa.expires_at > now())
          )
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.is_store_product_publicly_visible(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_store_product_publicly_visible(uuid, uuid)
  TO anon, authenticated, postgres, service_role;

CREATE OR REPLACE FUNCTION public.is_product_publicly_visible(p_product_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.products p
    WHERE p.id = p_product_id
      AND p.status = 'active'
      AND (
        (
          p.owner_type = 'legacy_unowned'
          AND p.artisan_id IS NULL
          AND p.owner_store_id IS NULL
        )
        OR (
          p.owner_type = 'artisan'
          AND p.artisan_id IS NOT NULL
          AND p.owner_store_id IS NULL
          AND EXISTS (
            SELECT 1
            FROM public.artisan_profiles ap
            WHERE ap.id = p.artisan_id
              AND ap.approval_status = 'approved'
          )
        )
        OR (
          p.owner_type = 'store'
          AND p.owner_store_id IS NOT NULL
          AND p.artisan_id IS NULL
          AND public.is_store_product_publicly_visible(p.owner_store_id, p.id)
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.is_product_publicly_visible(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_product_publicly_visible(uuid)
  TO anon, authenticated, postgres, service_role;

CREATE OR REPLACE FUNCTION public.is_product_owned_by_current_artisan(p_product_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.products p
    JOIN public.artisan_profiles ap ON ap.id = p.artisan_id
    WHERE p.id = p_product_id
      AND p.artisan_id IS NOT NULL
      AND ap.user_id = auth.uid()
  );
$$;

REVOKE ALL ON FUNCTION public.is_product_owned_by_current_artisan(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_product_owned_by_current_artisan(uuid)
  TO authenticated, postgres, service_role;

CREATE OR REPLACE FUNCTION public.is_store_product_owned_by_store(p_product_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.products p
    WHERE p.id = p_product_id
      AND p.owner_type = 'store'
      AND p.owner_store_id IS NOT NULL
      AND public.is_active_store_member(p.owner_store_id)
  );
$$;

REVOKE ALL ON FUNCTION public.is_store_product_owned_by_store(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_store_product_owned_by_store(uuid)
  TO authenticated, postgres, service_role;

-- ── 2. Enable RLS & Revoke Direct PostgREST Writes on All 6 New Store Tables ─

ALTER TABLE "stores" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "store_applications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "store_members" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "artisan_store_authorizations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "store_products" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "store_inventory_ledger" ENABLE ROW LEVEL SECURITY;

REVOKE INSERT, UPDATE, DELETE ON TABLE
  "stores",
  "store_applications",
  "store_members",
  "artisan_store_authorizations",
  "store_products",
  "store_inventory_ledger"
FROM PUBLIC, anon, authenticated;

-- ── 3. Replace Overly Broad Policies on Existing Tables ──────────────────────

DROP POLICY IF EXISTS "users_self_or_admin_select" ON "users";
CREATE POLICY "users_self_or_admin_select" ON "users"
  FOR SELECT TO authenticated
  USING (
    "id" = auth.uid()
    OR public.is_platform_admin()
  );

DROP POLICY IF EXISTS "artisan_profiles_owner_or_admin_select" ON "artisan_profiles";
CREATE POLICY "artisan_profiles_owner_or_admin_select" ON "artisan_profiles"
  FOR SELECT TO authenticated
  USING (
    public.is_artisan_owner("id")
    OR public.is_platform_admin()
  );

DROP POLICY IF EXISTS "products_public_read" ON "products";
CREATE POLICY "products_public_read" ON "products"
  FOR SELECT TO anon, authenticated
  USING (public.is_product_publicly_visible("id"));

DROP POLICY IF EXISTS "products_owner_or_admin_select" ON "products";
CREATE POLICY "products_owner_or_admin_select" ON "products"
  FOR SELECT TO authenticated
  USING (
    ("artisan_id" IS NOT NULL AND public.is_artisan_owner("artisan_id"))
    OR (
      "owner_type" = 'store'
      AND "owner_store_id" IS NOT NULL
      AND public.is_active_store_member("owner_store_id")
    )
    OR public.is_platform_admin()
  );

DROP POLICY IF EXISTS "product_images_public_read" ON "product_images";
CREATE POLICY "product_images_public_read" ON "product_images"
  FOR SELECT TO anon, authenticated
  USING (public.is_product_publicly_visible("product_id"));

DROP POLICY IF EXISTS "product_images_owner_or_admin_select" ON "product_images";
CREATE POLICY "product_images_owner_or_admin_select" ON "product_images"
  FOR SELECT TO authenticated
  USING (
    public.is_product_owned_by_current_artisan("product_id")
    OR public.is_store_product_owned_by_store("product_id")
    OR public.is_platform_admin()
  );

DROP POLICY IF EXISTS "orders_buyer_or_admin_select" ON "orders";
CREATE POLICY "orders_buyer_or_admin_select" ON "orders"
  FOR SELECT TO authenticated
  USING (
    "buyer_id" = auth.uid()
    OR public.is_platform_admin()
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
          OR public.is_platform_admin()
        )
    )
    OR (
      "store_id" IS NOT NULL
      AND public.is_active_store_member("store_id")
    )
  );

DROP POLICY IF EXISTS "provenance_certificates_admin_select" ON "provenance_certificates";
CREATE POLICY "provenance_certificates_admin_select" ON "provenance_certificates"
  FOR SELECT TO authenticated
  USING (public.is_platform_admin());

DROP POLICY IF EXISTS "ai_inference_logs_admin_select" ON "ai_inference_logs";
CREATE POLICY "ai_inference_logs_admin_select" ON "ai_inference_logs"
  FOR SELECT TO authenticated
  USING (public.is_platform_admin());

DROP POLICY IF EXISTS "admin_audit_logs_store_member_select" ON "admin_audit_logs";
CREATE POLICY "admin_audit_logs_store_member_select" ON "admin_audit_logs"
  FOR SELECT TO authenticated
  USING (
    "store_id" IS NOT NULL
    AND public.is_active_store_member("store_id")
  );

-- ── 4. Least-Privilege Policies for the 6 New Store Tables ───────────────────

CREATE POLICY "stores_public_approved_read" ON "stores"
  FOR SELECT TO anon, authenticated
  USING ("status" = 'approved');

CREATE POLICY "stores_member_or_platform_admin_select" ON "stores"
  FOR SELECT TO authenticated
  USING (
    public.is_active_store_member("id")
    OR public.is_platform_admin()
  );

CREATE POLICY "store_applications_applicant_or_platform_admin_select" ON "store_applications"
  FOR SELECT TO authenticated
  USING (
    "applicant_user_id" = auth.uid()
    OR public.is_platform_admin()
  );

CREATE POLICY "store_members_self_or_manager_or_platform_admin_select" ON "store_members"
  FOR SELECT TO authenticated
  USING (
    "user_id" = auth.uid()
    OR public.is_store_owner_or_manager("store_id")
    OR public.is_platform_admin()
  );

CREATE POLICY "artisan_store_auth_artisan_or_manager_or_admin_select" ON "artisan_store_authorizations"
  FOR SELECT TO authenticated
  USING (
    public.is_artisan_owner("artisan_id")
    OR public.is_store_owner_or_manager("store_id")
    OR public.is_platform_admin()
  );

CREATE POLICY "store_products_public_active_read" ON "store_products"
  FOR SELECT TO anon, authenticated
  USING (public.is_store_product_publicly_visible("store_id", "product_id"));

CREATE POLICY "store_products_owner_or_store_or_admin_select" ON "store_products"
  FOR SELECT TO authenticated
  USING (
    public.is_active_store_member("store_id")
    OR public.is_product_owned_by_current_artisan("product_id")
    OR public.is_platform_admin()
  );

CREATE POLICY "store_inventory_ledger_store_or_platform_admin_select" ON "store_inventory_ledger"
  FOR SELECT TO authenticated
  USING (
    public.is_active_store_member("store_id")
    OR public.is_platform_admin()
  );

-- ── 5. Retire Overly Broad Global Helper ─────────────────────────────────────

DROP FUNCTION IF EXISTS public.is_store_or_platform_admin();
