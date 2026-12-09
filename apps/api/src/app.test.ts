import { describe, it, expect, vi, afterEach } from 'vitest';
import request from 'supertest';
import { createApp } from './app';
import { db } from './database';

describe('API App Endpoints and Middleware', () => {
  const app = createApp();

  describe('GET /health', () => {
    it('returns ok status with timestamp in ApiResponse envelope', async () => {
      const res = await request(app).get('/health');
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        ok: true,
        data: {
          status: 'ok',
        },
      });
      expect(typeof res.body.data.timestamp).toBe('string');
    });
  });

  describe('CORS', () => {
    it('handles OPTIONS preflight request', async () => {
      const res = await request(app).options('/health').set('Origin', 'http://localhost:3000');
      expect(res.status).toBe(204);
      expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    });
  });

  describe('404 Handler', () => {
    it('returns typed NOT_FOUND ApiResponse for non-existent route', async () => {
      const res = await request(app).get('/api/unknown-endpoint');
      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        ok: false,
        error: {
          code: 'NOT_FOUND',
          message: 'The requested resource does not exist.',
        },
      });
    });
  });

  describe('GET /api/districts', () => {
    it('returns list of Uttar Pradesh districts with pagination', async () => {
      const res = await request(app).get('/api/districts');
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      expect(Array.isArray(res.body.data.items)).toBe(true);
      expect(res.body.data.total).toBeGreaterThanOrEqual(20);
      expect(res.body.data.items[0]).toHaveProperty('odopPortalUrl');
    });

    it('filters districts by division', async () => {
      const res = await request(app).get('/api/districts?division=Varanasi%20Division');
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      expect(res.body.data.items.length).toBeGreaterThan(0);
      for (const item of res.body.data.items) {
        expect(item.division).toBe('Varanasi Division');
      }
    });
  });

  describe('GET /api/districts/:slug', () => {
    it('returns Varanasi district profile with mapped crafts and official citations', async () => {
      const res = await request(app).get('/api/districts/varanasi');
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      expect(res.body.data.district.name).toBe('Varanasi');
      expect(Array.isArray(res.body.data.crafts)).toBe(true);
      expect(
        res.body.data.crafts.some((c: { craftSlug: string }) => c.craftSlug === 'banarasi-silk'),
      ).toBe(true);
    });

    it('returns 404 for non-existent district', async () => {
      const res = await request(app).get('/api/districts/non-existent-district');
      expect(res.status).toBe(404);
      expect(res.body.ok).toBe(false);
      expect(res.body.error.code).toBe('DISTRICT_NOT_FOUND');
    });
  });

  describe('GET /api/crafts', () => {
    it('returns craft definitions across Uttar Pradesh', async () => {
      const res = await request(app).get('/api/crafts');
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      expect(res.body.data.total).toBeGreaterThanOrEqual(15);
    });

    it('filters crafts by category', async () => {
      const res = await request(app).get('/api/crafts?category=pottery_ceramics');
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      for (const item of res.body.data.items) {
        expect(item.category).toBe('pottery_ceramics');
      }
    });

    it('filters crafts by giOnly=true', async () => {
      const res = await request(app).get('/api/crafts?giOnly=true');
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      for (const item of res.body.data.items) {
        expect(item.giRegistered).toBe(true);
      }
    });
  });

  describe('GET /api/crafts/:slug', () => {
    it('returns Lucknow Chikankari with techniques, materials, and GI Registry #119', async () => {
      const res = await request(app).get('/api/crafts/lucknow-chikankari');
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      expect(res.body.data.craft.name).toBe('Lucknow Chikankari');
      expect(res.body.data.craft.giRegistrationNumber).toBe('119');
      expect(res.body.data.craft.standardTechniques).toContain('Shadow Work (Bakhiya)');
      expect(
        res.body.data.districts.some((d: { districtSlug: string }) => d.districtSlug === 'lucknow'),
      ).toBe(true);
    });

    it('returns 404 for unknown craft', async () => {
      const res = await request(app).get('/api/crafts/unknown-craft');
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('CRAFT_NOT_FOUND');
    });
  });

  describe('GET /api/products', () => {
    it('returns list of products across UP craft clusters', async () => {
      const res = await request(app).get('/api/products');
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      expect(res.body.data.items.length).toBeGreaterThan(0);
    });

    it('filters products by district', async () => {
      const res = await request(app).get('/api/products?district=Lucknow');
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      for (const item of res.body.data.items) {
        expect(item.originDistrict.toLowerCase()).toBe('lucknow');
      }
    });

    it('filters products by giCertifiedOnly=true', async () => {
      const res = await request(app).get('/api/products?giCertifiedOnly=true');
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      for (const item of res.body.data.items) {
        expect(item.isGiCraftItem).toBe(true);
      }
    });

    it('sorts products by price ascending', async () => {
      const res = await request(app).get('/api/products?sort=price_asc');
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      const items = res.body.data.items;
      for (let i = 0; i < items.length - 1; i++) {
        expect(items[i].priceInPaise).toBeLessThanOrEqual(items[i + 1].priceInPaise);
      }
    });
  });

  describe('GET /api/products/:id', () => {
    it('returns product details with origin cluster and materials', async () => {
      const res = await request(app).get('/api/products/prod-banarasi-saree-01');
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      expect(res.body.data.title).toContain('Banarasi');
      expect(res.body.data.originDistrict).toBe('Varanasi');
      expect(res.body.data.priceInPaise).toBe(1850000);
    });

    it('returns 404 for unknown product id', async () => {
      const res = await request(app).get('/api/products/unknown-prod-id');
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('PRODUCT_NOT_FOUND');
    });
  });

  describe('POST /api/ai/visual-search', () => {
    const validPngBase64 = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]).toString('base64');

    it('rejects missing imageBase64 with 400 VALIDATION_ERROR', async () => {
      const res = await request(app)
        .post('/api/ai/visual-search')
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.ok).toBe(false);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('returns 503 AI_SERVICE_UNAVAILABLE when the FastAPI inference service is unreachable', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('ECONNREFUSED'));

      const res = await request(app)
        .post('/api/ai/visual-search')
        .send({ imageBase64: validPngBase64, mimeType: 'image/png' });

      expect(res.status).toBe(503);
      expect(res.body.ok).toBe(false);
      expect(res.body.error.code).toBe('AI_SERVICE_UNAVAILABLE');
      fetchSpy.mockRestore();
    });

    it('forwards image to AI service and returns genuine similarity_match result', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 'similarity_match',
            calibratedConfidence: 0.84,
            topMatches: [
              {
                craftDefinitionId: 'craft-lucknow-chikankari',
                craftName: 'Lucknow Chikankari',
                craftSlug: 'lucknow-chikankari',
                primaryDistrictName: 'Lucknow',
                detectedTechniques: ['Shadow Work (Bakhiya)', 'Murri', 'Jaali'],
                visualSimilarityScore: 0.84,
              },
            ],
            matchedProductScores: [],
            disclaimer:
              'Visual similarity indicates stylistic match only. Authenticity requires artisan verification.',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

      const res = await request(app)
        .post('/api/ai/visual-search')
        .send({ imageBase64: validPngBase64, mimeType: 'image/png' });

      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      expect(res.body.data.status).toBe('similarity_match');
      expect(res.body.data.calibratedConfidence).toBe(0.84);
      expect(res.body.data.topMatches[0].craftSlug).toBe('lucknow-chikankari');
      expect(res.body.data.disclaimer).toContain('Visual similarity indicates stylistic match only');
      fetchSpy.mockRestore();
    });

    it('passes through out-of-distribution rejection from AI service', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 'unsupported_or_inconclusive',
            calibratedConfidence: 0.18,
            topMatches: [],
            matchedProductScores: [],
            disclaimer:
              'Visual similarity indicates stylistic match only. Authenticity requires artisan verification.',
            rejectionReason: 'out_of_distribution',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

      const res = await request(app)
        .post('/api/ai/visual-search')
        .send({ imageBase64: validPngBase64, mimeType: 'image/png' });

      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      expect(res.body.data.status).toBe('unsupported_or_inconclusive');
      expect(res.body.data.rejectionReason).toBe('out_of_distribution');
      expect(res.body.data.topMatches).toHaveLength(0);
      fetchSpy.mockRestore();
    });

    it('configures a 45,000 ms upstream timeout and returns 504 AI_SERVICE_TIMEOUT on AbortError', async () => {
      const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
      const abortErr = new Error('The operation was aborted');
      abortErr.name = 'AbortError';
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(abortErr);

      const res = await request(app)
        .post('/api/ai/visual-search')
        .send({ imageBase64: validPngBase64, mimeType: 'image/png' });

      expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 45000);
      expect(res.status).toBe(504);
      expect(res.body.ok).toBe(false);
      expect(res.body.error.code).toBe('AI_SERVICE_TIMEOUT');
      fetchSpy.mockRestore();
      setTimeoutSpy.mockRestore();
    });

    it('forwards X-Internal-API-Key to /predict when AI_SERVICE_API_KEY is configured', async () => {
      const prevKey = process.env['AI_SERVICE_API_KEY'];
      process.env['AI_SERVICE_API_KEY'] = 'internal-secret-key-test';
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 'unsupported_or_inconclusive',
            calibratedConfidence: 0.12,
            topMatches: [],
            matchedProductScores: [],
            disclaimer: 'Visual similarity indicates stylistic match only.',
            rejectionReason: 'out_of_distribution',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

      try {
        const res = await request(app)
          .post('/api/ai/visual-search')
          .send({ imageBase64: validPngBase64, mimeType: 'image/png' });

        expect(res.status).toBe(200);
        const [, init] = fetchSpy.mock.calls[0]!;
        expect((init?.headers as Record<string, string>)['X-Internal-API-Key']).toBe(
          'internal-secret-key-test',
        );
      } finally {
        fetchSpy.mockRestore();
        if (prevKey === undefined) delete process.env['AI_SERVICE_API_KEY'];
        else process.env['AI_SERVICE_API_KEY'] = prevKey;
      }
    });

    it('fails closed with 503 when AI_SERVICE_API_KEY is missing outside test environment', async () => {
      const prevEnv = process.env['NODE_ENV'];
      const prevKey = process.env['AI_SERVICE_API_KEY'];
      process.env['NODE_ENV'] = 'production';
      delete process.env['AI_SERVICE_API_KEY'];
      const fetchSpy = vi.spyOn(globalThis, 'fetch');

      try {
        const res = await request(app)
          .post('/api/ai/visual-search')
          .send({ imageBase64: validPngBase64, mimeType: 'image/png' });

        expect(res.status).toBe(503);
        expect(res.body.ok).toBe(false);
        expect(res.body.error.code).toBe('AI_SERVICE_UNAVAILABLE');
        expect(fetchSpy).not.toHaveBeenCalled();
      } finally {
        fetchSpy.mockRestore();
        process.env['NODE_ENV'] = prevEnv;
        if (prevKey !== undefined) process.env['AI_SERVICE_API_KEY'] = prevKey;
      }
    });
  });

  describe('GET /api/ai/health and POST /api/ai/sync-products', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('does not send X-Internal-API-Key on public GET /api/ai/health', async () => {
      const prevKey = process.env['AI_SERVICE_API_KEY'];
      process.env['AI_SERVICE_API_KEY'] = 'internal-secret-key-test';
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 'ok', ready: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      try {
        const res = await request(app).get('/api/ai/health');
        expect(res.status).toBe(200);
        const [, init] = fetchSpy.mock.calls[0]!;
        expect((init?.headers as Record<string, string> | undefined)?.['X-Internal-API-Key']).toBeUndefined();
      } finally {
        if (prevKey === undefined) delete process.env['AI_SERVICE_API_KEY'];
        else process.env['AI_SERVICE_API_KEY'] = prevKey;
      }
    });

    it('forwards X-Internal-API-Key on POST /api/ai/sync-products and returns 504 on timeout', async () => {
      const prevKey = process.env['AI_SERVICE_API_KEY'];
      process.env['AI_SERVICE_API_KEY'] = 'internal-secret-key-test';

      vi.spyOn(db, 'select').mockImplementation((() => ({
        from: vi.fn().mockImplementation(() => ({
          leftJoin: vi.fn().mockImplementation(() => ({
            where: vi.fn().mockResolvedValue([]),
          })),
        })),
      })) as unknown as typeof db.select);

      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ indexedCount: 0, skippedCount: 0, totalIndexedProducts: 0 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );

      try {
        const okRes = await request(app)
          .post('/api/ai/sync-products')
          .set('Authorization', 'Bearer demo-store-admin')
          .send({});

        expect(okRes.status).toBe(200);
        const [, init] = fetchSpy.mock.calls[0]!;
        expect((init?.headers as Record<string, string>)['X-Internal-API-Key']).toBe(
          'internal-secret-key-test',
        );

        const abortErr = new Error('The operation was aborted');
        abortErr.name = 'AbortError';
        fetchSpy.mockRejectedValueOnce(abortErr);

        const timeoutRes = await request(app)
          .post('/api/ai/sync-products')
          .set('Authorization', 'Bearer demo-store-admin')
          .send({});

        expect(timeoutRes.status).toBe(504);
        expect(timeoutRes.body.error.code).toBe('AI_SERVICE_TIMEOUT');
      } finally {
        if (prevKey === undefined) delete process.env['AI_SERVICE_API_KEY'];
        else process.env['AI_SERVICE_API_KEY'] = prevKey;
      }
    });
  });
});
