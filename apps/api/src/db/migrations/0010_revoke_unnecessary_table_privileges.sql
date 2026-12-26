-- 0010_revoke_unnecessary_table_privileges.sql
-- Defense-in-depth: revoke TRUNCATE, REFERENCES, and TRIGGER from PUBLIC, anon,
-- and authenticated on all 19 public application tables and future tables
-- created by the application migration role (postgres) in schema public.

REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE
  "public"."admin_audit_logs",
  "public"."ai_inference_logs",
  "public"."artisan_profiles",
  "public"."artisan_store_authorizations",
  "public"."craft_definitions",
  "public"."craft_districts",
  "public"."districts",
  "public"."order_items",
  "public"."orders",
  "public"."otp_challenges",
  "public"."product_images",
  "public"."products",
  "public"."provenance_certificates",
  "public"."store_applications",
  "public"."store_inventory_ledger",
  "public"."store_members",
  "public"."store_products",
  "public"."stores",
  "public"."users"
FROM PUBLIC, anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLES
  FROM PUBLIC, anon, authenticated;
