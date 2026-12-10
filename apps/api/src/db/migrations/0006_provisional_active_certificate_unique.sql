-- Provisional forward-only migration (idx 6; reconcile numbering/timestamp with OTP branch before integration).
-- Enforces at most one active provenance certificate per product at the database level.
CREATE UNIQUE INDEX IF NOT EXISTS "provenance_certificates_active_product_uidx"
  ON "public"."provenance_certificates" ("product_id")
  WHERE "status" = 'active';
