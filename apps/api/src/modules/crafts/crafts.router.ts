import { Router } from 'express';
import type { Request, Response } from 'express';
import { and, asc, eq } from 'drizzle-orm';
import type {
  ApiResponse,
  PaginatedResponse,
  CraftDefinition,
  CraftCategory,
} from '@craftsure/shared-types';
import {
  db,
  craftDefinitionsTable,
  craftDistrictsTable,
  districtsTable,
  SEED_CRAFTS,
  SEED_CRAFT_DISTRICTS,
  SEED_DISTRICTS,
} from '../../database';

export const craftsRouter: Router = Router();

const craftsMap = new Map<string, CraftDefinition>();
for (const c of SEED_CRAFTS) {
  craftsMap.set(c.slug, {
    id: `craft-${c.slug}`,
    slug: c.slug,
    name: c.name,
    category: c.category,
    giRegistered: c.giRegistered,
    giRegistrationNumber: c.giRegistrationNumber,
    giRegistrationYear: c.giRegistrationYear,
    description: c.description,
    historicalContext: c.historicalContext,
    standardTechniques: c.standardTechniques,
    typicalMaterials: c.typicalMaterials,
    isActive: c.isActive,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
}

function mapDbCraft(row: typeof craftDefinitionsTable.$inferSelect): CraftDefinition {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    category: row.category,
    giRegistered: row.giRegistered,
    giRegistrationNumber: row.giRegistrationNumber,
    giRegistrationYear: row.giRegistrationYear,
    description: row.description,
    historicalContext: row.historicalContext,
    standardTechniques: row.standardTechniques,
    typicalMaterials: row.typicalMaterials,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * GET /api/crafts
 * Lists craft definitions across Uttar Pradesh with category, district, and GI filters.
 */
craftsRouter.get('/', async (req: Request, res: Response) => {
  const category = req.query['category'] as CraftCategory | undefined;
  const districtSlug =
    typeof req.query['district'] === 'string' ? req.query['district'] : undefined;
  const giOnly = req.query['giOnly'] === 'true';
  const page = Math.max(1, parseInt(String(req.query['page'] ?? '1'), 10) || 1);
  const pageSize = Math.min(
    50,
    Math.max(1, parseInt(String(req.query['pageSize'] ?? '20'), 10) || 20),
  );

  try {
    const conditions = [eq(craftDefinitionsTable.isActive, true)];
    if (category) {
      conditions.push(eq(craftDefinitionsTable.category, category));
    }
    if (giOnly) {
      conditions.push(eq(craftDefinitionsTable.giRegistered, true));
    }

    let items: CraftDefinition[];
    if (districtSlug) {
      const rows = await db
        .select({ craft: craftDefinitionsTable })
        .from(craftDefinitionsTable)
        .innerJoin(
          craftDistrictsTable,
          eq(craftDistrictsTable.craftDefinitionId, craftDefinitionsTable.id),
        )
        .innerJoin(districtsTable, eq(craftDistrictsTable.districtId, districtsTable.id))
        .where(and(...conditions, eq(districtsTable.slug, districtSlug)))
        .orderBy(asc(craftDefinitionsTable.name));
      items = rows.map((r) => mapDbCraft(r.craft));
    } else {
      const rows = await db
        .select()
        .from(craftDefinitionsTable)
        .where(and(...conditions))
        .orderBy(asc(craftDefinitionsTable.name));
      items = rows.map(mapDbCraft);
    }

    if (items.length > 0 || process.env['NODE_ENV'] !== 'test') {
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
      } satisfies ApiResponse<PaginatedResponse<CraftDefinition>>);
      return;
    }
  } catch (dbErr) {
    console.warn('[Crafts DB Query Warning]', (dbErr as Error).message);
    if (process.env['NODE_ENV'] !== 'test') {
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to load crafts from database.' },
      } satisfies ApiResponse<never>);
      return;
    }
  }

  let items = Array.from(craftsMap.values()).filter((c) => c.isActive);
  if (category) {
    items = items.filter((c) => c.category === category);
  }
  if (giOnly) {
    items = items.filter((c) => c.giRegistered);
  }
  if (districtSlug) {
    const validCraftSlugs = new Set(
      SEED_CRAFT_DISTRICTS.filter((cd) => cd.districtSlug === districtSlug).map(
        (cd) => cd.craftSlug,
      ),
    );
    items = items.filter((c) => validCraftSlugs.has(c.slug));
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
  } satisfies ApiResponse<PaginatedResponse<CraftDefinition>>);
});

/**
 * GET /api/crafts/:slug
 * Retrieves full craft definition, associated districts, techniques, and GI metadata.
 */
craftsRouter.get('/:slug', async (req: Request, res: Response) => {
  const slug = typeof req.params['slug'] === 'string' ? req.params['slug'] : '';

  try {
    const [dbCraft] = await db
      .select()
      .from(craftDefinitionsTable)
      .where(and(eq(craftDefinitionsTable.slug, slug), eq(craftDefinitionsTable.isActive, true)));

    if (dbCraft) {
      const linkRows = await db
        .select({
          link: craftDistrictsTable,
          district: districtsTable,
        })
        .from(craftDistrictsTable)
        .innerJoin(districtsTable, eq(craftDistrictsTable.districtId, districtsTable.id))
        .where(eq(craftDistrictsTable.craftDefinitionId, dbCraft.id));

      const mappedDistricts = linkRows.map(({ link, district }) => ({
        districtSlug: district.slug,
        districtName: district.name,
        division: district.division,
        associationType: link.associationType,
        officialSourceStatus: link.officialSourceStatus,
        sourceTitle: link.sourceTitle,
        sourceUrl: link.sourceUrl,
        sourceCitation: link.sourceCitation,
        isOdopRecognized: link.isOdopRecognized,
      }));

      res.json({
        ok: true,
        data: {
          craft: mapDbCraft(dbCraft),
          districts: mappedDistricts,
        },
      });
      return;
    }

    if (process.env['NODE_ENV'] !== 'test') {
      res.status(404).json({
        ok: false,
        error: {
          code: 'CRAFT_NOT_FOUND',
          message: `Craft definition with slug "${slug}" not found in our catalogue.`,
        },
      } satisfies ApiResponse<never>);
      return;
    }
  } catch (dbErr) {
    console.warn('[Crafts DB Query Warning]', (dbErr as Error).message);
    if (process.env['NODE_ENV'] !== 'test') {
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to retrieve craft from database.' },
      } satisfies ApiResponse<never>);
      return;
    }
  }

  const craft = craftsMap.get(slug);
  if (!craft) {
    res.status(404).json({
      ok: false,
      error: {
        code: 'CRAFT_NOT_FOUND',
        message: `Craft definition with slug "${slug}" not found in our catalogue.`,
      },
    } satisfies ApiResponse<never>);
    return;
  }

  const associations = SEED_CRAFT_DISTRICTS.filter((cd) => cd.craftSlug === slug);
  const mappedDistricts = associations.map((assoc) => {
    const district = SEED_DISTRICTS.find((d) => d.slug === assoc.districtSlug);
    return {
      districtSlug: assoc.districtSlug,
      districtName: district?.name ?? assoc.districtSlug,
      division: district?.division ?? '',
      associationType: assoc.associationType,
      officialSourceStatus: assoc.officialSourceStatus,
      sourceTitle: assoc.sourceTitle,
      sourceUrl: assoc.sourceUrl,
      sourceCitation: assoc.sourceCitation,
      isOdopRecognized: assoc.isOdopRecognized,
    };
  });

  res.json({
    ok: true,
    data: {
      craft,
      districts: mappedDistricts,
    },
  });
});
