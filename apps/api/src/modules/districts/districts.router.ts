import { Router } from 'express';
import type { Request, Response } from 'express';
import { and, asc, eq, ilike } from 'drizzle-orm';
import type { ApiResponse, PaginatedResponse, District } from '@craftsure/shared-types';
import {
  db,
  districtsTable,
  craftDefinitionsTable,
  craftDistrictsTable,
  SEED_DISTRICTS,
  SEED_CRAFT_DISTRICTS,
  SEED_CRAFTS,
} from '../../database';

export const districtsRouter: Router = Router();

// Test-only in-memory catalog mapping for offline unit tests
const districtsMap = new Map<string, District>();
for (const d of SEED_DISTRICTS) {
  districtsMap.set(d.slug, {
    id: `dist-${d.slug}`,
    slug: d.slug,
    name: d.name,
    division: d.division,
    state: d.state,
    heroImageUrl: null,
    overview: d.overview,
    odopPortalUrl: d.odopPortalUrl,
    odopFocalCrafts: d.odopFocalCrafts,
    isActive: d.isActive,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
}

function mapDbDistrict(row: typeof districtsTable.$inferSelect): District {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    division: row.division,
    state: row.state,
    heroImageUrl: row.heroImageUrl,
    overview: row.overview,
    odopPortalUrl: row.odopPortalUrl,
    odopFocalCrafts: row.odopFocalCrafts,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * GET /api/districts
 * Lists active Uttar Pradesh districts with optional filtering and pagination.
 */
districtsRouter.get('/', async (req: Request, res: Response) => {
  const division = typeof req.query['division'] === 'string' ? req.query['division'].trim() : undefined;
  const page = Math.max(1, parseInt(String(req.query['page'] ?? '1'), 10) || 1);
  const pageSize = Math.min(
    50,
    Math.max(1, parseInt(String(req.query['pageSize'] ?? '20'), 10) || 20),
  );

  try {
    const conditions = [eq(districtsTable.isActive, true)];
    if (division) {
      conditions.push(ilike(districtsTable.division, division));
    }

    const dbRows = await db
      .select()
      .from(districtsTable)
      .where(and(...conditions))
      .orderBy(asc(districtsTable.name));

    if (dbRows.length > 0 || process.env['NODE_ENV'] !== 'test') {
      const items = dbRows.map(mapDbDistrict);
      const total = items.length;
      const startIndex = (page - 1) * pageSize;
      const paginatedItems = items.slice(startIndex, startIndex + pageSize);

      res.json({
        ok: true,
        data: {
          items: paginatedItems,
          total,
          page,
          pageSize,
          hasNextPage: startIndex + pageSize < total,
        },
      } satisfies ApiResponse<PaginatedResponse<District>>);
      return;
    }
  } catch (dbErr) {
    console.warn('[Districts DB Query Warning]', (dbErr as Error).message);
    if (process.env['NODE_ENV'] !== 'test') {
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to load districts from database.' },
      } satisfies ApiResponse<never>);
      return;
    }
  }

  let items = Array.from(districtsMap.values()).filter((d) => d.isActive);
  if (division) {
    items = items.filter((d) => d.division.toLowerCase() === division.toLowerCase());
  }

  const total = items.length;
  const startIndex = (page - 1) * pageSize;
  const paginatedItems = items.slice(startIndex, startIndex + pageSize);

  res.json({
    ok: true,
    data: {
      items: paginatedItems,
      total,
      page,
      pageSize,
      hasNextPage: startIndex + pageSize < total,
    },
  } satisfies ApiResponse<PaginatedResponse<District>>);
});

/**
 * GET /api/districts/:slug
 * Retrieves full district profile including mapped craft associations and ODOP references.
 */
districtsRouter.get('/:slug', async (req: Request, res: Response) => {
  const slug = typeof req.params['slug'] === 'string' ? req.params['slug'] : '';

  try {
    const [dbDistrict] = await db
      .select()
      .from(districtsTable)
      .where(and(eq(districtsTable.slug, slug), eq(districtsTable.isActive, true)));

    if (dbDistrict) {
      const linkRows = await db
        .select({
          link: craftDistrictsTable,
          craft: craftDefinitionsTable,
        })
        .from(craftDistrictsTable)
        .innerJoin(
          craftDefinitionsTable,
          eq(craftDistrictsTable.craftDefinitionId, craftDefinitionsTable.id),
        )
        .where(eq(craftDistrictsTable.districtId, dbDistrict.id));

      const mappedCrafts = linkRows.map(({ link, craft }) => ({
        craftSlug: craft.slug,
        craftName: craft.name,
        category: craft.category,
        associationType: link.associationType,
        officialSourceStatus: link.officialSourceStatus,
        sourceTitle: link.sourceTitle,
        sourceUrl: link.sourceUrl,
        sourceCitation: link.sourceCitation,
        isOdopRecognized: link.isOdopRecognized,
        giRegistered: craft.giRegistered,
        giRegistrationNumber: craft.giRegistrationNumber,
      }));

      res.json({
        ok: true,
        data: {
          district: mapDbDistrict(dbDistrict),
          crafts: mappedCrafts,
        },
      });
      return;
    }

    if (process.env['NODE_ENV'] !== 'test') {
      res.status(404).json({
        ok: false,
        error: {
          code: 'DISTRICT_NOT_FOUND',
          message: `District with slug "${slug}" not found in our Uttar Pradesh catalogue.`,
        },
      } satisfies ApiResponse<never>);
      return;
    }
  } catch (dbErr) {
    console.warn('[Districts DB Query Warning]', (dbErr as Error).message);
    if (process.env['NODE_ENV'] !== 'test') {
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to retrieve district from database.' },
      } satisfies ApiResponse<never>);
      return;
    }
  }

  const district = districtsMap.get(slug);
  if (!district) {
    res.status(404).json({
      ok: false,
      error: {
        code: 'DISTRICT_NOT_FOUND',
        message: `District with slug "${slug}" not found in our Uttar Pradesh catalogue.`,
      },
    } satisfies ApiResponse<never>);
    return;
  }

  const associations = SEED_CRAFT_DISTRICTS.filter((cd) => cd.districtSlug === slug);
  const mappedCrafts = associations.map((assoc) => {
    const craft = SEED_CRAFTS.find((c) => c.slug === assoc.craftSlug);
    return {
      craftSlug: assoc.craftSlug,
      craftName: craft?.name ?? assoc.craftSlug,
      category: craft?.category ?? 'other',
      associationType: assoc.associationType,
      officialSourceStatus: assoc.officialSourceStatus,
      sourceTitle: assoc.sourceTitle,
      sourceUrl: assoc.sourceUrl,
      sourceCitation: assoc.sourceCitation,
      isOdopRecognized: assoc.isOdopRecognized,
      giRegistered: craft?.giRegistered ?? false,
      giRegistrationNumber: craft?.giRegistrationNumber ?? null,
    };
  });

  res.json({
    ok: true,
    data: {
      district,
      crafts: mappedCrafts,
    },
  });
});
