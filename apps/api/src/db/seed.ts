import crypto from 'crypto';
import { resolve } from 'path';
import { config } from 'dotenv';
import {
  db,
  queryClient,
  districtsTable,
  craftDefinitionsTable,
  craftDistrictsTable,
  productsTable,
  productImagesTable,
  SEED_DISTRICTS,
  SEED_CRAFTS,
  SEED_CRAFT_DISTRICTS,
} from '../database';
import { DEMO_PRODUCTS } from '../modules/products/products.router';

// Ensure .env is loaded from apps/api/.env when invoked manually via CLI
config({ path: resolve(__dirname, '../../.env') });

/**
 * Generates a deterministic RFC-4122 UUID from a namespace and key
 * so repeated seed runs remain idempotent without duplicating rows.
 */
export function deterministicUuid(namespace: string, key: string): string {
  const hash = crypto.createHash('sha256').update(`${namespace}:${key}`).digest();
  hash[6] = ((hash[6] ?? 0) & 0x0f) | 0x40;
  hash[8] = ((hash[8] ?? 0) & 0x3f) | 0x80;
  const hex = hash.toString('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Idempotently seeds districts, craft definitions, craft-district links,
 * and unverified reference catalogue products into PostgreSQL.
 *
 * Security & Integrity:
 * - Never fabricates users, artisan_profiles, approvals, or GI authorizations.
 * - Initial reference products are stored with artisanId = null and isGiCraftItem = false.
 */
export async function seedCatalogue(): Promise<void> {
  const districtIdsBySlug = new Map<string, string>();
  const craftIdsBySlug = new Map<string, string>();

  // 1. Districts
  for (const d of SEED_DISTRICTS) {
    const id = deterministicUuid('district', d.slug);
    districtIdsBySlug.set(d.slug, id);

    await db
      .insert(districtsTable)
      .values({
        id,
        slug: d.slug,
        name: d.name,
        division: d.division,
        state: d.state,
        heroImageUrl: null,
        overview: d.overview,
        odopPortalUrl: d.odopPortalUrl,
        odopFocalCrafts: d.odopFocalCrafts,
        isActive: d.isActive,
      })
      .onConflictDoUpdate({
        target: districtsTable.slug,
        set: {
          name: d.name,
          division: d.division,
          state: d.state,
          overview: d.overview,
          odopPortalUrl: d.odopPortalUrl,
          odopFocalCrafts: d.odopFocalCrafts,
          isActive: d.isActive,
          updatedAt: new Date(),
        },
      });
  }

  // 2. Craft Definitions
  for (const c of SEED_CRAFTS) {
    const id = deterministicUuid('craft', c.slug);
    craftIdsBySlug.set(c.slug, id);

    await db
      .insert(craftDefinitionsTable)
      .values({
        id,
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
      })
      .onConflictDoUpdate({
        target: craftDefinitionsTable.slug,
        set: {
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
          updatedAt: new Date(),
        },
      });
  }

  // 3. Craft-District Associations
  for (const link of SEED_CRAFT_DISTRICTS) {
    const craftDefinitionId = craftIdsBySlug.get(link.craftSlug);
    const districtId = districtIdsBySlug.get(link.districtSlug);
    if (!craftDefinitionId || !districtId) continue;

    await db
      .insert(craftDistrictsTable)
      .values({
        id: deterministicUuid('craft_district', `${link.craftSlug}:${link.districtSlug}`),
        craftDefinitionId,
        districtId,
        associationType: link.associationType,
        officialSourceStatus: link.officialSourceStatus,
        sourceTitle: link.sourceTitle,
        sourceUrl: link.sourceUrl,
        retrievalDate: new Date(link.retrievalDate),
        sourceCitation: link.sourceCitation,
        sourceDocumentUrl: link.sourceDocumentUrl,
        isOdopRecognized: link.isOdopRecognized,
        flaggedForManualReview: link.flaggedForManualReview,
        reviewNotes: link.reviewNotes,
      })
      .onConflictDoNothing();
  }

  // 4. Initial Reference Products (honestly unverified: artisanId = null, isGiCraftItem = false)
  for (const p of DEMO_PRODUCTS) {
    const productId = deterministicUuid('product', p.id);
    const craftSlug = (p.craftDefinitionId ?? '').replace(/^craft-/, '');
    const districtSlug = (p.districtId ?? '').replace(/^dist-/, '');

    await db
      .insert(productsTable)
      .values({
        id: productId,
        artisanId: null,
        craftDefinitionId: craftIdsBySlug.get(craftSlug) ?? null,
        districtId: districtIdsBySlug.get(districtSlug) ?? null,
        title: p.title,
        description: p.description,
        category: p.category,
        craftType: p.craftType,
        techniques: p.techniques,
        materials: p.materials ?? [],
        fabric: p.fabric ?? null,
        originCluster: p.originCluster ?? null,
        originDistrict: p.originDistrict ?? null,
        isGiCraftItem: false,
        sourceOrganization: p.sourceOrganization ?? 'CraftSure Reference Catalogue',
        licenseType: p.licenseType ?? 'reference_catalogue',
        attributionText: 'Reference Catalogue Entry (Unverified Artisan)',
        priceInPaise: p.priceInPaise,
        stockCount: p.stockCount,
        status: p.status,
        tags: p.tags,
      })
      .onConflictDoNothing();

    for (const img of p.images) {
      await db
        .insert(productImagesTable)
        .values({
          id: deterministicUuid('product_image', `${p.id}:${img.id}`),
          productId,
          url: img.url,
          thumbnailUrl: img.thumbnailUrl ?? null,
          altText: img.altText,
          isPrimary: img.isPrimary,
          displayOrder: img.displayOrder,
          mediaRightsHolder: img.mediaRightsHolder ?? null,
          licenseType: img.licenseType ?? 'reference_catalogue',
        })
        .onConflictDoNothing();
    }
  }
}

async function main(): Promise<void> {
  try {
    console.warn('[Seed] Seeding CraftSure AI PostgreSQL catalogue...');
    await seedCatalogue();
    console.warn('[Seed] Catalogue seed completed idempotently.');
  } finally {
    await queryClient.end();
  }
}

if (require.main === module) {
  void main().catch((err) => {
    console.error('[Seed Error]', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
