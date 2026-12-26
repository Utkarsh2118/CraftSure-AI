import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import type { ApiResponse } from '@craftsure/shared-types';
import { districtsRouter } from './modules/districts';
import { craftsRouter } from './modules/crafts';
import { productsRouter } from './modules/products';
import { aiRouter } from './modules/ai';
import { authRouter } from './modules/auth';
import { ordersRouter } from './modules/orders';
import { artisansRouter } from './modules/artisans';
import { adminRouter } from './modules/admin';
import { paymentsRouter } from './modules/payments';
import { provenanceRouter } from './modules/provenance/provenance.router';
import { storeRouter } from './modules/store/store.router';
import { storeAuthorizationsRouter } from './modules/store/storeAuthorizations.router';
import { authenticateToken } from './middleware/authenticate';

export const PRODUCTION_FRONTEND_ORIGIN = 'https://craft-sure-ai.vercel.app';
const DEV_ALLOWED_ORIGINS = ['http://localhost:3000', 'http://127.0.0.1:3000'] as const;

export function getAllowedCorsOrigins(): Set<string> {
  const isProduction = process.env['NODE_ENV'] === 'production';
  const allowed = new Set<string>([PRODUCTION_FRONTEND_ORIGIN]);

  if (!isProduction) {
    for (const devOrigin of DEV_ALLOWED_ORIGINS) {
      allowed.add(devOrigin);
    }
  }

  const configured = process.env['CORS_ORIGIN'] ?? '';
  for (const rawEntry of configured.split(',')) {
    const candidate = rawEntry.trim();
    if (!candidate || candidate === '*') {
      continue;
    }
    try {
      const parsed = new URL(candidate);
      const isAllowedProtocol = isProduction
        ? parsed.protocol === 'https:'
        : parsed.protocol === 'http:' || parsed.protocol === 'https:';
      if (isAllowedProtocol && parsed.origin !== 'null') {
        allowed.add(parsed.origin);
      }
    } catch {
      // Ignore malformed origin entries
    }
  }

  return allowed;
}

export function createApp(): express.Express {
  const app = express();
  const isProduction = process.env['NODE_ENV'] === 'production';

  // ── Security Headers & Hardening ─────────────────────────────────────────
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: { action: 'deny' },
      noSniff: true,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      hsts: isProduction
        ? {
            maxAge: 31_536_000,
            includeSubDomains: true,
          }
        : false,
    }),
  );
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    next();
  });

  // ── Body Parsers ─────────────────────────────────────────────────────────
  app.use(
    express.json({
      limit: '8mb',
      verify: (req, _res, buf) => {
        (req as unknown as { rawBody?: Buffer }).rawBody = buf;
      },
    }),
  );
  app.use(express.urlencoded({ extended: false }));

  // ── Explicit CORS Allowlist ──────────────────────────────────────────────
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.vary('Origin');
    const originHeader = req.headers.origin;

    if (!originHeader) {
      if (req.method === 'OPTIONS') {
        res.sendStatus(204);
        return;
      }
      next();
      return;
    }

    const allowedOrigins = getAllowedCorsOrigins();
    if (!allowedOrigins.has(originHeader)) {
      res.status(403).json({
        ok: false,
        error: {
          code: 'CORS_ORIGIN_DENIED',
          message: 'Origin is not allowed by CORS policy.',
        },
      } satisfies ApiResponse<never>);
      return;
    }

    res.setHeader('Access-Control-Allow-Origin', originHeader);
    res.setHeader('Access-Control-Allow-Credentials', 'true');

    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
      res.sendStatus(204);
      return;
    }
    next();
  });

  // Extract authentication token (if present)
  app.use(authenticateToken);

  // ── Health check ─────────────────────────────────────────────────────────
  app.get('/health', (_req: Request, res: Response) => {
    const body: ApiResponse<{ status: string; timestamp: string }> = {
      ok: true,
      data: { status: 'ok', timestamp: new Date().toISOString() },
    };
    res.json(body);
  });

  // ── API routes ───────────────────────────────────────────────────────────
  app.use('/api/districts', districtsRouter);
  app.use('/api/crafts', craftsRouter);
  app.use('/api/products', productsRouter);
  app.use('/api/ai', aiRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/orders', ordersRouter);
  app.use('/api/artisans', artisansRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/payments', paymentsRouter);
  app.use('/api/provenance', provenanceRouter);
  app.use('/api/store', storeRouter);
  app.use('/api/artisan/store-authorizations', storeAuthorizationsRouter);

  // ── 404 handler ──────────────────────────────────────────────────────────
  app.use((_req: Request, res: Response) => {
    const body: ApiResponse<never> = {
      ok: false,
      error: { code: 'NOT_FOUND', message: 'The requested resource does not exist.' },
    };
    res.status(404).json(body);
  });

  // ── Global error handler ─────────────────────────────────────────────────
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[API Error]', err);
    const body: ApiResponse<never> = {
      ok: false,
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' },
    };
    res.status(500).json(body);
  });

  return app;
}
