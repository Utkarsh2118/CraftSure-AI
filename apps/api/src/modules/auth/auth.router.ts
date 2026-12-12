import { Router } from 'express';
import type { Request, Response } from 'express';
import { and, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import type {
  ApiResponse,
  SendRegistrationOtpResponse,
  UserRole,
  VerifyRegistrationOtpResponse,
} from '@craftsure/shared-types';
import { db, usersTable } from '../../database';
import { createSupabaseBuyerUser, deleteSupabaseAuthUser } from '../../lib/supabase';
import { requireAuth } from '../../middleware/authenticate';
import { requireExactRole } from '../../middleware/requireRole';
import { normalizeEmail, normalizeIndianPhone, OtpError, otpService } from '../otp';

export const authRouter: Router = Router();

const sendRegisterOtpSchema = z.object({
  email: z.string().trim().email(),
  phone: z.string().trim().optional(),
});

const verifyOtpSchema = z.object({
  challengeId: z.string().uuid(),
  otp: z.string().trim().regex(/^\d{6}$/, 'Verification code must be 6 digits.'),
});

const completeRegistrationSchema = z.object({
  challengeId: z.string().uuid(),
  registrationToken: z.string().min(1),
  email: z.string().trim().email(),
  password: z.string().min(8, 'Password must be at least 8 characters.'),
  displayName: z.string().trim().min(2, 'Display name must be at least 2 characters.'),
});

const sendPhoneLinkOtpSchema = z.object({
  phone: z.string().trim().min(1),
});

function handleAuthOtpError(res: Response, err: unknown): void {
  if (err instanceof OtpError) {
    res.status(err.status).json({
      ok: false,
      error: { code: err.code, message: err.message },
    } satisfies ApiResponse<never>);
    return;
  }

  const message = err instanceof Error ? err.message : 'Authentication operation failed.';
  if (message.startsWith('AUTH_CONFIG_ERROR:')) {
    res.status(503).json({
      ok: false,
      error: {
        code: 'AUTH_CONFIG_ERROR',
        message: 'Registration service is temporarily unavailable.',
      },
    } satisfies ApiResponse<never>);
    return;
  }

  res.status(500).json({
    ok: false,
    error: { code: 'AUTH_ERROR', message: 'Unable to complete authentication request.' },
  } satisfies ApiResponse<never>);
}

const loginSchema = z.object({
  role: z.enum(['buyer', 'artisan', 'store_admin', 'platform_admin']).default('buyer'),
  email: z.string().email().optional(),
});

/**
 * GET /api/auth/me
 * Retrieves current user profile and role from authenticated session.
 */
authRouter.get('/me', requireAuth, (req: Request, res: Response) => {
  const user = req.user!;
  const responseBody: ApiResponse<typeof user> = {
    ok: true,
    data: user,
  };
  res.json(responseBody);
});

/**
 * POST /api/auth/register/send-otp
 * Normalizes buyer email, checks email uniqueness, and sends a registration OTP via email.
 */
authRouter.post('/register/send-otp', async (req: Request, res: Response) => {
  const parseResult = sendRegisterOtpSchema.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid registration OTP request.',
        details: parseResult.error.flatten().fieldErrors,
      },
    } satisfies ApiResponse<never>);
    return;
  }

  try {
    const normalizedEmail = normalizeEmail(parseResult.data.email);
    const normalizedPhone = parseResult.data.phone
      ? normalizeIndianPhone(parseResult.data.phone)
      : undefined;

    const [existingEmail] = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(eq(usersTable.email, normalizedEmail))
      .limit(1);

    if (existingEmail) {
      res.status(409).json({
        ok: false,
        error: {
          code: 'EMAIL_ALREADY_IN_USE',
          message: 'An account with this email address already exists.',
        },
      } satisfies ApiResponse<never>);
      return;
    }

    const result = await otpService.sendOtp({
      purpose: 'buyer_registration',
      email: normalizedEmail,
      ...(normalizedPhone ? { phone: normalizedPhone } : {}),
    });

    res.json({
      ok: true,
      data: {
        challengeId: result.challengeId,
        email: result.email,
        maskedEmail: result.maskedEmail,
        ...(result.phone ? { phone: result.phone } : {}),
        expiresAt: result.expiresAt,
      },
    } satisfies ApiResponse<SendRegistrationOtpResponse>);
  } catch (err) {
    handleAuthOtpError(res, err);
  }
});

/**
 * POST /api/auth/register/verify-otp
 * Verifies registration OTP and issues a short-lived single-use registration token.
 * Does NOT create an authenticated buyer account by itself.
 */
authRouter.post('/register/verify-otp', async (req: Request, res: Response) => {
  const parseResult = verifyOtpSchema.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid OTP verification payload.',
        details: parseResult.error.flatten().fieldErrors,
      },
    } satisfies ApiResponse<never>);
    return;
  }

  try {
    const verified = await otpService.verifyOtp({
      challengeId: parseResult.data.challengeId,
      otp: parseResult.data.otp,
      purpose: 'buyer_registration',
    });

    res.json({
      ok: true,
      data: {
        verified: true,
        challengeId: verified.challengeId,
        email: verified.email,
        ...(verified.phone ? { phone: verified.phone } : {}),
        registrationToken: verified.verificationToken,
        expiresAt: verified.expiresAt,
      },
    } satisfies ApiResponse<VerifyRegistrationOtpResponse>);
  } catch (err) {
    handleAuthOtpError(res, err);
  }
});

/**
 * POST /api/auth/register/complete
 * Creates a buyer account ONLY after consuming a verified email registration OTP token.
 */
authRouter.post('/register/complete', async (req: Request, res: Response) => {
  const parseResult = completeRegistrationSchema.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid buyer registration payload.',
        details: parseResult.error.flatten().fieldErrors,
      },
    } satisfies ApiResponse<never>);
    return;
  }

  let createdAuthUserId: string | null = null;

  try {
    const normalizedEmail = normalizeEmail(parseResult.data.email);

    const createdUser = await db.transaction(async (tx) => {
      const consumed = await otpService.consumeVerificationToken(
        {
          challengeId: parseResult.data.challengeId,
          verificationToken: parseResult.data.registrationToken,
          purpose: 'buyer_registration',
        },
        tx,
      );

      if (consumed.userId !== null) {
        throw new OtpError(
          'Verification session cannot be used for new account registration.',
          'OTP_TOKEN_INVALID',
          400,
        );
      }

      if (consumed.email.toLowerCase() !== normalizedEmail) {
        throw new OtpError(
          'Verification session does not match the registering email.',
          'OTP_TOKEN_INVALID',
          400,
        );
      }

      const [existingEmail] = await tx
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(eq(usersTable.email, normalizedEmail))
        .limit(1);

      if (existingEmail) {
        throw new OtpError(
          'An account with this email address already exists.',
          'EMAIL_ALREADY_IN_USE',
          409,
        );
      }

      const authUser = await createSupabaseBuyerUser({
        email: normalizedEmail,
        password: parseResult.data.password,
        displayName: parseResult.data.displayName,
      });
      createdAuthUserId = authUser.id;

      const now = new Date();
      await tx.insert(usersTable).values({
        id: authUser.id,
        email: normalizedEmail,
        emailVerified: true,
        emailVerifiedAt: now,
        phone: consumed.phone,
        phoneVerified: false,
        phoneVerifiedAt: null,
        role: 'buyer',
        displayName: parseResult.data.displayName,
      });

      return {
        id: authUser.id,
        email: normalizedEmail,
        emailVerified: true,
        emailVerifiedAt: now.toISOString(),
        role: 'buyer' as UserRole,
        displayName: parseResult.data.displayName,
        phone: consumed.phone,
        phoneVerified: false,
        phoneVerifiedAt: null,
      };
    });

    res.status(201).json({
      ok: true,
      data: { user: createdUser },
    } satisfies ApiResponse<{ user: typeof createdUser }>);
  } catch (err) {
    if (createdAuthUserId) {
      await deleteSupabaseAuthUser(createdAuthUserId);
    }

    const pgCode = (err as { code?: string } | null)?.code;
    if (pgCode === '23505') {
      res.status(409).json({
        ok: false,
        error: {
          code: 'EMAIL_ALREADY_IN_USE',
          message: 'An account with this email address already exists.',
        },
      } satisfies ApiResponse<never>);
      return;
    }

    handleAuthOtpError(res, err);
  }
});

/**
 * POST /api/auth/phone/send-otp
 * Authenticated buyer endpoint to send an email OTP for linking a phone number.
 */
authRouter.post('/phone/send-otp', requireAuth, requireExactRole('buyer'), async (req: Request, res: Response) => {
  const parseResult = sendPhoneLinkOtpSchema.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid phone verification request.',
        details: parseResult.error.flatten().fieldErrors,
      },
    } satisfies ApiResponse<never>);
    return;
  }

  try {
    const buyerId = req.user!.id;
    const normalizedPhone = normalizeIndianPhone(parseResult.data.phone);

    const [existingOther] = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(
        and(
          eq(usersTable.phone, normalizedPhone),
          eq(usersTable.phoneVerified, true),
          ne(usersTable.id, buyerId),
        ),
      )
      .limit(1);

    if (existingOther) {
      res.status(409).json({
        ok: false,
        error: {
          code: 'PHONE_ALREADY_IN_USE',
          message: 'This phone number is already linked to another verified account.',
        },
      } satisfies ApiResponse<never>);
      return;
    }

    const result = await otpService.sendOtp({
      purpose: 'buyer_registration',
      phone: normalizedPhone,
      userId: buyerId,
      email: req.user!.email,
    });

    res.json({
      ok: true,
      data: {
        challengeId: result.challengeId,
        email: result.email,
        maskedEmail: result.maskedEmail,
        ...(result.phone ? { phone: result.phone } : {}),
        expiresAt: result.expiresAt,
      },
    } satisfies ApiResponse<SendRegistrationOtpResponse>);
  } catch (err) {
    handleAuthOtpError(res, err);
  }
});

/**
 * POST /api/auth/phone/verify
 * Verifies OTP and links the phone number to the authenticated buyer's account.
 */
authRouter.post('/phone/verify', requireAuth, requireExactRole('buyer'), async (req: Request, res: Response) => {
  const parseResult = verifyOtpSchema.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid phone verification payload.',
        details: parseResult.error.flatten().fieldErrors,
      },
    } satisfies ApiResponse<never>);
    return;
  }

  const buyerId = req.user!.id;

  try {
    const verified = await otpService.verifyOtp({
      challengeId: parseResult.data.challengeId,
      otp: parseResult.data.otp,
      purpose: 'buyer_registration',
      userId: buyerId,
    });

    const linked = await db.transaction(async (tx) => {
      const consumed = await otpService.consumeVerificationToken(
        {
          challengeId: verified.challengeId,
          verificationToken: verified.verificationToken,
          purpose: 'buyer_registration',
          userId: buyerId,
        },
        tx,
      );

      if (!consumed.phone) {
        throw new OtpError('No phone number associated with this verification challenge.', 'INVALID_PHONE', 400);
      }
      const linkedPhone = consumed.phone;

      const [existingOther] = await tx
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(
          and(
            eq(usersTable.phone, linkedPhone),
            eq(usersTable.phoneVerified, true),
            ne(usersTable.id, buyerId),
          ),
        )
        .limit(1);

      if (existingOther) {
        throw new OtpError(
          'This phone number is already linked to another verified account.',
          'PHONE_ALREADY_IN_USE',
          409,
        );
      }

      const now = new Date();
      await tx
        .update(usersTable)
        .set({
          phone: linkedPhone,
          phoneVerified: true,
          phoneVerifiedAt: now,
          updatedAt: now,
        })
        .where(eq(usersTable.id, buyerId));

      return {
        phone: linkedPhone,
        phoneVerified: true,
        phoneVerifiedAt: now.toISOString(),
      };
    });

    res.json({
      ok: true,
      data: linked,
    } satisfies ApiResponse<typeof linked>);
  } catch (err) {
    const pgCode = (err as { code?: string } | null)?.code;
    if (pgCode === '23505') {
      res.status(409).json({
        ok: false,
        error: {
          code: 'PHONE_ALREADY_IN_USE',
          message: 'This phone number is already linked to another verified account.',
        },
      } satisfies ApiResponse<never>);
      return;
    }
    handleAuthOtpError(res, err);
  }
});

/**
 * POST /api/auth/demo-login
 * Issues deterministic demo tokens for testing.
 * Strictly permitted ONLY when NODE_ENV === 'test'.
 */
authRouter.post('/demo-login', (req: Request, res: Response) => {
  if (process.env['NODE_ENV'] !== 'test') {
    const errorBody: ApiResponse<never> = {
      ok: false,
      error: {
        code: 'FORBIDDEN',
        message: 'Demo authentication is only permitted in the test environment.',
      },
    };
    res.status(403).json(errorBody);
    return;
  }

  const parseResult = loginSchema.safeParse(req.body);
  if (!parseResult.success) {
    const errorBody: ApiResponse<never> = {
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid login request payload.',
        details: parseResult.error.flatten().fieldErrors,
      },
    };
    res.status(400).json(errorBody);
    return;
  }

  const { role, email } = parseResult.data;
  const token = `demo-${role.replace('_', '-')}`;
  const user = {
    id: `user-${role.replace('_', '-')}-01`,
    email: email ?? `${role}@craftsure.ai`,
    role: role as UserRole,
    displayName: `${role.replace('_', ' ').toUpperCase()} User`,
  };

  const responseBody: ApiResponse<{ token: string; user: typeof user }> = {
    ok: true,
    data: { token, user },
  };

  res.json(responseBody);
});
