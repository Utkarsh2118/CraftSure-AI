-- ── Phase 1: Buyer Phone OTP Foundation ──────────────────────────────────────
-- Safe for existing users: phone remains nullable and phone_verified defaults to false.

ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "phone" text,
  ADD COLUMN IF NOT EXISTS "phone_verified" boolean DEFAULT false NOT NULL,
  ADD COLUMN IF NOT EXISTS "phone_verified_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "email_verified" boolean DEFAULT false NOT NULL,
  ADD COLUMN IF NOT EXISTS "email_verified_at" timestamp with time zone;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'users_phone_e164_check'
  ) THEN
    ALTER TABLE "users"
      ADD CONSTRAINT "users_phone_e164_check"
      CHECK ("phone" IS NULL OR "phone" ~ '^\+91[0-9]{10}$');
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "users_phone_verified_unique"
  ON "users" USING btree ("phone")
  WHERE "phone" IS NOT NULL AND "phone_verified" = true;

-- ── OTP Challenges Table (Backend-Only) ──────────────────────────────────────

CREATE TABLE IF NOT EXISTS "otp_challenges" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "purpose" text NOT NULL,
  "user_id" uuid REFERENCES "users"("id") ON DELETE CASCADE,
  "phone" text,
  "email" text NOT NULL,
  "code_hash" text NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "max_attempts" integer DEFAULT 5 NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "verified_at" timestamp with time zone,
  "verification_token_hash" text,
  "consumed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "otp_challenges_attempts_check" CHECK ("attempts" >= 0),
  CONSTRAINT "otp_challenges_max_attempts_check" CHECK ("max_attempts" > 0),
  CONSTRAINT "otp_challenges_purpose_check" CHECK ("purpose" IN ('buyer_registration', 'checkout_verification')),
  CONSTRAINT "otp_challenges_user_purpose_check" CHECK (("purpose" = 'buyer_registration') OR ("purpose" = 'checkout_verification' AND "user_id" IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS "otp_challenges_email_purpose_created_idx"
  ON "otp_challenges" USING btree ("email", "purpose", "created_at");

CREATE INDEX IF NOT EXISTS "otp_challenges_phone_purpose_created_idx"
  ON "otp_challenges" USING btree ("phone", "purpose", "created_at");

CREATE INDEX IF NOT EXISTS "otp_challenges_user_purpose_created_idx"
  ON "otp_challenges" USING btree ("user_id", "purpose", "created_at");

-- ── Row Level Security & Privilege Hardening ─────────────────────────────────
-- Backend Express API connects as table owner / service_role; PostgREST clients
-- (PUBLIC, anon, authenticated) must have zero direct access to OTP challenges.

ALTER TABLE "otp_challenges" ENABLE ROW LEVEL SECURITY;

REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLE "otp_challenges"
  FROM PUBLIC, anon, authenticated;
