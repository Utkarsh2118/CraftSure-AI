import { describe, it, expect } from 'vitest';
import express from 'express';
import type { Request, Response } from 'express';
import request from 'supertest';
import { requireRole, requireExactRole } from './requireRole';
import type { UserRole } from '@craftsure/shared-types';

describe('requireRole middleware', () => {
  function createTestApp(minRole: UserRole, userRole?: UserRole) {
    const app = express();
    app.use(express.json());

    // Mock auth middleware
    app.use((req: Request, _res: Response, next) => {
      if (userRole) {
        req.user = {
          id: 'test-user',
          email: 'test@example.com',
          role: userRole,
        };
      }
      next();
    });

    app.get('/protected', requireRole(minRole), (_req: Request, res: Response) => {
      res.json({ ok: true, data: 'access_granted' });
    });

    return app;
  }

  it('rejects unauthenticated requests with 401 UNAUTHORIZED', async () => {
    const app = createTestApp('buyer');
    const res = await request(app).get('/protected');

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({
      ok: false,
      error: {
        code: 'UNAUTHORIZED',
      },
    });
  });

  it('rejects lower role users with 403 FORBIDDEN', async () => {
    const app = createTestApp('artisan', 'buyer');
    const res = await request(app).get('/protected');

    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      ok: false,
      error: {
        code: 'FORBIDDEN',
      },
    });
  });

  it('allows same role user to access protected endpoint', async () => {
    const app = createTestApp('artisan', 'artisan');
    const res = await request(app).get('/protected');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, data: 'access_granted' });
  });

  it('allows higher role user (platform_admin) to access lower requirement endpoint', async () => {
    const app = createTestApp('artisan', 'platform_admin');
    const res = await request(app).get('/protected');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, data: 'access_granted' });
  });
});

describe('requireExactRole middleware', () => {
  function createExactApp(allowed: UserRole[], userRole?: UserRole) {
    const app = express();
    app.use(express.json());
    app.use((req: Request, _res: Response, next) => {
      if (userRole) {
        req.user = { id: 'test-user', email: 'test@example.com', role: userRole };
      }
      next();
    });
    app.get('/exact', requireExactRole(...allowed), (_req: Request, res: Response) => {
      res.json({ ok: true, data: 'exact_granted' });
    });
    return app;
  }

  it('rejects unauthenticated requests with 401', async () => {
    const res = await request(createExactApp(['artisan'])).get('/exact');
    expect(res.status).toBe(401);
  });

  it('allows exact matching role', async () => {
    const res = await request(createExactApp(['artisan'], 'artisan')).get('/exact');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, data: 'exact_granted' });
  });

  it.each(['buyer', 'store_admin', 'platform_admin'] as UserRole[])(
    'rejects non-artisan role %s on artisan-only route with 403',
    async (role) => {
      const res = await request(createExactApp(['artisan'], role)).get('/exact');
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
      expect(res.body.error.message).toContain('required role');
    },
  );
});
