import { readFileSync } from 'fs';
import { resolve } from 'path';
import { getTableColumns } from 'drizzle-orm';
import { describe, it, expect } from 'vitest';
import type {
  User,
  OtpChallengePurpose,
  SendRegistrationOtpRequest,
  SendRegistrationOtpResponse,
  VerifyRegistrationOtpRequest,
  SendPhoneLinkOtpRequest,
  VerifyPhoneLinkOtpRequest,
  SendCheckoutOtpResponse,
  VerifyCheckoutOtpRequest,
  VerifyCheckoutOtpResponse,
} from '@craftsure/shared-types';
import { users, otpChallenges, otpChallengesTable } from '../database';

describe('Migration 0007 Buyer Phone OTP Foundation', () => {
  const sqlPath = resolve(__dirname, './migrations/0007_buyer_phone_otp_foundation.sql');
  const sql = readFileSync(sqlPath, 'utf8').replace(/\r\n/g, '\n');
  const journalPath = resolve(__dirname, './migrations/meta/_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as {
    entries: Array<{ idx: number; tag: string }>;
  };

  it('registers migration 0007 after 0006 in _journal.json without altering prior entries', () => {
    expect(journal.entries.slice(0, 8).map((e) => `${e.idx}:${e.tag}`)).toEqual([
      '0:0000_wise_randall_flagg',
      '1:0001_add_orders',
      '2:0002_add_razorpay_fields',
      '3:0003_nullable_product_artisan',
      '4:0004_phase_d_provenance_and_rls',
      '5:0005_phase_d_function_privileges',
      '6:0006_provisional_active_certificate_unique',
      '7:0007_buyer_phone_otp_foundation',
    ]);
  });

  it('adds email_verified, email_verified_at, and nullable phone fields to users safely for existing rows', () => {
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "email_verified" boolean DEFAULT false NOT NULL');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "email_verified_at" timestamp with time zone');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "phone" text');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "phone_verified" boolean DEFAULT false NOT NULL');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "phone_verified_at" timestamp with time zone');
    expect(sql).toContain('CHECK ("phone" IS NULL OR "phone" ~ \'^\\+91[0-9]{10}$\')');
    expect(sql).not.toMatch(/ALTER TABLE\s+"users"[\s\S]*ADD COLUMN[^;]*\b"phone"\b[^;]*NOT NULL/i);
  });

  it('enforces partial unique index for verified phone numbers', () => {
    expect(sql).toContain('CREATE UNIQUE INDEX IF NOT EXISTS "users_phone_verified_unique"');
    expect(sql).toContain('ON "users" USING btree ("phone")');
    expect(sql).toContain('WHERE "phone" IS NOT NULL AND "phone_verified" = true');
  });

  it('creates otp_challenges with all required columns, indexes, and constraints', () => {
    const requiredColumns = [
      '"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL',
      '"purpose" text NOT NULL',
      '"user_id" uuid REFERENCES "users"("id") ON DELETE CASCADE',
      '"phone" text,',
      '"email" text NOT NULL',
      '"code_hash" text NOT NULL',
      '"attempts" integer DEFAULT 0 NOT NULL',
      '"max_attempts" integer DEFAULT 5 NOT NULL',
      '"expires_at" timestamp with time zone NOT NULL',
      '"verified_at" timestamp with time zone',
      '"verification_token_hash" text',
      '"consumed_at" timestamp with time zone',
      '"created_at" timestamp with time zone DEFAULT now() NOT NULL',
    ];
    for (const col of requiredColumns) {
      expect(sql).toContain(col);
    }

    expect(sql).toContain('CONSTRAINT "otp_challenges_attempts_check" CHECK ("attempts" >= 0)');
    expect(sql).toContain('CONSTRAINT "otp_challenges_max_attempts_check" CHECK ("max_attempts" > 0)');
    expect(sql).toContain(
      'CONSTRAINT "otp_challenges_purpose_check" CHECK ("purpose" IN (\'buyer_registration\', \'checkout_verification\'))',
    );
    expect(sql).toContain(
      'CONSTRAINT "otp_challenges_user_purpose_check" CHECK (("purpose" = \'buyer_registration\') OR ("purpose" = \'checkout_verification\' AND "user_id" IS NOT NULL))',
    );
    expect(sql).toContain(
      'CREATE INDEX IF NOT EXISTS "otp_challenges_email_purpose_created_idx"\n  ON "otp_challenges" USING btree ("email", "purpose", "created_at");',
    );
    expect(sql).toContain(
      'CREATE INDEX IF NOT EXISTS "otp_challenges_phone_purpose_created_idx"',
    );
    expect(sql).toContain(
      'CREATE INDEX IF NOT EXISTS "otp_challenges_user_purpose_created_idx"\n  ON "otp_challenges" USING btree ("user_id", "purpose", "created_at");',
    );
  });

  it('enables RLS on otp_challenges, revokes client privileges, and defines zero permissive policies', () => {
    expect(sql).toContain('ALTER TABLE "otp_challenges" ENABLE ROW LEVEL SECURITY;');
    expect(sql).toContain('REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLE "otp_challenges"');
    expect(sql).toContain('FROM PUBLIC, anon, authenticated;');
    expect(sql).not.toMatch(/CREATE POLICY/i);
  });

  it('exposes matching Drizzle schema columns and shared TypeScript types without internal hashes', () => {
    const userCols = getTableColumns(users);
    expect(userCols.phone.notNull).toBe(false);
    expect(userCols.phoneVerified.notNull).toBe(true);
    expect(userCols.phoneVerifiedAt.notNull).toBe(false);

    const otpCols = getTableColumns(otpChallenges);
    expect(otpChallengesTable).toBe(otpChallenges);
    expect(otpCols.userId.notNull).toBe(false);
    expect(otpCols.phone.notNull).toBe(false);
    expect(otpCols.email.notNull).toBe(true);
    expect(otpCols.codeHash.notNull).toBe(true);
    expect(otpCols.attempts.notNull).toBe(true);
    expect(otpCols.maxAttempts.notNull).toBe(true);
    expect(otpCols.expiresAt.notNull).toBe(true);

    // Compile-time checks for shared-types User & OTP contracts
    const legacyUser: User = {
      id: 'u-legacy',
      email: 'legacy@craftsure.ai',
      role: 'buyer',
      displayName: 'Legacy Buyer',
      avatarUrl: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const verifiedUser: User = {
      ...legacyUser,
      phone: '+919876543210',
      phoneVerified: true,
      phoneVerifiedAt: '2026-12-10T09:00:00.000Z',
    };
    const purpose: OtpChallengePurpose = 'checkout_verification';
    const regReq: SendRegistrationOtpRequest = { email: 'a@b.com', phone: '+919876543210' };
    const regRes: SendRegistrationOtpResponse = {
      challengeId: 'c1',
      email: 'a@b.com',
      maskedEmail: 'a***@b.com',
      phone: '+919876543210',
      expiresAt: '2026-12-10T09:05:00.000Z',
    };
    const regVerify: VerifyRegistrationOtpRequest = {
      challengeId: 'c1',
      phone: '+919876543210',
      otp: '123456',
      email: 'a@b.com',
      password: 'Password123!',
      displayName: 'Buyer',
    };
    const linkReq: SendPhoneLinkOtpRequest = { phone: '+919876543210' };
    const linkVerify: VerifyPhoneLinkOtpRequest = {
      challengeId: 'c2',
      phone: '+919876543210',
      otp: '123456',
    };
    const checkoutSendRes: SendCheckoutOtpResponse = {
      challengeId: 'c3',
      maskedEmail: 'a***@b.com',
      expiresAt: '2026-12-10T09:05:00.000Z',
    };
    const checkoutVerifyReq: VerifyCheckoutOtpRequest = { challengeId: 'c3', otp: '654321' };
    const checkoutVerifyRes: VerifyCheckoutOtpResponse = {
      verified: true,
      checkoutOtpToken: 'tok-123',
      expiresAt: '2026-12-10T09:10:00.000Z',
    };

    expect(legacyUser.phone).toBeUndefined();
    expect(verifiedUser.phoneVerified).toBe(true);
    expect(purpose).toBe('checkout_verification');
    expect(regReq.phone).toBe('+919876543210');
    expect(regRes.challengeId).toBe('c1');
    expect(regVerify.otp).toBe('123456');
    expect(linkReq.phone).toBe('+919876543210');
    expect(linkVerify.otp).toBe('123456');
    expect(checkoutSendRes.maskedEmail).toBe('a***@b.com');
    expect(checkoutVerifyReq.otp).toBe('654321');
    expect(checkoutVerifyRes.verified).toBe(true);
    expect('codeHash' in regRes).toBe(false);
    expect('verificationTokenHash' in checkoutVerifyRes).toBe(false);
  });
});
