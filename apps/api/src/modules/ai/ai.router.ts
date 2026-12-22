import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { and, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import type {
  ApiResponse,
  Product,
  VisualSearchMatch,
  VisualSearchResponse,
} from '@craftsure/shared-types';
import {
  db,
  productsTable,
  artisanProfilesTable,
  districtsTable,
  craftDefinitionsTable,
} from '../../database';
import { requireAuth } from '../../middleware/authenticate';
import { requireExactRole } from '../../middleware/requireRole';
import { createUserRateLimiter } from '../../middleware/rateLimit';
import { fetchImagesForProducts, mapDbRowToProduct } from '../products/products.router';

export const aiRouter: Router = Router();

export const aiSyncRateLimit = createUserRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 6,
  message: 'Too many AI product index sync requests. Please wait before trying again.',
});

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function getAiServiceUrl(): string {
  return process.env['AI_SERVICE_URL']?.trim().replace(/\/+$/, '') || 'http://localhost:8000';
}

function getAiServiceApiKey(): string {
  return process.env['AI_SERVICE_API_KEY']?.trim() || '';
}

const visualSearchRequestSchema = z.object({
  imageBase64: z.string().min(16, 'An image is required for visual search.'),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
  categoryHint: z.string().trim().max(80).optional(),
  topK: z.number().int().min(1).max(5).default(3),
});

interface AiServicePredictResponse {
  status: 'similarity_match' | 'unsupported_or_inconclusive';
  calibratedConfidence: number;
  topMatches: Array<{
    craftDefinitionId: string;
    craftName: string;
    craftSlug: string;
    category?: string;
    primaryDistrictName: string;
    detectedTechniques: string[];
    visualSimilarityScore: number;
  }>;
  matchedProductScores?: Array<{
    productId: string;
    similarityScore: number;
  }>;
  disclaimer: string;
  rejectionReason?: 'low_confidence' | 'out_of_distribution' | 'ambiguous_visual_features' | null;
}

/**
 * GET /api/ai/health
 * Proxies health/model-readiness status from the Python FastAPI AI inference service.
 */
aiRouter.get('/health', async (_req: Request, res: Response) => {
  const aiUrl = getAiServiceUrl();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const resp = await fetch(`${aiUrl}/health`, { signal: controller.signal });
    clearTimeout(timeout);
    if (!resp.ok) {
      res.status(503).json({
        ok: false,
        error: {
          code: 'AI_SERVICE_UNAVAILABLE',
          message: `AI inference service returned status ${resp.status}.`,
        },
      } satisfies ApiResponse<never>);
      return;
    }
    const data = (await resp.json()) as Record<string, unknown>;
    res.json({ ok: true, data });
  } catch (err) {
    clearTimeout(timeout);
    res.status(503).json({
      ok: false,
      error: {
        code: 'AI_SERVICE_UNAVAILABLE',
        message: `Unable to reach AI inference service: ${err instanceof Error ? err.message : 'connection failed'}`,
      },
    } satisfies ApiResponse<never>);
  }
});

/**
 * POST /api/ai/visual-search
 * Sends uploaded image bytes to the FastAPI CLIP+FAISS inference service and enriches
 * matched crafts/products from PostgreSQL. Never returns fabricated predictions.
 */
aiRouter.post('/visual-search', async (req: Request, res: Response) => {
  const parsed = visualSearchRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'A valid JPEG, PNG, or WebP image is required for visual search.',
        details: parsed.error.flatten().fieldErrors,
      },
    } satisfies ApiResponse<never>);
    return;
  }

  const { imageBase64, mimeType, categoryHint, topK } = parsed.data;
  const rawBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  const imageBuffer = Buffer.from(rawBase64, 'base64');

  if (imageBuffer.length === 0 || imageBuffer.length > MAX_IMAGE_BYTES) {
    res.status(400).json({
      ok: false,
      error: {
        code: 'FILE_TOO_LARGE',
        message: 'Uploaded image must be between 1 byte and 5 MB.',
      },
    } satisfies ApiResponse<never>);
    return;
  }

  const aiApiKey = getAiServiceApiKey();
  if (!aiApiKey && process.env['NODE_ENV'] !== 'test') {
    res.status(503).json({
      ok: false,
      error: {
        code: 'AI_SERVICE_UNAVAILABLE',
        message: 'AI inference service authentication is not configured.',
      },
    } satisfies ApiResponse<never>);
    return;
  }

  const aiUrl = getAiServiceUrl();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45_000);

  let aiData: AiServicePredictResponse;
  try {
    const formData = new FormData();
    const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
    const blob = new Blob([imageBuffer], { type: mimeType });
    formData.append('file', blob, `query.${ext}`);
    formData.append('topK', String(topK));
    if (categoryHint) {
      formData.append('categoryHint', categoryHint);
    }

    const aiResp = await fetch(`${aiUrl}/predict`, {
      method: 'POST',
      ...(aiApiKey ? { headers: { 'X-Internal-API-Key': aiApiKey } } : {}),
      body: formData,
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (aiResp.status === 400) {
      const errBody = (await aiResp.json().catch(() => ({}))) as { detail?: string };
      res.status(400).json({
        ok: false,
        error: {
          code: 'INVALID_IMAGE',
          message: errBody.detail ?? 'Invalid or corrupted image file.',
        },
      } satisfies ApiResponse<never>);
      return;
    }

    if (!aiResp.ok) {
      const errBody = (await aiResp.json().catch(() => ({}))) as { detail?: string };
      res.status(503).json({
        ok: false,
        error: {
          code: 'AI_SERVICE_UNAVAILABLE',
          message: errBody.detail ?? `AI inference service unavailable (HTTP ${aiResp.status}).`,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    aiData = (await aiResp.json()) as AiServicePredictResponse;
  } catch (err) {
    clearTimeout(timeout);
    if (err instanceof Error && err.name === 'AbortError') {
      res.status(504).json({
        ok: false,
        error: {
          code: 'AI_SERVICE_TIMEOUT',
          message: 'AI visual inference service timed out. Please try again.',
        },
      } satisfies ApiResponse<never>);
      return;
    }
    res.status(503).json({
      ok: false,
      error: {
        code: 'AI_SERVICE_UNAVAILABLE',
        message: `AI inference service is unavailable: ${err instanceof Error ? err.message : 'connection failed'}`,
      },
    } satisfies ApiResponse<never>);
    return;
  }

  if (aiData.status === 'unsupported_or_inconclusive' || aiData.topMatches.length === 0) {
    res.json({
      ok: true,
      data: {
        status: 'unsupported_or_inconclusive',
        calibratedConfidence: aiData.calibratedConfidence,
        topMatches: [],
        matchedProducts: [],
        disclaimer:
          aiData.disclaimer ||
          'Visual similarity indicates stylistic match only. Authenticity requires artisan verification.',
        rejectionReason: aiData.rejectionReason ?? 'out_of_distribution',
      },
    } satisfies ApiResponse<VisualSearchResponse>);
    return;
  }

  // Enrich craft metadata and matched active/approved products from PostgreSQL
  let enrichedMatches: VisualSearchMatch[] = aiData.topMatches.map((m) => ({
    craftDefinitionId: m.craftDefinitionId,
    craftName: m.craftName,
    craftSlug: m.craftSlug,
    primaryDistrictName: m.primaryDistrictName,
    detectedTechniques: m.detectedTechniques,
    visualSimilarityScore: m.visualSimilarityScore,
  }));

  let matchedProducts: Product[] = [];
  try {
    const matchedSlugs = aiData.topMatches.map((m) => m.craftSlug);
    const dbCrafts = await db
      .select()
      .from(craftDefinitionsTable)
      .where(inArray(craftDefinitionsTable.slug, matchedSlugs));

    const craftBySlug = new Map(dbCrafts.map((c) => [c.slug, c]));
    enrichedMatches = aiData.topMatches.map((m) => {
      const dbCraft = craftBySlug.get(m.craftSlug);
      return {
        craftDefinitionId: dbCraft?.id ?? m.craftDefinitionId,
        craftName: dbCraft?.name ?? m.craftName,
        craftSlug: m.craftSlug,
        primaryDistrictName: m.primaryDistrictName,
        detectedTechniques:
          dbCraft && dbCraft.standardTechniques.length > 0
            ? dbCraft.standardTechniques.slice(0, 3)
            : m.detectedTechniques,
        visualSimilarityScore: m.visualSimilarityScore,
      };
    });

    const faissProductIds = (aiData.matchedProductScores ?? []).map((p) => p.productId);
    const craftIds = dbCrafts.map((c) => c.id);

    const visibilityFilter = and(
      eq(productsTable.status, 'active'),
      or(isNull(productsTable.artisanId), eq(artisanProfilesTable.approvalStatus, 'approved')),
    );

    let productRows: Array<{
      product: typeof productsTable.$inferSelect;
      artisanShopName: string | null;
      districtName: string | null;
    }> = [];

    if (faissProductIds.length > 0) {
      productRows = await db
        .select({
          product: productsTable,
          artisanShopName: artisanProfilesTable.shopName,
          districtName: districtsTable.name,
        })
        .from(productsTable)
        .leftJoin(artisanProfilesTable, eq(productsTable.artisanId, artisanProfilesTable.id))
        .leftJoin(districtsTable, eq(productsTable.districtId, districtsTable.id))
        .where(and(visibilityFilter, inArray(productsTable.id, faissProductIds)));
    }

    if (productRows.length === 0 && craftIds.length > 0) {
      productRows = await db
        .select({
          product: productsTable,
          artisanShopName: artisanProfilesTable.shopName,
          districtName: districtsTable.name,
        })
        .from(productsTable)
        .leftJoin(artisanProfilesTable, eq(productsTable.artisanId, artisanProfilesTable.id))
        .leftJoin(districtsTable, eq(productsTable.districtId, districtsTable.id))
        .where(and(visibilityFilter, inArray(productsTable.craftDefinitionId, craftIds)))
        .orderBy(desc(productsTable.createdAt))
        .limit(6);
    }

    const imagesMap = await fetchImagesForProducts(productRows.map((r) => r.product.id));
    matchedProducts = productRows.map((r) => mapDbRowToProduct(r, imagesMap));
  } catch (dbErr) {
    console.warn('[AI Visual Search DB Enrichment Warning]', (dbErr as Error).message);
  }

  res.json({
    ok: true,
    data: {
      status: 'similarity_match',
      calibratedConfidence: aiData.calibratedConfidence,
      topMatches: enrichedMatches,
      matchedProducts,
      disclaimer:
        aiData.disclaimer ||
        'Visual similarity indicates stylistic match only. Authenticity requires artisan verification.',
    },
  } satisfies ApiResponse<VisualSearchResponse>);
});

/**
 * POST /api/ai/sync-products
 * Indexes active/approved product primary images into the FastAPI FAISS product similarity index.
 * Protected: requires store_admin or platform_admin.
 */
aiRouter.post(
  '/sync-products',
  requireAuth,
  requireExactRole('platform_admin'),
  aiSyncRateLimit,
  async (_req: Request, res: Response) => {
    try {
      const rows = await db
        .select({ product: productsTable })
        .from(productsTable)
        .leftJoin(artisanProfilesTable, eq(productsTable.artisanId, artisanProfilesTable.id))
        .where(
          and(
            eq(productsTable.status, 'active'),
            or(isNull(productsTable.artisanId), eq(artisanProfilesTable.approvalStatus, 'approved')),
          ),
        );

      const imagesMap = await fetchImagesForProducts(rows.map((r) => r.product.id));
      const items = rows
        .map((r) => {
          const imgs = imagesMap.get(r.product.id) ?? [];
          const primary = imgs.find((i) => i.isPrimary) ?? imgs[0];
          return primary ? { productId: r.product.id, imageUrl: primary.url } : null;
        })
        .filter((x): x is { productId: string; imageUrl: string } => x !== null);

      const aiApiKey = getAiServiceApiKey();
      if (!aiApiKey && process.env['NODE_ENV'] !== 'test') {
        res.status(503).json({
          ok: false,
          error: {
            code: 'AI_SERVICE_UNAVAILABLE',
            message: 'AI inference service authentication is not configured.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      const aiUrl = getAiServiceUrl();
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 45_000);

      let resp: globalThis.Response;
      try {
        resp = await fetch(`${aiUrl}/index-products`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(aiApiKey ? { 'X-Internal-API-Key': aiApiKey } : {}),
          },
          body: JSON.stringify({ items }),
          signal: controller.signal,
        });
      } catch (fetchErr) {
        clearTimeout(timeout);
        if (fetchErr instanceof Error && fetchErr.name === 'AbortError') {
          res.status(504).json({
            ok: false,
            error: {
              code: 'AI_SERVICE_TIMEOUT',
              message: 'AI indexing service timed out. Please try again.',
            },
          } satisfies ApiResponse<never>);
          return;
        }
        res.status(503).json({
          ok: false,
          error: {
            code: 'AI_SERVICE_UNAVAILABLE',
            message: `Unable to reach AI indexing service: ${fetchErr instanceof Error ? fetchErr.message : 'connection failed'}`,
          },
        } satisfies ApiResponse<never>);
        return;
      }
      clearTimeout(timeout);

      if (!resp.ok) {
        res.status(503).json({
          ok: false,
          error: {
            code: 'AI_SERVICE_UNAVAILABLE',
            message: `AI indexing failed with status ${resp.status}.`,
          },
        } satisfies ApiResponse<never>);
        return;
      }

      const indexResult = (await resp.json()) as Record<string, unknown>;
      res.json({ ok: true, data: indexResult });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: {
          code: 'DATABASE_ERROR',
          message: err instanceof Error ? err.message : 'Failed to sync product embeddings.',
        },
      } satisfies ApiResponse<never>);
    }
  },
);
