import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { createHash, randomUUID } from 'crypto';
import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNull,
  lte,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import type {
  ApiResponse,
  PaginatedResponse,
  Product,
  ProductImage,
} from '@craftsure/shared-types';
import { requireAuth } from '../../middleware/authenticate';
import { requireExactRole } from '../../middleware/requireRole';
import { createUserRateLimiter } from '../../middleware/rateLimit';
import { supabaseStorageClient, PRODUCT_IMAGES_BUCKET } from '../../lib/supabase';
import {
  db,
  productsTable,
  productImagesTable,
  artisanProfilesTable,
  districtsTable,
  craftDefinitionsTable,
  craftDistrictsTable,
  adminAuditLogsTable,
  provenanceCertificatesTable,
} from '../../database';

export const productsRouter: Router = Router();

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isValidUuid = (id: string): boolean => UUID_REGEX.test(id);

const productQuerySchema = z.object({
  district: z.string().trim().min(1).max(100).optional(),
  category: z
    .enum([
      'textiles_handloom',
      'metal_glass',
      'woodwork',
      'pottery_ceramics',
      'natural_fibre',
      'stone_inlay',
      'leather_craft',
      'other',
    ])
    .optional(),
  craft: z.string().trim().min(1).max(100).optional(),
  q: z.string().trim().max(200).optional(),
  giCertifiedOnly: z.enum(['true', 'false']).optional(),
  minPricePaise: z.coerce.number().int().nonnegative().optional(),
  maxPricePaise: z.coerce.number().int().nonnegative().optional(),
  sort: z.enum(['latest', 'price_asc', 'price_desc']).default('latest'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

// In-memory catalog of initial authentic demonstration products across UP districts
export const DEMO_PRODUCTS: Product[] = [
  {
    id: 'prod-chikankari-kurta-01',
    artisanId: 'artisan-lucknow-01',
    artisanShopName: 'Awadh Heritage Crafts',
    craftDefinitionId: 'craft-lucknow-chikankari',
    districtId: 'dist-lucknow',
    title: 'Hand-embroidered Mulmul Chikankari Kurta',
    description:
      'Pure mulmul cotton kurta hand-embroidered with traditional Shadow Work (Bakhiya), Murri, and Jaali openwork by master artisans in Lucknow.',
    category: 'textiles_handloom',
    craftType: 'chikankari',
    techniques: ['Shadow Work (Bakhiya)', 'Murri', 'Jaali'],
    materials: ['Pure Mulmul Cotton', 'Cotton Thread'],
    fabric: 'Pure Mulmul Cotton',
    originCluster: 'Old Chowk Artisan Cluster',
    originDistrict: 'Lucknow',
    isGiCraftItem: true,
    sourceOrganization: 'UP State Handloom & Handicrafts Corp',
    licenseType: 'artisan_consented',
    attributionText: 'Crafted by Awadh Heritage Crafts Co-op',
    priceInPaise: 285000, // ₹2,850
    stockCount: 8,
    status: 'active',
    tags: ['chikankari', 'lucknow', 'handmade', 'cotton', 'summer'],
    images: [
      {
        id: 'img-chikan-01',
        productId: 'prod-chikankari-kurta-01',
        url: '/images/products/chikankari-kurta.jpg',
        altText: 'Fine white shadow work embroidery on soft mulmul cotton kurta',
        isPrimary: true,
        displayOrder: 0,
        mediaRightsHolder: 'CraftSure Verified Co-op',
        licenseType: 'artisan_uploaded',
      },
    ],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'prod-banarasi-saree-01',
    artisanId: 'artisan-varanasi-01',
    artisanShopName: 'Kashi Bunkar Sahkari Samiti',
    craftDefinitionId: 'craft-banarasi-silk',
    districtId: 'dist-varanasi',
    title: 'Katan Silk Kadwa Weave Banarasi Saree',
    description:
      'Hand-loomed pure Katan silk saree woven with Kadwa floral jaal technique and tested pure metallic zari borders.',
    category: 'textiles_handloom',
    craftType: 'banarasi_silk',
    techniques: ['Kadwa Weaving', 'Kalga Zari Borders'],
    materials: ['Pure Katan Silk', 'Tested Metallic Zari'],
    fabric: 'Pure Katan Silk',
    originCluster: 'Madanpura Weavers Colony',
    originDistrict: 'Varanasi',
    isGiCraftItem: true,
    sourceOrganization: 'Banaras Bunkar Samiti',
    licenseType: 'artisan_consented',
    attributionText: 'Master Weaver Ramzan Ali',
    priceInPaise: 1850000, // ₹18,500
    stockCount: 3,
    status: 'active',
    tags: ['banarasi', 'silk', 'saree', 'zari', 'varanasi', 'wedding'],
    images: [
      {
        id: 'img-banarasi-01',
        productId: 'prod-banarasi-saree-01',
        url: '/images/products/banarasi-saree.jpg',
        altText: 'Deep crimson Banarasi silk saree with intricate golden zari motifs',
        isPrimary: true,
        displayOrder: 0,
        mediaRightsHolder: 'Kashi Bunkar Sahkari Samiti',
        licenseType: 'artisan_uploaded',
      },
    ],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'prod-moradabad-brass-vase-01',
    artisanId: 'artisan-moradabad-01',
    artisanShopName: 'Peetal Kala Udyog',
    craftDefinitionId: 'craft-moradabad-brassware',
    districtId: 'dist-moradabad',
    title: 'Hand-engraved Naqqaashi Brass Floral Urn',
    description:
      'Sand-cast solid brass decorative urn with intricate Naqqaashi hand-chasing and antique lacquer patina finish.',
    category: 'metal_glass',
    craftType: 'moradabad_brassware',
    techniques: ['Sand Casting', 'Naqqaashi (Hand Chasing)', 'Antique Patina'],
    materials: ['Solid Brass (Copper-Zinc Alloy)', 'Natural Lacquer'],
    originCluster: 'Prince Road Metal Craft Cluster',
    originDistrict: 'Moradabad',
    isGiCraftItem: true,
    sourceOrganization: 'Moradabad Handicrafts Exporters Association',
    licenseType: 'artisan_consented',
    attributionText: 'Peetal Kala Udyog Workshop',
    priceInPaise: 345000, // ₹3,450
    stockCount: 12,
    status: 'active',
    tags: ['brass', 'metalcraft', 'moradabad', 'urn', 'home-decor'],
    images: [
      {
        id: 'img-brass-01',
        productId: 'prod-moradabad-brass-vase-01',
        url: '/images/products/moradabad-brass-urn.jpg',
        altText: 'Antique finish engraved brass urn with intricate floral scrollwork',
        isPrimary: true,
        displayOrder: 0,
        mediaRightsHolder: 'Peetal Kala Udyog',
        licenseType: 'artisan_uploaded',
      },
    ],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'prod-gorakhpur-terracotta-elephant-01',
    artisanId: 'artisan-gorakhpur-01',
    artisanShopName: 'Bhathat Mitti Kala Kendra',
    craftDefinitionId: 'craft-gorakhpur-terracotta',
    districtId: 'dist-gorakhpur',
    title: 'Ceremonial Terracotta Elephant Statue',
    description:
      'Traditional hand-modeled natural clay ceremonial elephant figurine featuring delicate clay filigree bells and unglazed natural red terracotta finish.',
    category: 'pottery_ceramics',
    craftType: 'gorakhpur_terracotta',
    techniques: ['Hand Modeling without Mold', 'Clay Filigree Strips', 'Wood Firing'],
    materials: ['Natural Alluvial Clay', 'Wood Ash'],
    originCluster: 'Aurangabad Terracotta Cluster',
    originDistrict: 'Gorakhpur',
    isGiCraftItem: true,
    sourceOrganization: 'Gorakhpur Terracotta Vikas Samiti',
    licenseType: 'artisan_consented',
    attributionText: 'Master Potter Sugreev Prajapati',
    priceInPaise: 165000, // ₹1,650
    stockCount: 15,
    status: 'active',
    tags: ['terracotta', 'gorakhpur', 'clay', 'elephant', 'pottery', 'sculpture'],
    images: [
      {
        id: 'img-terracotta-01',
        productId: 'prod-gorakhpur-terracotta-elephant-01',
        url: '/images/products/terracotta-elephant.jpg',
        altText: 'Natural red earthen terracotta elephant adorned with ornate clay bells',
        isPrimary: true,
        displayOrder: 0,
        mediaRightsHolder: 'Bhathat Mitti Kala Kendra',
        licenseType: 'artisan_uploaded',
      },
    ],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'prod-saharanpur-wood-screen-01',
    artisanId: 'artisan-saharanpur-01',
    artisanShopName: 'Sheesham Art Guild',
    craftDefinitionId: 'craft-saharanpur-wood-carving',
    districtId: 'dist-saharanpur',
    title: 'Carved Sheesham Wood Jali Partition Screen',
    description:
      'Hand-carved 3-panel folding screen in solid Indian Rosewood (Sheesham) featuring geometric lattice jali work and beeswax polish.',
    category: 'woodwork',
    craftType: 'saharanpur_wood_carving',
    techniques: ['Lattice Cutwork (Jali)', 'Deep Floral Chiseling', 'Beeswax Buffing'],
    materials: ['Seasoned Indian Rosewood (Sheesham)', 'Beeswax Polish'],
    originCluster: 'Railway Road Woodcraft Cluster',
    originDistrict: 'Saharanpur',
    isGiCraftItem: true,
    sourceOrganization: 'Saharanpur Wood Carving Association',
    licenseType: 'artisan_consented',
    attributionText: 'Sheesham Art Guild Artisans',
    priceInPaise: 950000, // ₹9,500
    stockCount: 4,
    status: 'active',
    tags: ['woodwork', 'saharanpur', 'sheesham', 'jali', 'partition', 'furniture'],
    images: [
      {
        id: 'img-screen-01',
        productId: 'prod-saharanpur-wood-screen-01',
        url: '/images/products/saharanpur-screen.jpg',
        altText: 'Intricate floral lattice cutwork in polished dark Sheesham wood screen',
        isPrimary: true,
        displayOrder: 0,
        mediaRightsHolder: 'Sheesham Art Guild',
        licenseType: 'artisan_uploaded',
      },
    ],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

export type DbProductJoinedRow = {
  product: typeof productsTable.$inferSelect;
  artisanShopName: string | null;
  districtName: string | null;
};

export function mapDbRowToProduct(
  row: DbProductJoinedRow,
  imagesByProductId: Map<string, ProductImage[]>,
): Product {
  const p = row.product;
  return {
    id: p.id,
    artisanId: p.artisanId ?? '',
    artisanShopName:
      row.artisanShopName ?? p.sourceOrganization ?? 'CraftSure Reference Catalogue',
    craftDefinitionId: p.craftDefinitionId ?? undefined,
    districtId: p.districtId ?? undefined,
    title: p.title,
    description: p.description,
    category: p.category ?? undefined,
    craftType: p.craftType,
    techniques: p.techniques,
    materials: p.materials,
    fabric: p.fabric ?? undefined,
    originCluster: p.originCluster ?? undefined,
    originDistrict: p.originDistrict ?? row.districtName ?? undefined,
    isGiCraftItem: p.isGiCraftItem,
    sourceOrganization: p.sourceOrganization,
    licenseType: p.licenseType,
    attributionText: p.attributionText,
    priceInPaise: p.priceInPaise,
    stockCount: p.stockCount,
    images: imagesByProductId.get(p.id) ?? [],
    status: p.status,
    tags: p.tags,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

export async function fetchImagesForProducts(
  productIds: string[],
): Promise<Map<string, ProductImage[]>> {
  const map = new Map<string, ProductImage[]>();
  if (productIds.length === 0) return map;

  const rows = await db
    .select()
    .from(productImagesTable)
    .where(inArray(productImagesTable.productId, productIds))
    .orderBy(asc(productImagesTable.displayOrder));

  for (const img of rows) {
    const existing = map.get(img.productId) ?? [];
    existing.push({
      id: img.id,
      productId: img.productId,
      url: img.url,
      thumbnailUrl: img.thumbnailUrl,
      altText: img.altText,
      isPrimary: img.isPrimary,
      displayOrder: img.displayOrder,
      mediaRightsHolder: img.mediaRightsHolder ?? undefined,
      licenseType: img.licenseType,
      sha256Hash: img.sha256Hash ?? undefined,
    });
    map.set(img.productId, existing);
  }
  return map;
}

/**
 * GET /api/products
 * Multi-facet filtering by district, category, craft, text search, GI status, and price range.
 * Reads strictly from PostgreSQL in normal runtime; falls back to DEMO_PRODUCTS only in test mode when DB is empty/offline.
 */
productsRouter.get('/', async (req: Request, res: Response) => {
  const parsed = productQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid product query parameters.',
        details: parsed.error.flatten().fieldErrors,
      },
    } satisfies ApiResponse<never>);
    return;
  }

  const {
    district,
    category,
    craft,
    q,
    giCertifiedOnly,
    minPricePaise,
    maxPricePaise,
    sort,
    page,
    pageSize,
  } = parsed.data;

  try {
    const conditions = [
      eq(productsTable.status, 'active'),
      ne(productsTable.ownerType, 'store'),
      or(isNull(productsTable.artisanId), eq(artisanProfilesTable.approvalStatus, 'approved')),
    ];

    if (category) {
      conditions.push(eq(productsTable.category, category));
    }
    if (district) {
      conditions.push(
        or(
          ilike(districtsTable.slug, district),
          ilike(productsTable.originDistrict, district),
        ),
      );
    }
    if (craft) {
      const normalizedCraftUnderscore = craft.replace(/-/g, '_');
      conditions.push(
        or(
          ilike(craftDefinitionsTable.slug, craft),
          ilike(productsTable.craftType, craft),
          ilike(productsTable.craftType, normalizedCraftUnderscore),
        ),
      );
    }
    if (q) {
      const pattern = `%${q}%`;
      conditions.push(or(ilike(productsTable.title, pattern), ilike(productsTable.description, pattern)));
    }
    if (giCertifiedOnly === 'true') {
      conditions.push(eq(productsTable.isGiCraftItem, true));
    }
    if (minPricePaise !== undefined) {
      conditions.push(gte(productsTable.priceInPaise, minPricePaise));
    }
    if (maxPricePaise !== undefined) {
      conditions.push(lte(productsTable.priceInPaise, maxPricePaise));
    }

    const whereClause = and(...conditions);
    const orderByClause =
      sort === 'price_asc'
        ? asc(productsTable.priceInPaise)
        : sort === 'price_desc'
          ? desc(productsTable.priceInPaise)
          : desc(productsTable.createdAt);

    const offset = (page - 1) * pageSize;

    const countRows = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(productsTable)
      .leftJoin(artisanProfilesTable, eq(productsTable.artisanId, artisanProfilesTable.id))
      .leftJoin(districtsTable, eq(productsTable.districtId, districtsTable.id))
      .leftJoin(craftDefinitionsTable, eq(productsTable.craftDefinitionId, craftDefinitionsTable.id))
      .where(whereClause);

    const total = countRows[0]?.count ?? 0;

    if (total > 0) {
      const rows = await db
        .select({
          product: productsTable,
          artisanShopName: artisanProfilesTable.shopName,
          districtName: districtsTable.name,
        })
        .from(productsTable)
        .leftJoin(artisanProfilesTable, eq(productsTable.artisanId, artisanProfilesTable.id))
        .leftJoin(districtsTable, eq(productsTable.districtId, districtsTable.id))
        .leftJoin(craftDefinitionsTable, eq(productsTable.craftDefinitionId, craftDefinitionsTable.id))
        .where(whereClause)
        .orderBy(orderByClause)
        .limit(pageSize)
        .offset(offset);

      const imagesMap = await fetchImagesForProducts(rows.map((r) => r.product.id));
      const items = rows.map((r) => mapDbRowToProduct(r, imagesMap));

      res.json({
        ok: true,
        data: {
          items,
          total,
          page,
          pageSize,
          hasNextPage: offset + pageSize < total,
        },
      } satisfies ApiResponse<PaginatedResponse<Product>>);
      return;
    }

    if (process.env['NODE_ENV'] !== 'test') {
      res.json({
        ok: true,
        data: {
          items: [],
          total: 0,
          page,
          pageSize,
          hasNextPage: false,
        },
      } satisfies ApiResponse<PaginatedResponse<Product>>);
      return;
    }
  } catch (dbErr) {
    console.warn('[Products DB Query Warning]', (dbErr as Error).message);
    if (process.env['NODE_ENV'] !== 'test') {
      res.status(500).json({
        ok: false,
        error: {
          code: 'DATABASE_ERROR',
          message: 'Failed to load products from the database.',
        },
      } satisfies ApiResponse<never>);
      return;
    }
  }

  // Test-only in-memory fallback when database is empty or offline
  let items = DEMO_PRODUCTS.filter((p) => p.status === 'active');

  if (district) {
    items = items.filter(
      (p) =>
        p.originDistrict?.toLowerCase() === district.toLowerCase() ||
        p.districtId === `dist-${district.toLowerCase()}`,
    );
  }
  if (category) {
    items = items.filter((p) => p.category === category);
  }
  if (craft) {
    items = items.filter(
      (p) =>
        p.craftType.toLowerCase() === craft.toLowerCase() ||
        p.craftDefinitionId?.includes(craft.toLowerCase()),
    );
  }
  if (q) {
    const queryLower = q.toLowerCase();
    items = items.filter(
      (p) =>
        p.title.toLowerCase().includes(queryLower) ||
        p.description.toLowerCase().includes(queryLower),
    );
  }
  if (giCertifiedOnly === 'true') {
    items = items.filter((p) => p.isGiCraftItem);
  }
  if (minPricePaise !== undefined) {
    items = items.filter((p) => p.priceInPaise >= minPricePaise);
  }
  if (maxPricePaise !== undefined) {
    items = items.filter((p) => p.priceInPaise <= maxPricePaise);
  }

  if (sort === 'price_asc') {
    items.sort((a, b) => a.priceInPaise - b.priceInPaise);
  } else if (sort === 'price_desc') {
    items.sort((a, b) => b.priceInPaise - a.priceInPaise);
  } else {
    items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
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
  } satisfies ApiResponse<PaginatedResponse<Product>>);
});

const craftCategoryValues = [
  'textiles_handloom',
  'metal_glass',
  'woodwork',
  'pottery_ceramics',
  'natural_fibre',
  'stone_inlay',
  'leather_craft',
  'other',
] as const;

const artisanProductCreateSchema = z.object({
  title: z.string().trim().min(3, 'Title must be at least 3 characters.').max(200),
  description: z.string().trim().min(10, 'Description must be at least 10 characters.').max(4000),
  category: z.enum(craftCategoryValues),
  craftDefinitionId: z.string().uuid().optional(),
  craftSlug: z.string().trim().min(1).max(100).optional(),
  craftType: z.string().trim().min(2).max(100).optional(),
  districtId: z.string().uuid().optional(),
  districtSlug: z.string().trim().min(1).max(100).optional(),
  techniques: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
  materials: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
  fabric: z.string().trim().max(120).optional(),
  originCluster: z.string().trim().max(120).optional(),
  priceInPaise: z.number().int().min(100, 'Price must be at least ₹1 (100 paise).').max(100_000_000),
  stockCount: z.number().int().min(0, 'Stock count cannot be negative.').max(100_000),
  tags: z.array(z.string().trim().min(1).max(50)).max(20).default([]),
});

const artisanProductUpdateSchema = artisanProductCreateSchema.partial().refine(
  (data) => Object.keys(data).length > 0,
  { message: 'At least one field must be provided for update.' },
);

async function resolveApprovedArtisan(userId: string) {
  const rows = await db
    .select()
    .from(artisanProfilesTable)
    .where(eq(artisanProfilesTable.userId, userId));
  const profile = rows[0];
  if (!profile || profile.approvalStatus !== 'approved') {
    return null;
  }
  return profile;
}

async function resolveCraftDefinition(craftDefinitionId?: string, craftSlug?: string) {
  if (craftDefinitionId) {
    const [row] = await db
      .select()
      .from(craftDefinitionsTable)
      .where(eq(craftDefinitionsTable.id, craftDefinitionId));
    return row ?? null;
  }
  if (craftSlug) {
    const [row] = await db
      .select()
      .from(craftDefinitionsTable)
      .where(eq(craftDefinitionsTable.slug, craftSlug));
    return row ?? null;
  }
  return null;
}

async function resolveDistrict(districtId?: string, districtSlug?: string) {
  if (districtId) {
    const [row] = await db
      .select()
      .from(districtsTable)
      .where(eq(districtsTable.id, districtId));
    return row ?? null;
  }
  if (districtSlug) {
    const [row] = await db
      .select()
      .from(districtsTable)
      .where(eq(districtsTable.slug, districtSlug));
    return row ?? null;
  }
  return null;
}

export async function fetchLatestProductModerationNotes(
  productIds: string[],
): Promise<Map<string, { action: string; reason: string | null; timestamp: string }>> {
  const notesMap = new Map<string, { action: string; reason: string | null; timestamp: string }>();
  if (productIds.length === 0) return notesMap;

  const logs = await db
    .select()
    .from(adminAuditLogsTable)
    .where(
      and(
        eq(adminAuditLogsTable.targetEntity, 'product'),
        inArray(adminAuditLogsTable.targetId, productIds),
      ),
    )
    .orderBy(desc(adminAuditLogsTable.createdAt));

  for (const log of logs) {
    if (!notesMap.has(log.targetId)) {
      let parsedState: { reason?: string | null } = {};
      if (typeof log.newState === 'string') {
        try {
          parsedState = JSON.parse(log.newState) as { reason?: string | null };
        } catch {
          parsedState = {};
        }
      }
      notesMap.set(log.targetId, {
        action: log.action,
        reason: typeof parsedState.reason === 'string' ? parsedState.reason : null,
        timestamp: log.createdAt.toISOString(),
      });
    }
  }
  return notesMap;
}

/**
 * GET /api/products/mine
 * Lists all products owned by the authenticated approved artisan (including draft/pending/rejected).
 */
export const productCreateRateLimit = createUserRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
  message: 'Too many product creation attempts. Please wait a few minutes before trying again.',
});

export const productUpdateRateLimit = createUserRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 40,
  message: 'Too many product update attempts. Please wait a few minutes before trying again.',
});

productsRouter.get(
  '/mine',
  requireAuth,
  requireExactRole('artisan'),
  async (req: Request, res: Response) => {
    const authUser = req.user;
    if (!authUser) {
      res.status(401).json({
        ok: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required.' },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const artisanProfile = await resolveApprovedArtisan(authUser.id);
      if (!artisanProfile) {
        res.status(403).json({
          ok: false,
          error: {
            code: 'FORBIDDEN',
            message: 'An approved artisan workshop profile is required to manage products.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      const rows = await db
        .select({
          product: productsTable,
          artisanShopName: artisanProfilesTable.shopName,
          districtName: districtsTable.name,
        })
        .from(productsTable)
        .leftJoin(artisanProfilesTable, eq(productsTable.artisanId, artisanProfilesTable.id))
        .leftJoin(districtsTable, eq(productsTable.districtId, districtsTable.id))
        .where(eq(productsTable.artisanId, artisanProfile.id))
        .orderBy(desc(productsTable.updatedAt));

      const productIds = rows.map((r) => r.product.id);
      const [imagesMap, notesMap] = await Promise.all([
        fetchImagesForProducts(productIds),
        fetchLatestProductModerationNotes(productIds),
      ]);

      const items = rows.map((r) => {
        const mapped = mapDbRowToProduct(r, imagesMap);
        const note = notesMap.get(r.product.id);
        return {
          ...mapped,
          moderationNote: note?.reason ?? null,
          lastModerationAction: note?.action ?? null,
          lastModeratedAt: note?.timestamp ?? null,
        };
      });

      res.json({
        ok: true,
        data: items,
      });
    } catch (err) {
      console.error('[Artisan Products List Error]', (err as Error).message);
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to load your artisan products.' },
      } satisfies ApiResponse<never>);
    }
  },
);

/**
 * POST /api/products
 * Creates a new product for the authenticated approved artisan.
 * Always enters 'draft' (pending admin moderation) and never publishes automatically.
 */
productsRouter.post(
  '/',
  requireAuth,
  requireExactRole('artisan'),
  productCreateRateLimit,
  async (req: Request, res: Response) => {
    const authUser = req.user;
    if (!authUser) {
      res.status(401).json({
        ok: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required.' },
      } satisfies ApiResponse<never>);
      return;
    }

    const parsed = artisanProductCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid product payload.',
          details: parsed.error.flatten().fieldErrors,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const artisanProfile = await resolveApprovedArtisan(authUser.id);
      if (!artisanProfile) {
        res.status(403).json({
          ok: false,
          error: {
            code: 'FORBIDDEN',
            message: 'An approved artisan workshop profile is required to create products.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      const data = parsed.data;
      const [resolvedCraft, resolvedDistrict] = await Promise.all([
        resolveCraftDefinition(data.craftDefinitionId, data.craftSlug),
        resolveDistrict(data.districtId, data.districtSlug),
      ]);

      if ((data.craftDefinitionId || data.craftSlug) && !resolvedCraft) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_CRAFT', message: 'Selected craft definition was not found.' },
        } satisfies ApiResponse<never>);
        return;
      }
      if ((data.districtId || data.districtSlug) && !resolvedDistrict) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_DISTRICT', message: 'Selected district was not found.' },
        } satisfies ApiResponse<never>);
        return;
      }

      const effectiveCraftType = data.craftType ?? resolvedCraft?.slug ?? data.category;
      const effectiveDistrictId = resolvedDistrict?.id ?? artisanProfile.districtId ?? null;
      const effectiveOriginDistrict = resolvedDistrict?.name ?? artisanProfile.locationCity;
      const isGiEligible =
        artisanProfile.giAuthorizationStatus === 'gi_authorized_user' &&
        Boolean(resolvedCraft?.giRegistered);

      const newId = randomUUID();
      const [inserted] = await db
        .insert(productsTable)
        .values({
          id: newId,
          artisanId: artisanProfile.id,
          craftDefinitionId: resolvedCraft?.id ?? null,
          districtId: effectiveDistrictId,
          title: data.title,
          description: data.description,
          category: data.category,
          craftType: effectiveCraftType,
          techniques: data.techniques,
          materials: data.materials,
          fabric: data.fabric ?? null,
          originCluster: data.originCluster ?? artisanProfile.clusterOrVillage ?? null,
          originDistrict: effectiveOriginDistrict,
          isGiCraftItem: isGiEligible,
          sourceOrganization: artisanProfile.shopName,
          licenseType: 'artisan_commercial',
          attributionText: `Crafted by ${artisanProfile.shopName}`,
          priceInPaise: data.priceInPaise,
          stockCount: data.stockCount,
          status: 'draft',
          tags: data.tags,
        })
        .returning();

      if (!inserted) {
        throw new Error('Insert returned no row.');
      }

      const product = mapDbRowToProduct(
        {
          product: inserted,
          artisanShopName: artisanProfile.shopName,
          districtName: resolvedDistrict?.name ?? null,
        },
        new Map(),
      );

      res.status(201).json({
        ok: true,
        data: product,
      } satisfies ApiResponse<Product>);
    } catch (err) {
      console.error('[Artisan Product Create Error]', (err as Error).message);
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to create product in database.' },
      } satisfies ApiResponse<never>);
    }
  },
);

/**
 * PATCH /api/products/:id
 * Updates an artisan's own product. Enforces strict server-side ownership.
 * Material edits reset status to 'draft' for admin moderation.
 */
productsRouter.patch(
  '/:id',
  requireAuth,
  requireExactRole('artisan'),
  productUpdateRateLimit,
  async (req: Request, res: Response) => {
    const authUser = req.user;
    if (!authUser) {
      res.status(401).json({
        ok: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required.' },
      } satisfies ApiResponse<never>);
      return;
    }

    const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
    if (!isValidUuid(id)) {
      res.status(400).json({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid product ID.' },
      } satisfies ApiResponse<never>);
      return;
    }

    const parsed = artisanProductUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid product update payload.',
          details: parsed.error.flatten().fieldErrors,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const artisanProfile = await resolveApprovedArtisan(authUser.id);
      if (!artisanProfile) {
        res.status(403).json({
          ok: false,
          error: {
            code: 'FORBIDDEN',
            message: 'An approved artisan workshop profile is required to update products.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      const existingRows = await db
        .select()
        .from(productsTable)
        .where(eq(productsTable.id, id));
      const existing = existingRows[0];

      if (!existing) {
        res.status(404).json({
          ok: false,
          error: { code: 'PRODUCT_NOT_FOUND', message: `Product with id "${id}" was not found.` },
        } satisfies ApiResponse<never>);
        return;
      }

      if (!existing.artisanId || existing.artisanId !== artisanProfile.id) {
        res.status(403).json({
          ok: false,
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission to modify another artisan’s product.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      const data = parsed.data;
      const [resolvedCraft, resolvedDistrict] = await Promise.all([
        data.craftDefinitionId || data.craftSlug
          ? resolveCraftDefinition(data.craftDefinitionId, data.craftSlug)
          : Promise.resolve(null),
        data.districtId || data.districtSlug
          ? resolveDistrict(data.districtId, data.districtSlug)
          : Promise.resolve(null),
      ]);

      if ((data.craftDefinitionId || data.craftSlug) && !resolvedCraft) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_CRAFT', message: 'Selected craft definition was not found.' },
        } satisfies ApiResponse<never>);
        return;
      }
      if ((data.districtId || data.districtSlug) && !resolvedDistrict) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_DISTRICT', message: 'Selected district was not found.' },
        } satisfies ApiResponse<never>);
        return;
      }

      const isMaterialEdit =
        data.title !== undefined ||
        data.description !== undefined ||
        data.category !== undefined ||
        data.craftDefinitionId !== undefined ||
        data.craftSlug !== undefined ||
        data.craftType !== undefined ||
        data.districtId !== undefined ||
        data.districtSlug !== undefined ||
        data.techniques !== undefined ||
        data.materials !== undefined ||
        data.fabric !== undefined ||
        data.originCluster !== undefined ||
        data.priceInPaise !== undefined ||
        data.tags !== undefined;

      const nextStockCount = data.stockCount ?? existing.stockCount;
      let nextStatus = existing.status;
      if (isMaterialEdit) {
        nextStatus = 'draft';
      } else if (existing.status === 'active' || existing.status === 'out_of_stock') {
        nextStatus = nextStockCount > 0 ? 'active' : 'out_of_stock';
      }

      const effectiveCraftId = resolvedCraft ? resolvedCraft.id : existing.craftDefinitionId;
      let effectiveGi = existing.isGiCraftItem;
      if (resolvedCraft) {
        effectiveGi =
          artisanProfile.giAuthorizationStatus === 'gi_authorized_user' &&
          resolvedCraft.giRegistered;
      }

      const [updated] = await db
        .update(productsTable)
        .set({
          title: data.title ?? existing.title,
          description: data.description ?? existing.description,
          category: data.category ?? existing.category,
          craftDefinitionId: effectiveCraftId,
          craftType: data.craftType ?? resolvedCraft?.slug ?? existing.craftType,
          districtId: resolvedDistrict ? resolvedDistrict.id : existing.districtId,
          originDistrict: resolvedDistrict ? resolvedDistrict.name : existing.originDistrict,
          techniques: data.techniques ?? existing.techniques,
          materials: data.materials ?? existing.materials,
          fabric: data.fabric !== undefined ? data.fabric : existing.fabric,
          originCluster:
            data.originCluster !== undefined ? data.originCluster : existing.originCluster,
          priceInPaise: data.priceInPaise ?? existing.priceInPaise,
          stockCount: nextStockCount,
          tags: data.tags ?? existing.tags,
          isGiCraftItem: effectiveGi,
          status: nextStatus,
          updatedAt: new Date(),
        })
        .where(and(eq(productsTable.id, id), eq(productsTable.artisanId, artisanProfile.id)))
        .returning();

      if (!updated) {
        throw new Error('Product update returned no row.');
      }

      const imagesMap = await fetchImagesForProducts([updated.id]);
      const product = mapDbRowToProduct(
        {
          product: updated,
          artisanShopName: artisanProfile.shopName,
          districtName: resolvedDistrict?.name ?? updated.originDistrict ?? null,
        },
        imagesMap,
      );

      res.json({
        ok: true,
        data: product,
      } satisfies ApiResponse<Product>);
    } catch (err) {
      console.error('[Artisan Product Update Error]', (err as Error).message);
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to update product in database.' },
      } satisfies ApiResponse<never>);
    }
  },
);

const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_IMAGES_PER_PRODUCT = 6;

const uploadProductImageSchema = z.object({
  fileName: z.string().trim().min(1).max(160).optional(),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  dataBase64: z.string().min(16, 'Image payload is required.'),
  altText: z.string().trim().max(250).default(''),
  isPrimary: z.boolean().optional(),
  replaceImageId: z.string().uuid().optional(),
});

const reorderImagesSchema = z.object({
  imageIds: z.array(z.string().uuid()).min(1).max(MAX_IMAGES_PER_PRODUCT),
  primaryImageId: z.string().uuid().optional(),
});

function detectImageMimeFromBuffer(buf: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function getExtensionForMime(mime: 'image/jpeg' | 'image/png' | 'image/webp'): string {
  switch (mime) {
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'image/jpeg':
    default:
      return 'jpg';
  }
}

function extractStoragePathFromPublicUrl(url: string): string | null {
  const marker = `/storage/v1/object/public/${PRODUCT_IMAGES_BUCKET}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  return decodeURIComponent(url.slice(idx + marker.length));
}

function mapDbImageRow(img: typeof productImagesTable.$inferSelect): ProductImage {
  return {
    id: img.id,
    productId: img.productId,
    url: img.url,
    thumbnailUrl: img.thumbnailUrl,
    altText: img.altText,
    isPrimary: img.isPrimary,
    displayOrder: img.displayOrder,
    mediaRightsHolder: img.mediaRightsHolder ?? undefined,
    licenseType: img.licenseType,
    sha256Hash: img.sha256Hash ?? undefined,
  };
}

/**
 * GET /api/products/:id/images
 * Lists ordered images for a product (public if active, or owner artisan / admin for any status).
 */
productsRouter.get('/:id/images', async (req: Request, res: Response) => {
  const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
  if (!isValidUuid(id)) {
    res.status(400).json({
      ok: false,
      error: { code: 'VALIDATION_ERROR', message: 'Invalid product ID.' },
    } satisfies ApiResponse<never>);
    return;
  }

  try {
    const [product] = await db.select().from(productsTable).where(eq(productsTable.id, id));
    if (!product) {
      res.status(404).json({
        ok: false,
        error: { code: 'PRODUCT_NOT_FOUND', message: `Product with id "${id}" was not found.` },
      } satisfies ApiResponse<never>);
      return;
    }

    if (product.status !== 'active') {
      const user = req.user;
      const isAdmin = user?.role === 'store_admin' || user?.role === 'platform_admin';
      let isOwner = false;
      if (user && user.role === 'artisan' && product.artisanId) {
        const artisan = await resolveApprovedArtisan(user.id);
        isOwner = Boolean(artisan && artisan.id === product.artisanId);
      }
      if (!isAdmin && !isOwner) {
        res.status(404).json({
          ok: false,
          error: { code: 'PRODUCT_NOT_FOUND', message: `Product with id "${id}" was not found.` },
        } satisfies ApiResponse<never>);
        return;
      }
    }

    const rows = await db
      .select()
      .from(productImagesTable)
      .where(eq(productImagesTable.productId, id))
      .orderBy(asc(productImagesTable.displayOrder));

    res.json({
      ok: true,
      data: rows.map(mapDbImageRow),
    } satisfies ApiResponse<ProductImage[]>);
  } catch (err) {
    console.error('[Product Images List Error]', (err as Error).message);
    res.status(500).json({
      ok: false,
      error: { code: 'DATABASE_ERROR', message: 'Failed to load product images.' },
    } satisfies ApiResponse<never>);
  }
});

export const productImageUploadRateLimit = createUserRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 30,
  message: 'Too many product image upload attempts. Please wait a few minutes before trying again.',
});

/**
 * POST /api/products/:id/images
 * Uploads or replaces a validated product image in Supabase Storage and stores metadata in product_images.
 * Protected: requires authenticated approved artisan who owns the product.
 */
productsRouter.post(
  '/:id/images',
  requireAuth,
  requireExactRole('artisan'),
  productImageUploadRateLimit,
  async (req: Request, res: Response) => {
    const authUser = req.user;
    if (!authUser) {
      res.status(401).json({
        ok: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required.' },
      } satisfies ApiResponse<never>);
      return;
    }

    const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
    if (!isValidUuid(id)) {
      res.status(400).json({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid product ID.' },
      } satisfies ApiResponse<never>);
      return;
    }

    const parsed = uploadProductImageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid image upload payload.',
          details: parsed.error.flatten().fieldErrors,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    const { mimeType, dataBase64, altText, isPrimary, replaceImageId } = parsed.data;
    if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'UNSUPPORTED_MEDIA_TYPE',
          message: 'Only JPEG, PNG, and WebP images are permitted.',
        },
      } satisfies ApiResponse<never>);
      return;
    }

    const rawBase64 = dataBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
    const buffer = Buffer.from(rawBase64, 'base64');
    if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'FILE_TOO_LARGE',
          message: 'Image size must be between 1 byte and 5 MB.',
        },
      } satisfies ApiResponse<never>);
      return;
    }

    const detectedMime = detectImageMimeFromBuffer(buffer);
    if (!detectedMime || detectedMime !== mimeType) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'INVALID_IMAGE_CONTENT',
          message: 'File content does not match the declared JPEG, PNG, or WebP image format.',
        },
      } satisfies ApiResponse<never>);
      return;
    }

    if (!supabaseStorageClient) {
      res.status(503).json({
        ok: false,
        error: {
          code: 'STORAGE_UNAVAILABLE',
          message: 'Product image storage is not configured on the server.',
        },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const artisanProfile = await resolveApprovedArtisan(authUser.id);
      if (!artisanProfile) {
        res.status(403).json({
          ok: false,
          error: {
            code: 'FORBIDDEN',
            message: 'An approved artisan workshop profile is required to upload product images.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      const [existingProduct] = await db
        .select()
        .from(productsTable)
        .where(eq(productsTable.id, id));
      if (!existingProduct) {
        res.status(404).json({
          ok: false,
          error: { code: 'PRODUCT_NOT_FOUND', message: `Product with id "${id}" was not found.` },
        } satisfies ApiResponse<never>);
        return;
      }

      if (!existingProduct.artisanId || existingProduct.artisanId !== artisanProfile.id) {
        res.status(403).json({
          ok: false,
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission to upload images for another artisan’s product.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      const existingImages = await db
        .select()
        .from(productImagesTable)
        .where(eq(productImagesTable.productId, id))
        .orderBy(asc(productImagesTable.displayOrder));

      let replacingRow: typeof productImagesTable.$inferSelect | undefined;
      if (replaceImageId) {
        replacingRow = existingImages.find((img) => img.id === replaceImageId);
        if (!replacingRow) {
          res.status(404).json({
            ok: false,
            error: {
              code: 'IMAGE_NOT_FOUND',
              message: `Image with id "${replaceImageId}" was not found for this product.`,
            },
          } satisfies ApiResponse<never>);
          return;
        }
      } else if (existingImages.length >= MAX_IMAGES_PER_PRODUCT) {
        res.status(400).json({
          ok: false,
          error: {
            code: 'IMAGE_LIMIT_EXCEEDED',
            message: `A product can have at most ${MAX_IMAGES_PER_PRODUCT} images.`,
          },
        } satisfies ApiResponse<never>);
        return;
      }

      const imageId = replacingRow?.id ?? randomUUID();
      const ext = getExtensionForMime(detectedMime);
      const storagePath = `${artisanProfile.id}/${id}/${imageId}.${ext}`;
      const sha256Hash = createHash('sha256').update(buffer).digest('hex');

      const { error: uploadError } = await supabaseStorageClient.storage
        .from(PRODUCT_IMAGES_BUCKET)
        .upload(storagePath, buffer, {
          contentType: detectedMime,
          upsert: Boolean(replacingRow),
        });

      if (uploadError) {
        res.status(502).json({
          ok: false,
          error: {
            code: 'STORAGE_UPLOAD_FAILED',
            message: `Image upload failed: ${uploadError.message}`,
          },
        } satisfies ApiResponse<never>);
        return;
      }

      const { data: publicUrlData } = supabaseStorageClient.storage
        .from(PRODUCT_IMAGES_BUCKET)
        .getPublicUrl(storagePath);

      const publicUrl = publicUrlData.publicUrl;
      const shouldBePrimary = isPrimary ?? (replacingRow ? replacingRow.isPrimary : existingImages.length === 0);

      let savedRow: typeof productImagesTable.$inferSelect | undefined;
      try {
        savedRow = await db.transaction(async (tx) => {
          if (shouldBePrimary) {
            await tx
              .update(productImagesTable)
              .set({ isPrimary: false })
              .where(eq(productImagesTable.productId, id));
          }

          if (replacingRow) {
            const [updated] = await tx
              .update(productImagesTable)
              .set({
                url: publicUrl,
                altText: altText || replacingRow.altText,
                isPrimary: shouldBePrimary,
                mediaRightsHolder: artisanProfile.shopName,
                licenseType: 'artisan_uploaded',
                sha256Hash,
                fileSizeBytes: buffer.length,
              })
              .where(
                and(
                  eq(productImagesTable.id, replacingRow.id),
                  eq(productImagesTable.productId, id),
                ),
              )
              .returning();
            return updated;
          }

          const nextOrder =
            existingImages.length > 0
              ? Math.max(...existingImages.map((img) => img.displayOrder)) + 1
              : 0;

          const [inserted] = await tx
            .insert(productImagesTable)
            .values({
              id: imageId,
              productId: id,
              url: publicUrl,
              thumbnailUrl: null,
              altText: altText || existingProduct.title,
              isPrimary: shouldBePrimary,
              displayOrder: nextOrder,
              mediaRightsHolder: artisanProfile.shopName,
              licenseType: 'artisan_uploaded',
              sha256Hash,
              fileSizeBytes: buffer.length,
            })
            .returning();
          return inserted;
        });
      } catch (txErr) {
        if (!replacingRow) {
          await supabaseStorageClient.storage
            .from(PRODUCT_IMAGES_BUCKET)
            .remove([storagePath])
            .catch(() => undefined);
        }
        throw txErr;
      }

      if (replacingRow) {
        const oldPath = extractStoragePathFromPublicUrl(replacingRow.url);
        if (oldPath && oldPath !== storagePath) {
          await supabaseStorageClient.storage
            .from(PRODUCT_IMAGES_BUCKET)
            .remove([oldPath])
            .catch(() => undefined);
        }
      }

      if (!savedRow) {
        throw new Error('Failed to save product image metadata.');
      }

      res.status(replacingRow ? 200 : 201).json({
        ok: true,
        data: mapDbImageRow(savedRow),
      } satisfies ApiResponse<ProductImage>);
    } catch (err) {
      console.error('[Product Image Upload Error]', (err as Error).message);
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to upload product image.' },
      } satisfies ApiResponse<never>);
    }
  },
);

/**
 * PATCH /api/products/:id/images/reorder
 * Updates image displayOrder and optional primary image for an artisan's own product.
 */
productsRouter.patch(
  '/:id/images/reorder',
  requireAuth,
  requireExactRole('artisan'),
  async (req: Request, res: Response) => {
    const authUser = req.user;
    if (!authUser) {
      res.status(401).json({
        ok: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required.' },
      } satisfies ApiResponse<never>);
      return;
    }

    const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
    if (!isValidUuid(id)) {
      res.status(400).json({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid product ID.' },
      } satisfies ApiResponse<never>);
      return;
    }

    const parsed = reorderImagesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid image reorder payload.',
          details: parsed.error.flatten().fieldErrors,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const artisanProfile = await resolveApprovedArtisan(authUser.id);
      if (!artisanProfile) {
        res.status(403).json({
          ok: false,
          error: { code: 'FORBIDDEN', message: 'Approved artisan profile required.' },
        } satisfies ApiResponse<never>);
        return;
      }

      const [existingProduct] = await db
        .select()
        .from(productsTable)
        .where(eq(productsTable.id, id));
      if (!existingProduct) {
        res.status(404).json({
          ok: false,
          error: { code: 'PRODUCT_NOT_FOUND', message: `Product with id "${id}" was not found.` },
        } satisfies ApiResponse<never>);
        return;
      }

      if (!existingProduct.artisanId || existingProduct.artisanId !== artisanProfile.id) {
        res.status(403).json({
          ok: false,
          error: { code: 'FORBIDDEN', message: 'You do not own this product.' },
        } satisfies ApiResponse<never>);
        return;
      }

      const { imageIds, primaryImageId } = parsed.data;
      await db.transaction(async (tx) => {
        if (primaryImageId) {
          await tx
            .update(productImagesTable)
            .set({ isPrimary: false })
            .where(eq(productImagesTable.productId, id));
        }

        for (let idx = 0; idx < imageIds.length; idx += 1) {
          const imgId = imageIds[idx]!;
          await tx
            .update(productImagesTable)
            .set({
              displayOrder: idx,
              ...(primaryImageId ? { isPrimary: imgId === primaryImageId } : {}),
            })
            .where(and(eq(productImagesTable.id, imgId), eq(productImagesTable.productId, id)));
        }
      });

      const updatedRows = await db
        .select()
        .from(productImagesTable)
        .where(eq(productImagesTable.productId, id))
        .orderBy(asc(productImagesTable.displayOrder));

      res.json({
        ok: true,
        data: updatedRows.map(mapDbImageRow),
      } satisfies ApiResponse<ProductImage[]>);
    } catch (err) {
      console.error('[Product Image Reorder Error]', (err as Error).message);
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to reorder product images.' },
      } satisfies ApiResponse<never>);
    }
  },
);

/**
 * DELETE /api/products/:id/images/:imageId
 * Deletes an image from product_images and removes its object from Supabase Storage.
 */
productsRouter.delete(
  '/:id/images/:imageId',
  requireAuth,
  requireExactRole('artisan'),
  async (req: Request, res: Response) => {
    const authUser = req.user;
    if (!authUser) {
      res.status(401).json({
        ok: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required.' },
      } satisfies ApiResponse<never>);
      return;
    }

    const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
    const imageId = typeof req.params['imageId'] === 'string' ? req.params['imageId'] : '';
    if (!isValidUuid(id) || !isValidUuid(imageId)) {
      res.status(400).json({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid product or image ID.' },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const artisanProfile = await resolveApprovedArtisan(authUser.id);
      if (!artisanProfile) {
        res.status(403).json({
          ok: false,
          error: { code: 'FORBIDDEN', message: 'Approved artisan profile required.' },
        } satisfies ApiResponse<never>);
        return;
      }

      const [existingProduct] = await db
        .select()
        .from(productsTable)
        .where(eq(productsTable.id, id));
      if (!existingProduct) {
        res.status(404).json({
          ok: false,
          error: { code: 'PRODUCT_NOT_FOUND', message: `Product with id "${id}" was not found.` },
        } satisfies ApiResponse<never>);
        return;
      }

      if (!existingProduct.artisanId || existingProduct.artisanId !== artisanProfile.id) {
        res.status(403).json({
          ok: false,
          error: { code: 'FORBIDDEN', message: 'You do not own this product.' },
        } satisfies ApiResponse<never>);
        return;
      }

      const [deleted] = await db
        .delete(productImagesTable)
        .where(and(eq(productImagesTable.id, imageId), eq(productImagesTable.productId, id)))
        .returning();

      if (!deleted) {
        res.status(404).json({
          ok: false,
          error: { code: 'IMAGE_NOT_FOUND', message: `Image with id "${imageId}" was not found.` },
        } satisfies ApiResponse<never>);
        return;
      }

      if (deleted.isPrimary) {
        const remaining = await db
          .select()
          .from(productImagesTable)
          .where(eq(productImagesTable.productId, id))
          .orderBy(asc(productImagesTable.displayOrder));
        const nextPrimary = remaining[0];
        if (nextPrimary) {
          await db
            .update(productImagesTable)
            .set({ isPrimary: true })
            .where(eq(productImagesTable.id, nextPrimary.id));
        }
      }

      const storagePath = extractStoragePathFromPublicUrl(deleted.url);
      if (storagePath && supabaseStorageClient) {
        await supabaseStorageClient.storage.from(PRODUCT_IMAGES_BUCKET).remove([storagePath]);
      }

      res.json({
        ok: true,
        data: { deletedImageId: imageId },
      });
    } catch (err) {
      console.error('[Product Image Delete Error]', (err as Error).message);
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to delete product image.' },
      } satisfies ApiResponse<never>);
    }
  },
);

/**
 * GET /api/products/:id/provenance
 * Returns craft origin, district citation, artisan verification state, verification history,
 * and active authenticity certificate (if issued). Never falsely labels unverified products.
 */
productsRouter.get('/:id/provenance', async (req: Request, res: Response) => {
  const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
  if (!isValidUuid(id)) {
    res.status(400).json({
      ok: false,
      error: { code: 'VALIDATION_ERROR', message: 'Invalid product ID.' },
    } satisfies ApiResponse<never>);
    return;
  }

  try {
    const rows = await db
      .select({
        product: productsTable,
        artisan: artisanProfilesTable,
        district: districtsTable,
        craft: craftDefinitionsTable,
      })
      .from(productsTable)
      .leftJoin(artisanProfilesTable, eq(productsTable.artisanId, artisanProfilesTable.id))
      .leftJoin(districtsTable, eq(productsTable.districtId, districtsTable.id))
      .leftJoin(craftDefinitionsTable, eq(productsTable.craftDefinitionId, craftDefinitionsTable.id))
      .where(eq(productsTable.id, id));

    const match = rows[0];
    if (!match) {
      res.status(404).json({
        ok: false,
        error: { code: 'PRODUCT_NOT_FOUND', message: `Product "${id}" not found.` },
      } satisfies ApiResponse<never>);
      return;
    }

    const { product, artisan, district, craft } = match;
    if (product.status !== 'active') {
      const user = req.user;
      const isAdmin = user?.role === 'store_admin' || user?.role === 'platform_admin';
      let isOwner = false;
      if (user && user.role === 'artisan' && product.artisanId) {
        const ownArtisan = await resolveApprovedArtisan(user.id);
        isOwner = Boolean(ownArtisan && ownArtisan.id === product.artisanId);
      }
      if (!isAdmin && !isOwner) {
        res.status(404).json({
          ok: false,
          error: { code: 'PRODUCT_NOT_FOUND', message: `Product "${id}" not found.` },
        } satisfies ApiResponse<never>);
        return;
      }
    }

    const [craftDistrictLink] =
      product.craftDefinitionId && product.districtId
        ? await db
            .select()
            .from(craftDistrictsTable)
            .where(
              and(
                eq(craftDistrictsTable.craftDefinitionId, product.craftDefinitionId),
                eq(craftDistrictsTable.districtId, product.districtId),
              ),
            )
        : [];

    const certs = await db
      .select()
      .from(provenanceCertificatesTable)
      .where(eq(provenanceCertificatesTable.productId, id))
      .orderBy(desc(provenanceCertificatesTable.issuedAt));
    const activeCert = certs.find((c) => c.status === 'active') ?? certs[0] ?? null;

    const targetIds = [id, ...(artisan ? [artisan.id] : [])];
    const auditHistory = await db
      .select({
        action: adminAuditLogsTable.action,
        targetEntity: adminAuditLogsTable.targetEntity,
        createdAt: adminAuditLogsTable.createdAt,
      })
      .from(adminAuditLogsTable)
      .where(inArray(adminAuditLogsTable.targetId, targetIds))
      .orderBy(desc(adminAuditLogsTable.createdAt));

    const isVerifiedArtisan = Boolean(artisan && artisan.approvalStatus === 'approved');
    const isGiCertified = Boolean(
      isVerifiedArtisan &&
        artisan?.giAuthorizationStatus === 'gi_authorized_user' &&
        craft?.giRegistered &&
        product.isGiCraftItem,
    );

    res.json({
      ok: true,
      data: {
        productId: product.id,
        isVerifiedArtisan,
        isGiCertified,
        attributionText: product.attributionText,
        originDistrict: district?.name ?? product.originDistrict ?? null,
        originCluster: product.originCluster ?? artisan?.clusterOrVillage ?? null,
        districtSlug: district?.slug ?? null,
        craft: craft
          ? {
              slug: craft.slug,
              name: craft.name,
              giRegistered: craft.giRegistered,
              giRegistrationNumber: craft.giRegistrationNumber,
            }
          : null,
        officialCitation: craftDistrictLink
          ? {
              sourceTitle: craftDistrictLink.sourceTitle,
              sourceCitation: craftDistrictLink.sourceCitation,
              isOdopRecognized: craftDistrictLink.isOdopRecognized,
            }
          : null,
        artisan: artisan
          ? {
              id: artisan.id,
              shopName: artisan.shopName,
              approvalStatus: artisan.approvalStatus,
              verificationTier: artisan.verificationTier,
              giAuthorizationStatus: artisan.giAuthorizationStatus,
              giAuthorizedUserNumber:
                artisan.giAuthorizationStatus === 'gi_authorized_user'
                  ? artisan.giAuthorizedUserNumber
                  : null,
            }
          : null,
        certificate: activeCert
          ? {
              id: activeCert.id,
              certificateCode: activeCert.certificateCode,
              status: activeCert.status,
              provenanceHash: activeCert.provenanceHash,
              issuedAt: activeCert.issuedAt.toISOString(),
              revocationReason: activeCert.revocationReason,
            }
          : null,
        verificationHistory: auditHistory.map((h) => ({
          action: h.action,
          targetEntity: h.targetEntity,
          timestamp: h.createdAt.toISOString(),
        })),
      },
    });
  } catch (err) {
    console.error('[Product Provenance Error]', (err as Error).message);
    res.status(500).json({
      ok: false,
      error: { code: 'DATABASE_ERROR', message: 'Failed to load product provenance.' },
    } satisfies ApiResponse<never>);
  }
});

/**
 * GET /api/products/:id
 * Retrieves a single published/approved product with images and provenance from PostgreSQL.
 */
productsRouter.get('/:id', async (req: Request, res: Response) => {
  const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';

  try {
    if (isValidUuid(id)) {
      const rows = await db
        .select({
          product: productsTable,
          artisanShopName: artisanProfilesTable.shopName,
          districtName: districtsTable.name,
        })
        .from(productsTable)
        .leftJoin(artisanProfilesTable, eq(productsTable.artisanId, artisanProfilesTable.id))
        .leftJoin(districtsTable, eq(productsTable.districtId, districtsTable.id))
        .where(
          and(
            eq(productsTable.id, id),
            eq(productsTable.status, 'active'),
            ne(productsTable.ownerType, 'store'),
            or(isNull(productsTable.artisanId), eq(artisanProfilesTable.approvalStatus, 'approved')),
          ),
        );

      const match = rows[0];
      if (match) {
        const imagesMap = await fetchImagesForProducts([match.product.id]);
        res.json({
          ok: true,
          data: mapDbRowToProduct(match, imagesMap),
        } satisfies ApiResponse<Product>);
        return;
      }
    }

    if (process.env['NODE_ENV'] !== 'test') {
      res.status(404).json({
        ok: false,
        error: {
          code: 'PRODUCT_NOT_FOUND',
          message: `Product with id "${id}" was not found.`,
        },
      } satisfies ApiResponse<never>);
      return;
    }
  } catch (dbErr) {
    console.warn('[Products DB Query Warning]', (dbErr as Error).message);
    if (process.env['NODE_ENV'] !== 'test') {
      res.status(500).json({
        ok: false,
        error: {
          code: 'DATABASE_ERROR',
          message: 'Failed to retrieve product from the database.',
        },
      } satisfies ApiResponse<never>);
      return;
    }
  }

  const product = DEMO_PRODUCTS.find((p) => p.id === id && p.status === 'active');
  if (!product) {
    res.status(404).json({
      ok: false,
      error: {
        code: 'PRODUCT_NOT_FOUND',
        message: `Product with id "${id}" was not found.`,
      },
    } satisfies ApiResponse<never>);
    return;
  }

  res.json({
    ok: true,
    data: product,
  } satisfies ApiResponse<Product>);
});
