import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Request, Response, NextFunction } from 'express';
import request from 'supertest';
import { createApp } from '../app';
import { authenticateToken, requireAuth, DEMO_TOKENS } from './authenticate';
import * as supabaseLib from '../lib/supabase';
import { db } from '../db/client';
import type { User } from '@supabase/supabase-js';

describe('authenticateToken middleware', () => {
  const originalNodeEnv = process.env['NODE_ENV'];

  beforeEach(() => {
    process.env['NODE_ENV'] = 'test';
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env['NODE_ENV'] = originalNodeEnv;
  });

  describe('Authorization Header Parsing & Malformed Rejections', () => {
    it('leaves req.user undefined when no authorization header is sent', async () => {
      const req = { headers: {} } as Request;
      const res = {} as Response;
      let nextCalled = false;
      const next: NextFunction = () => {
        nextCalled = true;
      };

      await authenticateToken(req, res, next);
      expect(req.user).toBeUndefined();
      expect(nextCalled).toBe(true);
    });

    it('leaves req.user undefined for non-Bearer authorization schemes', async () => {
      const invalidHeaders = [
        'Basic dXNlcjpwYXNz',
        'Digest username="Mufasa"',
        'Token some-token-string',
        'bearer lower-case-prefix',
      ];

      for (const authHeader of invalidHeaders) {
        const req = { headers: { authorization: authHeader } } as Request;
        const res = {} as Response;
        let nextCalled = false;
        const next: NextFunction = () => {
          nextCalled = true;
        };

        await authenticateToken(req, res, next);
        expect(req.user).toBeUndefined();
        expect(nextCalled).toBe(true);
      }
    });

    it('leaves req.user undefined for empty Bearer token', async () => {
      const emptyHeaders = ['Bearer ', 'Bearer', 'Bearer    '];

      for (const authHeader of emptyHeaders) {
        const req = { headers: { authorization: authHeader } } as Request;
        const res = {} as Response;
        let nextCalled = false;
        const next: NextFunction = () => {
          nextCalled = true;
        };

        await authenticateToken(req, res, next);
        expect(req.user).toBeUndefined();
        expect(nextCalled).toBe(true);
      }
    });

    it('strictly rejects client-supplied role injection attempts', async () => {
      const maliciousTokens = [
        'Bearer fake-token?role=platform_admin',
        'Bearer role=store_admin',
        'Bearer user-token&role=artisan',
        'Bearer token-role=buyer',
      ];

      for (const authHeader of maliciousTokens) {
        const req = { headers: { authorization: authHeader } } as Request;
        const res = {} as Response;
        let nextCalled = false;
        const next: NextFunction = () => {
          nextCalled = true;
        };

        await authenticateToken(req, res, next);
        expect(req.user).toBeUndefined();
        expect(nextCalled).toBe(true);
      }
    });

    it('strictly rejects inherited object-property tokens (prototype pollution safety)', async () => {
      const verifySpy = vi.spyOn(supabaseLib, 'verifySupabaseToken').mockResolvedValue({
        user: null,
        error: new Error('Invalid or expired token'),
      });
      const inheritedProps = ['toString', 'valueOf', 'constructor', '__proto__', 'isPrototypeOf'];

      for (const prop of inheritedProps) {
        const req = {
          headers: { authorization: `Bearer ${prop}` },
        } as Request;
        const res = {} as Response;
        let nextCalled = false;
        const next: NextFunction = () => {
          nextCalled = true;
        };

        await authenticateToken(req, res, next);
        expect(req.user).toBeUndefined();
        expect(nextCalled).toBe(true);
      }

      // Ensures own-property check bypassed DEMO_TOKENS and fell through to token verification
      expect(verifySpy).toHaveBeenCalledTimes(inheritedProps.length);
    });
  });

  describe('Demo Authentication & Environment Isolation', () => {
    it('correctly maps demo artisan token with artisan role in test environment', async () => {
      const req = {
        headers: { authorization: 'Bearer demo-artisan' },
      } as Request;
      const res = {} as Response;
      let nextCalled = false;
      const next: NextFunction = () => {
        nextCalled = true;
      };

      await authenticateToken(req, res, next);
      expect(req.user).toBeDefined();
      expect(req.user?.role).toBe('artisan');
      expect(req.user?.displayName).toBe('Master Weaver Ramzan Ali');
      expect(nextCalled).toBe(true);
    });

    it('correctly maps demo store-admin and platform-admin tokens in test environment', async () => {
      for (const token of ['demo-store-admin', 'demo-platform-admin']) {
        const req = {
          headers: { authorization: `Bearer ${token}` },
        } as Request;
        const res = {} as Response;
        let nextCalled = false;
        const next: NextFunction = () => {
          nextCalled = true;
        };

        await authenticateToken(req, res, next);
        expect(req.user).toBeDefined();
        expect(req.user?.role).toBe(DEMO_TOKENS[token]?.role);
        expect(nextCalled).toBe(true);
      }
    });

    it('strictly rejects demo tokens outside test environment (e.g. production)', async () => {
      process.env['NODE_ENV'] = 'production';

      const demoTokens = ['demo-platform-admin', 'demo-store-admin', 'demo-artisan', 'demo-buyer'];
      for (const token of demoTokens) {
        const req = {
          headers: { authorization: `Bearer ${token}` },
        } as Request;
        const res = {} as Response;
        let nextCalled = false;
        const next: NextFunction = () => {
          nextCalled = true;
        };

        await authenticateToken(req, res, next);
        expect(req.user).toBeUndefined();
        expect(nextCalled).toBe(true);
      }
    });

    it('strictly rejects demo tokens in development environment', async () => {
      process.env['NODE_ENV'] = 'development';

      const req = {
        headers: { authorization: 'Bearer demo-platform-admin' },
      } as Request;
      const res = {} as Response;
      let nextCalled = false;
      const next: NextFunction = () => {
        nextCalled = true;
      };

      await authenticateToken(req, res, next);
      expect(req.user).toBeUndefined();
      expect(nextCalled).toBe(true);
    });
  });

  describe('Supabase JWT Verification & Fail-Closed Database Role Enforcement', () => {
    const mockSupabaseUser: User = {
      id: '550e8400-e29b-41d4-a716-446655440000',
      app_metadata: {},
      user_metadata: { full_name: 'Priya Sharma' },
      aud: 'authenticated',
      created_at: new Date().toISOString(),
      email: 'priya@example.in',
    };

    it('authenticates valid Supabase JWT and retrieves verified privileged role from DB', async () => {
      vi.spyOn(supabaseLib, 'verifySupabaseToken').mockResolvedValueOnce({
        user: mockSupabaseUser,
        error: null,
      });

      const mockDbUser = {
        id: mockSupabaseUser.id,
        email: 'priya@example.in',
        role: 'store_admin',
        displayName: 'Priya Sharma (Curator)',
        avatarUrl: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      vi.spyOn(db, 'select').mockReturnValueOnce({
        from: vi.fn().mockReturnValueOnce({
          where: vi.fn().mockResolvedValueOnce([mockDbUser]),
        }),
      } as unknown as ReturnType<typeof db.select>);

      const req = {
        headers: { authorization: 'Bearer valid-jwt-token-12345' },
      } as Request;
      const res = {} as Response;
      let nextCalled = false;
      const next: NextFunction = () => {
        nextCalled = true;
      };

      await authenticateToken(req, res, next);
      expect(req.user).toBeDefined();
      expect(req.user?.id).toBe(mockSupabaseUser.id);
      expect(req.user?.role).toBe('store_admin');
      expect(req.user?.displayName).toBe('Priya Sharma (Curator)');
      expect(nextCalled).toBe(true);
    });

    it('authenticates valid Supabase JWT and lazy provisions new user with strictly buyer role', async () => {
      vi.spyOn(supabaseLib, 'verifySupabaseToken').mockResolvedValueOnce({
        user: mockSupabaseUser,
        error: null,
      });

      // 1. Initial select finds no existing user
      vi.spyOn(db, 'select').mockReturnValueOnce({
        from: vi.fn().mockReturnValueOnce({
          where: vi.fn().mockResolvedValueOnce([]),
        }),
      } as unknown as ReturnType<typeof db.select>);

      // 2. Insert provisions with default 'buyer' role
      const newlyProvisioned = {
        id: mockSupabaseUser.id,
        email: 'priya@example.in',
        role: 'buyer',
        displayName: 'Priya Sharma',
        avatarUrl: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      vi.spyOn(db, 'insert').mockReturnValueOnce({
        values: vi.fn().mockReturnValueOnce({
          onConflictDoNothing: vi.fn().mockReturnValueOnce({
            returning: vi.fn().mockResolvedValueOnce([newlyProvisioned]),
          }),
        }),
      } as unknown as ReturnType<typeof db.insert>);

      const req = {
        headers: { authorization: 'Bearer valid-jwt-token-new-user' },
      } as Request;
      const res = {} as Response;
      let nextCalled = false;
      const next: NextFunction = () => {
        nextCalled = true;
      };

      await authenticateToken(req, res, next);
      expect(req.user).toBeDefined();
      expect(req.user?.id).toBe(mockSupabaseUser.id);
      expect(req.user?.role).toBe('buyer');
      expect(nextCalled).toBe(true);
    });

    it('safely handles concurrent user provisioning during insert collision', async () => {
      vi.spyOn(supabaseLib, 'verifySupabaseToken').mockResolvedValueOnce({
        user: mockSupabaseUser,
        error: null,
      });

      // 1. Initial select returns empty
      vi.spyOn(db, 'select').mockReturnValueOnce({
        from: vi.fn().mockReturnValueOnce({
          where: vi.fn().mockResolvedValueOnce([]),
        }),
      } as unknown as ReturnType<typeof db.select>);

      // 2. Insert returns empty due to concurrent conflict
      vi.spyOn(db, 'insert').mockReturnValueOnce({
        values: vi.fn().mockReturnValueOnce({
          onConflictDoNothing: vi.fn().mockReturnValueOnce({
            returning: vi.fn().mockResolvedValueOnce([]),
          }),
        }),
      } as unknown as ReturnType<typeof db.insert>);

      // 3. Fallback select retrieves the concurrently inserted record
      const concurrentUser = {
        id: mockSupabaseUser.id,
        email: 'priya@example.in',
        role: 'buyer',
        displayName: 'Priya Sharma',
        avatarUrl: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      vi.spyOn(db, 'select').mockReturnValueOnce({
        from: vi.fn().mockReturnValueOnce({
          where: vi.fn().mockResolvedValueOnce([concurrentUser]),
        }),
      } as unknown as ReturnType<typeof db.select>);

      const req = {
        headers: { authorization: 'Bearer valid-jwt-token-concurrent' },
      } as Request;
      const res = {} as Response;
      let nextCalled = false;
      const next: NextFunction = () => {
        nextCalled = true;
      };

      await authenticateToken(req, res, next);
      expect(req.user).toBeDefined();
      expect(req.user?.role).toBe('buyer');
      expect(nextCalled).toBe(true);
    });

    it('rejects expired or invalid Supabase JWT', async () => {
      vi.spyOn(supabaseLib, 'verifySupabaseToken').mockResolvedValueOnce({
        user: null,
        error: new Error('JWT expired'),
      });

      const req = {
        headers: { authorization: 'Bearer expired-jwt-token-abc' },
      } as Request;
      const res = {} as Response;
      let nextCalled = false;
      const next: NextFunction = () => {
        nextCalled = true;
      };

      await authenticateToken(req, res, next);
      expect(req.user).toBeUndefined();
      expect(nextCalled).toBe(true);
    });

    it('FAILS CLOSED when database lookup throws an error', async () => {
      vi.spyOn(supabaseLib, 'verifySupabaseToken').mockResolvedValueOnce({
        user: mockSupabaseUser,
        error: null,
      });

      // Database connection error during select
      vi.spyOn(db, 'select').mockImplementationOnce(() => {
        throw new Error('PostgreSQL connection timeout');
      });

      const req = {
        headers: { authorization: 'Bearer valid-token-but-db-down' },
      } as Request;
      const res = {} as Response;
      let nextCalled = false;
      const next: NextFunction = () => {
        nextCalled = true;
      };

      await authenticateToken(req, res, next);
      // Strictly fail closed: req.user must NOT be populated with a default role
      expect(req.user).toBeUndefined();
      expect(nextCalled).toBe(true);
    });

    it('FAILS CLOSED when database provisioning throws an error', async () => {
      vi.spyOn(supabaseLib, 'verifySupabaseToken').mockResolvedValueOnce({
        user: mockSupabaseUser,
        error: null,
      });

      // Initial select returns empty
      vi.spyOn(db, 'select').mockReturnValueOnce({
        from: vi.fn().mockReturnValueOnce({
          where: vi.fn().mockResolvedValueOnce([]),
        }),
      } as unknown as ReturnType<typeof db.select>);

      // Insert fails
      vi.spyOn(db, 'insert').mockImplementationOnce(() => {
        throw new Error('Database write failure');
      });

      const req = {
        headers: { authorization: 'Bearer valid-token-provision-fails' },
      } as Request;
      const res = {} as Response;
      let nextCalled = false;
      const next: NextFunction = () => {
        nextCalled = true;
      };

      await authenticateToken(req, res, next);
      // Strictly fail closed
      expect(req.user).toBeUndefined();
      expect(nextCalled).toBe(true);
    });

    it('FAILS CLOSED when database contains an unrecognized or invalid role', async () => {
      vi.spyOn(supabaseLib, 'verifySupabaseToken').mockResolvedValueOnce({
        user: mockSupabaseUser,
        error: null,
      });

      const corruptedUser = {
        id: mockSupabaseUser.id,
        email: 'priya@example.in',
        role: 'super_admin_unauthorized_role',
        displayName: 'Priya Sharma',
        avatarUrl: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      vi.spyOn(db, 'select').mockReturnValueOnce({
        from: vi.fn().mockReturnValueOnce({
          where: vi.fn().mockResolvedValueOnce([corruptedUser]),
        }),
      } as unknown as ReturnType<typeof db.select>);

      const req = {
        headers: { authorization: 'Bearer valid-token-corrupt-db-role' },
      } as Request;
      const res = {} as Response;
      let nextCalled = false;
      const next: NextFunction = () => {
        nextCalled = true;
      };

      await authenticateToken(req, res, next);
      // Strictly reject invalid role
      expect(req.user).toBeUndefined();
      expect(nextCalled).toBe(true);
    });
  });
});

describe('requireAuth middleware', () => {
  it('returns 401 when req.user is missing', () => {
    const req = {} as Request;
    let statusCode = 0;
    let jsonBody: unknown = null;
    const res = {
      status: (code: number) => {
        statusCode = code;
        return {
          json: (body: unknown) => {
            jsonBody = body;
          },
        };
      },
    } as unknown as Response;
    let nextCalled = false;
    const next: NextFunction = () => {
      nextCalled = true;
    };

    requireAuth(req, res, next);
    expect(statusCode).toBe(401);
    expect(jsonBody).toMatchObject({
      ok: false,
      error: { code: 'UNAUTHORIZED', message: 'You must be signed in to access this resource.' },
    });
    expect(nextCalled).toBe(false);
  });

  it('calls next when req.user is present', () => {
    const req = {
      user: { id: 'u1', email: 'u@example.com', role: 'buyer' },
    } as unknown as Request;
    const res = {} as Response;
    let nextCalled = false;
    const next: NextFunction = () => {
      nextCalled = true;
    };

    requireAuth(req, res, next);
    expect(nextCalled).toBe(true);
  });
});

describe('Email Verification & OAuth Lazy Provisioning Synchronization', () => {
  const originalNodeEnv = process.env['NODE_ENV'];

  beforeEach(() => {
    process.env['NODE_ENV'] = 'test';
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env['NODE_ENV'] = originalNodeEnv;
  });

  it('GET /api/auth/me returns emailVerified and emailVerifiedAt from DB user record', async () => {
    const app = createApp();
    const verifiedAt = new Date('2026-12-10T09:15:00.000Z');

    vi.spyOn(supabaseLib, 'verifySupabaseToken').mockResolvedValueOnce({
      user: {
        id: 'oauth-user-1',
        email: 'oauth.buyer@example.com',
        email_confirmed_at: '2026-12-10T09:15:00.000Z',
        user_metadata: { full_name: 'OAuth Buyer' },
      } as unknown as User,
      error: null,
    });

    vi.spyOn(db, 'select').mockImplementationOnce((() => ({
      from: () => ({
        where: vi.fn().mockResolvedValue([
          {
            id: 'oauth-user-1',
            email: 'oauth.buyer@example.com',
            emailVerified: true,
            emailVerifiedAt: verifiedAt,
            phone: null,
            phoneVerified: false,
            phoneVerifiedAt: null,
            role: 'buyer',
            displayName: 'OAuth Buyer',
          },
        ]),
      }),
    })) as unknown as typeof db.select);

    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer real-jwt-token');

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      id: 'oauth-user-1',
      email: 'oauth.buyer@example.com',
      emailVerified: true,
      emailVerifiedAt: '2026-12-10T09:15:00.000Z',
      role: 'buyer',
    });
  });

  it('lazy-provisions confirmed OAuth user with emailVerified=true and unconfirmed OAuth user with emailVerified=false', async () => {
    const insertedValues: Array<Record<string, unknown>> = [];

    // 1. Confirmed OAuth user (email_confirmed_at present)
    vi.spyOn(supabaseLib, 'verifySupabaseToken').mockResolvedValueOnce({
      user: {
        id: 'oauth-confirmed-1',
        email: 'confirmed@example.com',
        email_confirmed_at: '2026-12-10T10:00:00.000Z',
        app_metadata: { provider: 'google' },
        user_metadata: { full_name: 'Confirmed User' },
      } as unknown as User,
      error: null,
    });
    vi.spyOn(db, 'select').mockImplementationOnce((() => ({
      from: () => ({ where: vi.fn().mockResolvedValue([]) }),
    })) as unknown as typeof db.select);
    vi.spyOn(db, 'insert').mockImplementationOnce((() => ({
      values: (val: Record<string, unknown>) => {
        insertedValues.push(val);
        return {
          onConflictDoNothing: () => ({
            returning: vi.fn().mockResolvedValue([
              {
                ...val,
                phone: null,
                phoneVerified: false,
                phoneVerifiedAt: null,
              },
            ]),
          }),
        };
      },
    })) as unknown as typeof db.insert);

    const req1 = { headers: { authorization: 'Bearer jwt-confirmed' } } as Request;
    await authenticateToken(req1, {} as Response, vi.fn());
    expect(insertedValues[0]?.['emailVerified']).toBe(true);
    expect(insertedValues[0]?.['emailVerifiedAt']).toEqual(new Date('2026-12-10T10:00:00.000Z'));
    expect(req1.user?.emailVerified).toBe(true);
    expect(req1.user?.emailVerifiedAt).toBe('2026-12-10T10:00:00.000Z');

    // 2. Unconfirmed OAuth user (no email_confirmed_at, even with google provider & email present)
    vi.spyOn(supabaseLib, 'verifySupabaseToken').mockResolvedValueOnce({
      user: {
        id: 'oauth-unconfirmed-1',
        email: 'unconfirmed@example.com',
        app_metadata: { provider: 'google' },
        user_metadata: { full_name: 'Unconfirmed User' },
      } as unknown as User,
      error: null,
    });
    vi.spyOn(db, 'select').mockImplementationOnce((() => ({
      from: () => ({ where: vi.fn().mockResolvedValue([]) }),
    })) as unknown as typeof db.select);
    vi.spyOn(db, 'insert').mockImplementationOnce((() => ({
      values: (val: Record<string, unknown>) => {
        insertedValues.push(val);
        return {
          onConflictDoNothing: () => ({
            returning: vi.fn().mockResolvedValue([
              {
                ...val,
                phone: null,
                phoneVerified: false,
                phoneVerifiedAt: null,
              },
            ]),
          }),
        };
      },
    })) as unknown as typeof db.insert);

    const req2 = { headers: { authorization: 'Bearer jwt-unconfirmed' } } as Request;
    await authenticateToken(req2, {} as Response, vi.fn());
    expect(insertedValues[1]?.['emailVerified']).toBe(false);
    expect(insertedValues[1]?.['emailVerifiedAt']).toBeNull();
    expect(req2.user?.emailVerified).toBe(false);
    expect(req2.user?.emailVerifiedAt).toBeNull();
  });

  it('synchronizes existing unverified user when Supabase confirms email, and never overwrites previously verified state with false', async () => {
    // 1. Existing unverified user -> Supabase now has email_confirmed_at -> updates to true
    vi.spyOn(supabaseLib, 'verifySupabaseToken').mockResolvedValueOnce({
      user: {
        id: 'existing-unverified-1',
        email: 'sync@example.com',
        email_confirmed_at: '2026-12-11T12:00:00.000Z',
      } as unknown as User,
      error: null,
    });
    vi.spyOn(db, 'select').mockImplementationOnce((() => ({
      from: () => ({
        where: vi.fn().mockResolvedValue([
          {
            id: 'existing-unverified-1',
            email: 'sync@example.com',
            emailVerified: false,
            emailVerifiedAt: null,
            phone: null,
            phoneVerified: false,
            phoneVerifiedAt: null,
            role: 'buyer',
            displayName: 'Sync Buyer',
          },
        ]),
      }),
    })) as unknown as typeof db.select);
    const updateSpy = vi.spyOn(db, 'update').mockImplementationOnce((() => ({
      set: () => ({
        where: () => ({
          returning: vi.fn().mockResolvedValue([
            {
              id: 'existing-unverified-1',
              email: 'sync@example.com',
              emailVerified: true,
              emailVerifiedAt: new Date('2026-12-11T12:00:00.000Z'),
              phone: null,
              phoneVerified: false,
              phoneVerifiedAt: null,
              role: 'buyer',
              displayName: 'Sync Buyer',
            },
          ]),
        }),
      }),
    })) as unknown as typeof db.update);

    const req1 = { headers: { authorization: 'Bearer jwt-sync' } } as Request;
    await authenticateToken(req1, {} as Response, vi.fn());
    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(req1.user?.emailVerified).toBe(true);
    expect(req1.user?.emailVerifiedAt).toBe('2026-12-11T12:00:00.000Z');

    // 2. Previously verified user -> Supabase token omits email_confirmed_at -> MUST stay true
    const originalVerifiedAt = new Date('2026-12-01T08:00:00.000Z');
    vi.spyOn(supabaseLib, 'verifySupabaseToken').mockResolvedValueOnce({
      user: {
        id: 'existing-verified-1',
        email: 'verified@example.com',
      } as unknown as User,
      error: null,
    });
    vi.spyOn(db, 'select').mockImplementationOnce((() => ({
      from: () => ({
        where: vi.fn().mockResolvedValue([
          {
            id: 'existing-verified-1',
            email: 'verified@example.com',
            emailVerified: true,
            emailVerifiedAt: originalVerifiedAt,
            phone: null,
            phoneVerified: false,
            phoneVerifiedAt: null,
            role: 'buyer',
            displayName: 'Verified Buyer',
          },
        ]),
      }),
    })) as unknown as typeof db.select);
    const noUpdateSpy = vi.spyOn(db, 'update');

    const req2 = { headers: { authorization: 'Bearer jwt-preserve' } } as Request;
    await authenticateToken(req2, {} as Response, vi.fn());
    expect(noUpdateSpy).not.toHaveBeenCalled();
    expect(req2.user?.emailVerified).toBe(true);
    expect(req2.user?.emailVerifiedAt).toBe('2026-12-01T08:00:00.000Z');
  });
});
