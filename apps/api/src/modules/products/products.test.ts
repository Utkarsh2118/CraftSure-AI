import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app';
import { db } from '../../database';
import { paymentsService, PaymentError } from '../payments/payments.service';
import * as supabaseLib from '../../lib/supabase';
import {
  productImageUploadRateLimit,
  productCreateRateLimit,
  productUpdateRateLimit,
} from './products.router';

const sampleProductUuid = '10000000-0000-4000-8000-000000000001';
const sampleDbRow = {
  product: {
    id: sampleProductUuid,
    artisanId: null,
    craftDefinitionId: '20000000-0000-4000-8000-000000000001',
    districtId: '30000000-0000-4000-8000-000000000001',
    title: 'DB Persisted Chikankari Kurta',
    description: 'Handcrafted Lucknow Chikankari kurta loaded from PostgreSQL.',
    category: 'textiles_handloom' as const,
    craftType: 'lucknow_chikankari',
    techniques: ['Bakhiya', 'Murri'],
    materials: ['Pure Mulmul'],
    fabric: 'Mulmul',
    originCluster: 'Old Chowk',
    originDistrict: 'Lucknow',
    isGiCraftItem: false,
    giBatchReference: null,
    sourceOrganization: 'CraftSure Reference Catalogue',
    licenseType: 'reference_catalogue',
    attributionText: 'Reference Catalogue Entry (Unverified Artisan)',
    priceInPaise: 325000,
    stockCount: 7,
    status: 'active' as const,
    tags: ['chikankari', 'lucknow'],
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  artisanShopName: null,
  districtName: 'Lucknow',
};

const sampleImageRow = {
  id: '40000000-0000-4000-8000-000000000001',
  productId: sampleProductUuid,
  url: 'https://example.supabase.co/storage/v1/object/public/products/kurta.jpg',
  thumbnailUrl: null,
  altText: 'Chikankari Kurta',
  isPrimary: true,
  displayOrder: 0,
  mediaRightsHolder: 'CraftSure',
  licenseType: 'reference_catalogue',
  sha256Hash: null,
  fileSizeBytes: null,
  createdAt: new Date(),
};

describe('Products API Database-Backed Catalogue (GET /api/products)', () => {
  const app = createApp();
  const originalNodeEnv = process.env['NODE_ENV'];

  beforeEach(() => {
    process.env['NODE_ENV'] = 'production';
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env['NODE_ENV'] = originalNodeEnv;
    vi.restoreAllMocks();
  });

  it('lists active/approved products with images and pagination from PostgreSQL', async () => {
    let selectCall = 0;
    vi.spyOn(db, 'select').mockImplementation((() => {
      selectCall += 1;
      if (selectCall === 1) {
        return {
          from: vi.fn().mockReturnValue({
            leftJoin: vi.fn().mockReturnValue({
              leftJoin: vi.fn().mockReturnValue({
                leftJoin: vi.fn().mockReturnValue({
                  where: vi.fn().mockResolvedValue([{ count: 3 }]),
                }),
              }),
            }),
          }),
        };
      }
      if (selectCall === 2) {
        return {
          from: vi.fn().mockReturnValue({
            leftJoin: vi.fn().mockReturnValue({
              leftJoin: vi.fn().mockReturnValue({
                leftJoin: vi.fn().mockReturnValue({
                  where: vi.fn().mockReturnValue({
                    orderBy: vi.fn().mockReturnValue({
                      limit: vi.fn().mockReturnValue({
                        offset: vi.fn().mockResolvedValue([sampleDbRow]),
                      }),
                    }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      return {
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            orderBy: vi.fn().mockResolvedValue([sampleImageRow]),
          }),
        }),
      };
    }) as unknown as typeof db.select);

    const res = await request(app).get(
      '/api/products?q=Chikankari&category=textiles_handloom&sort=price_asc&page=1&pageSize=1',
    );

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.total).toBe(3);
    expect(res.body.data.page).toBe(1);
    expect(res.body.data.pageSize).toBe(1);
    expect(res.body.data.hasNextPage).toBe(true);
    expect(res.body.data.items).toHaveLength(1);
    expect(res.body.data.items[0].id).toBe(sampleProductUuid);
    expect(res.body.data.items[0].title).toBe('DB Persisted Chikankari Kurta');
    expect(res.body.data.items[0].images).toHaveLength(1);
  });

  it('rejects invalid query parameters with 400 VALIDATION_ERROR', async () => {
    const res = await request(app).get('/api/products?category=invalid_cat&page=0');

    expect(res.status).toBe(400);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns empty items (not DEMO_PRODUCTS) when no published/approved DB rows match in production', async () => {
    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockReturnValue({
        leftJoin: vi.fn().mockReturnValue({
          leftJoin: vi.fn().mockReturnValue({
            leftJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([{ count: 0 }]),
            }),
          }),
        }),
      }),
    })) as unknown as typeof db.select);

    const res = await request(app).get('/api/products');

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.items).toEqual([]);
    expect(res.body.data.total).toBe(0);
  });

  it('returns 500 DATABASE_ERROR when PostgreSQL query fails on GET /api/products', async () => {
    vi.spyOn(db, 'select').mockImplementation((() => {
      throw new Error('PostgreSQL connection dropped');
    }) as unknown as typeof db.select);

    const res = await request(app).get('/api/products');

    expect(res.status).toBe(500);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('DATABASE_ERROR');
  });

  it('retrieves single product by UUID from PostgreSQL via GET /api/products/:id', async () => {
    let selectCall = 0;
    vi.spyOn(db, 'select').mockImplementation((() => {
      selectCall += 1;
      if (selectCall === 1) {
        return {
          from: vi.fn().mockReturnValue({
            leftJoin: vi.fn().mockReturnValue({
              leftJoin: vi.fn().mockReturnValue({
                where: vi.fn().mockResolvedValue([sampleDbRow]),
              }),
            }),
          }),
        };
      }
      return {
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            orderBy: vi.fn().mockResolvedValue([sampleImageRow]),
          }),
        }),
      };
    }) as unknown as typeof db.select);

    const res = await request(app).get(`/api/products/${sampleProductUuid}`);

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.id).toBe(sampleProductUuid);
    expect(res.body.data.stockCount).toBe(7);
  });

  it('returns 404 PRODUCT_NOT_FOUND for unpublished, unapproved, or invalid product ID in production', async () => {
    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockReturnValue({
        leftJoin: vi.fn().mockReturnValue({
          leftJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([]),
          }),
        }),
      }),
    })) as unknown as typeof db.select);

    const missingUuidRes = await request(app).get(`/api/products/${sampleProductUuid}`);
    expect(missingUuidRes.status).toBe(404);
    expect(missingUuidRes.body.error.code).toBe('PRODUCT_NOT_FOUND');

    const nonUuidRes = await request(app).get('/api/products/prod-chikankari-kurta-01');
    expect(nonUuidRes.status).toBe(404);
    expect(nonUuidRes.body.error.code).toBe('PRODUCT_NOT_FOUND');
  });

  it('uses PostgreSQL productsTable in paymentsService.getAuthoritativeProduct in production', async () => {
    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockReturnValue({
        leftJoin: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ product: sampleDbRow.product }]),
        }),
      }),
    })) as unknown as typeof db.select);

    const prod = await paymentsService.getAuthoritativeProduct(sampleProductUuid, 2);
    expect(prod.id).toBe(sampleProductUuid);
    expect(prod.priceInPaise).toBe(325000);

    await expect(
      paymentsService.getAuthoritativeProduct('prod-chikankari-kurta-01', 1),
    ).rejects.toThrow(PaymentError);
  });
});

describe('Artisan Product CRUD & Ownership (B2)', () => {
  const app = createApp();
  const originalNodeEnv = process.env['NODE_ENV'];
  const artisanProfileId = '50000000-0000-4000-8000-000000000001';
  const otherArtisanProfileId = '50000000-0000-4000-8000-000000000002';
  const ownedProductId = '60000000-0000-4000-8000-000000000001';

  beforeEach(() => {
    process.env['NODE_ENV'] = 'test';
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env['NODE_ENV'] = originalNodeEnv;
    vi.restoreAllMocks();
  });

  it('rejects buyer role on POST /api/products and GET /api/products/mine with 403 FORBIDDEN', async () => {
    const createRes = await request(app)
      .post('/api/products')
      .set('Authorization', 'Bearer demo-buyer')
      .send({
        title: 'Test Craft Item',
        description: 'Authentic handloom craft item.',
        category: 'textiles_handloom',
        priceInPaise: 150000,
        stockCount: 5,
      });

    expect(createRes.status).toBe(403);
    expect(createRes.body.error.code).toBe('FORBIDDEN');

    const mineRes = await request(app)
      .get('/api/products/mine')
      .set('Authorization', 'Bearer demo-buyer');

    expect(mineRes.status).toBe(403);
  });

  it('rejects unapproved artisan on POST /api/products with 403 FORBIDDEN', async () => {
    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([
          {
            id: artisanProfileId,
            userId: 'user-artisan-01',
            approvalStatus: 'pending',
            shopName: 'Pending Shop',
            locationCity: 'Lucknow',
            giAuthorizationStatus: 'none',
          },
        ]),
      }),
    })) as unknown as typeof db.select);

    const res = await request(app)
      .post('/api/products')
      .set('Authorization', 'Bearer demo-artisan')
      .send({
        title: 'Pending Artisan Item',
        description: 'Should not be created while workshop is pending.',
        category: 'textiles_handloom',
        priceInPaise: 150000,
        stockCount: 5,
      });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('creates product in draft status for approved artisan even if status=active is sent', async () => {
    let insertedValues: Record<string, unknown> | null = null;

    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([
          {
            id: artisanProfileId,
            userId: 'user-artisan-01',
            approvalStatus: 'approved',
            shopName: 'Awadh Heritage Crafts',
            locationCity: 'Lucknow',
            clusterOrVillage: 'Chowk',
            districtId: '30000000-0000-4000-8000-000000000001',
            giAuthorizationStatus: 'none',
          },
        ]),
      }),
    })) as unknown as typeof db.select);

    vi.spyOn(db, 'insert').mockImplementation((() => ({
      values: vi.fn().mockImplementation((vals: Record<string, unknown>) => {
        insertedValues = vals;
        return {
          returning: vi.fn().mockResolvedValue([
            {
              ...sampleDbRow.product,
              id: ownedProductId,
              artisanId: artisanProfileId,
              title: vals['title'],
              description: vals['description'],
              priceInPaise: vals['priceInPaise'],
              stockCount: vals['stockCount'],
              status: vals['status'],
              isGiCraftItem: vals['isGiCraftItem'],
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          ]),
        };
      }),
    })) as unknown as typeof db.insert);

    const res = await request(app)
      .post('/api/products')
      .set('Authorization', 'Bearer demo-artisan')
      .send({
        title: 'Hand-woven Chikankari Stole',
        description: 'Fine hand-embroidered cotton stole from Lucknow.',
        category: 'textiles_handloom',
        priceInPaise: 240000,
        stockCount: 6,
        status: 'active',
        isGiCraftItem: true,
      });

    expect(res.status).toBe(201);
    expect(res.body.ok).toBe(true);
    expect(insertedValues?.['status']).toBe('draft');
    expect(insertedValues?.['isGiCraftItem']).toBe(false);
    expect(res.body.data.status).toBe('draft');
  });

  it('prevents an artisan from editing another artisan product (403 FORBIDDEN)', async () => {
    let callCount = 0;
    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockImplementation(() => {
          callCount += 1;
          if (callCount === 1) {
            return Promise.resolve([
              {
                id: artisanProfileId,
                userId: 'user-artisan-01',
                approvalStatus: 'approved',
                shopName: 'Awadh Heritage Crafts',
                locationCity: 'Lucknow',
                giAuthorizationStatus: 'none',
              },
            ]);
          }
          return Promise.resolve([
            {
              ...sampleDbRow.product,
              id: ownedProductId,
              artisanId: otherArtisanProfileId,
            },
          ]);
        }),
      }),
    })) as unknown as typeof db.select);

    const res = await request(app)
      .patch(`/api/products/${ownedProductId}`)
      .set('Authorization', 'Bearer demo-artisan')
      .send({ title: 'Hijacked Title' });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('resets active product back to draft on material edit so it requires re-moderation', async () => {
    let callCount = 0;
    let updatedStatus: string | undefined;

    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockImplementation(() => {
          callCount += 1;
          if (callCount === 1) {
            return Promise.resolve([
              {
                id: artisanProfileId,
                userId: 'user-artisan-01',
                approvalStatus: 'approved',
                shopName: 'Awadh Heritage Crafts',
                locationCity: 'Lucknow',
                giAuthorizationStatus: 'none',
              },
            ]);
          }
          if (callCount === 2) {
            return Promise.resolve([
              {
                ...sampleDbRow.product,
                id: ownedProductId,
                artisanId: artisanProfileId,
                status: 'active',
              },
            ]);
          }
          return {
            orderBy: vi.fn().mockResolvedValue([]),
          };
        }),
      }),
    })) as unknown as typeof db.select);

    vi.spyOn(db, 'update').mockImplementation((() => ({
      set: vi.fn().mockImplementation((vals: Record<string, unknown>) => {
        updatedStatus = vals['status'] as string;
        return {
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([
              {
                ...sampleDbRow.product,
                id: ownedProductId,
                artisanId: artisanProfileId,
                title: vals['title'],
                status: vals['status'],
                updatedAt: new Date(),
              },
            ]),
          }),
        };
      }),
    })) as unknown as typeof db.update);

    const res = await request(app)
      .patch(`/api/products/${ownedProductId}`)
      .set('Authorization', 'Bearer demo-artisan')
      .send({ title: 'Updated Chikankari Kurta Title' });

    expect(res.status).toBe(200);
    expect(updatedStatus).toBe('draft');
    expect(res.body.data.status).toBe('draft');
  });
});

describe('Secure Product Image Uploads (B3)', () => {
  const app = createApp();
  const originalNodeEnv = process.env['NODE_ENV'];
  const artisanProfileId = '50000000-0000-4000-8000-000000000001';
  const otherArtisanProfileId = '50000000-0000-4000-8000-000000000002';
  const ownedProductId = '60000000-0000-4000-8000-000000000001';
  const imageId = '80000000-0000-4000-8000-000000000001';
  // Valid 1x1 PNG magic bytes
  const validPngBase64 = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ]).toString('base64');

  beforeEach(() => {
    process.env['NODE_ENV'] = 'test';
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env['NODE_ENV'] = originalNodeEnv;
    vi.restoreAllMocks();
  });

  it('rejects spoofed image MIME content with 400 INVALID_IMAGE_CONTENT', async () => {
    const fakeScriptBase64 = Buffer.from('<script>alert(1)</script>').toString('base64');
    const res = await request(app)
      .post(`/api/products/${ownedProductId}/images`)
      .set('Authorization', 'Bearer demo-artisan')
      .send({
        fileName: 'evil.png',
        mimeType: 'image/png',
        dataBase64: fakeScriptBase64,
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_IMAGE_CONTENT');
  });

  it('rejects oversized image payload (>5MB) with 400 FILE_TOO_LARGE', async () => {
    const bigBuf = Buffer.alloc(5 * 1024 * 1024 + 10, 0);
    bigBuf[0] = 0x89;
    bigBuf[1] = 0x50;
    bigBuf[2] = 0x4e;
    bigBuf[3] = 0x47;
    bigBuf[4] = 0x0d;
    bigBuf[5] = 0x0a;
    bigBuf[6] = 0x1a;
    bigBuf[7] = 0x0a;

    const res = await request(app)
      .post(`/api/products/${ownedProductId}/images`)
      .set('Authorization', 'Bearer demo-artisan')
      .send({
        fileName: 'huge.png',
        mimeType: 'image/png',
        dataBase64: bigBuf.toString('base64'),
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('FILE_TOO_LARGE');
  });

  it('enforces product ownership before allowing image upload (403 FORBIDDEN)', async () => {
    vi.spyOn(supabaseLib, 'supabaseStorageClient', 'get').mockReturnValue({
      storage: {
        from: vi.fn(),
      },
    } as unknown as typeof supabaseLib.supabaseStorageClient);

    let callCount = 0;
    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockImplementation(() => {
          callCount += 1;
          if (callCount === 1) {
            return Promise.resolve([
              {
                id: artisanProfileId,
                userId: 'user-artisan-01',
                approvalStatus: 'approved',
                shopName: 'Awadh Heritage Crafts',
              },
            ]);
          }
          return Promise.resolve([
            {
              ...sampleDbRow.product,
              id: ownedProductId,
              artisanId: otherArtisanProfileId,
            },
          ]);
        }),
      }),
    })) as unknown as typeof db.select);

    const res = await request(app)
      .post(`/api/products/${ownedProductId}/images`)
      .set('Authorization', 'Bearer demo-artisan')
      .send({
        fileName: 'kurta.png',
        mimeType: 'image/png',
        dataBase64: validPngBase64,
      });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('uploads valid image to Supabase Storage and persists metadata in product_images', async () => {
    const uploadMock = vi.fn().mockResolvedValue({ error: null });
    const getPublicUrlMock = vi.fn().mockReturnValue({
      data: {
        publicUrl: `https://example.supabase.co/storage/v1/object/public/product-images/${artisanProfileId}/${ownedProductId}/${imageId}.png`,
      },
    });

    vi.spyOn(supabaseLib, 'supabaseStorageClient', 'get').mockReturnValue({
      storage: {
        from: vi.fn().mockReturnValue({
          upload: uploadMock,
          getPublicUrl: getPublicUrlMock,
        }),
      },
    } as unknown as typeof supabaseLib.supabaseStorageClient);

    let callCount = 0;
    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockImplementation(() => {
          callCount += 1;
          if (callCount === 1) {
            return Promise.resolve([
              {
                id: artisanProfileId,
                userId: 'user-artisan-01',
                approvalStatus: 'approved',
                shopName: 'Awadh Heritage Crafts',
              },
            ]);
          }
          if (callCount === 2) {
            return Promise.resolve([
              {
                ...sampleDbRow.product,
                id: ownedProductId,
                artisanId: artisanProfileId,
              },
            ]);
          }
          return {
            orderBy: vi.fn().mockResolvedValue([]),
          };
        }),
      }),
    })) as unknown as typeof db.select);

    vi.spyOn(db, 'transaction').mockImplementation(async (cb) => {
      const mockTx = {
        update: vi.fn().mockReturnValue({
          set: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue(undefined),
          }),
        }),
        insert: vi.fn().mockReturnValue({
          values: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([
              {
                id: imageId,
                productId: ownedProductId,
                url: `https://example.supabase.co/storage/v1/object/public/product-images/${artisanProfileId}/${ownedProductId}/${imageId}.png`,
                thumbnailUrl: null,
                altText: 'kurta',
                isPrimary: true,
                displayOrder: 0,
                mediaRightsHolder: 'Awadh Heritage Crafts',
                licenseType: 'artisan_uploaded',
                sha256Hash: 'abc123',
                fileSizeBytes: 16,
                createdAt: new Date(),
              },
            ]),
          }),
        }),
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return await cb(mockTx as any);
    });

    const res = await request(app)
      .post(`/api/products/${ownedProductId}/images`)
      .set('Authorization', 'Bearer demo-artisan')
      .send({
        fileName: 'kurta.png',
        mimeType: 'image/png',
        dataBase64: validPngBase64,
        altText: 'kurta',
      });

    expect(res.status).toBe(201);
    expect(res.body.ok).toBe(true);
    expect(uploadMock).toHaveBeenCalledTimes(1);
    expect(res.body.data.isPrimary).toBe(true);
    expect(res.body.data.licenseType).toBe('artisan_uploaded');
  });

  it('returns honest isVerifiedArtisan=false provenance for unverified reference product', async () => {
    let callIdx = 0;
    vi.spyOn(db, 'select').mockImplementation((() => ({
      from: vi.fn().mockImplementation(() => {
        callIdx += 1;
        if (callIdx === 1) {
          return {
            leftJoin: vi.fn().mockReturnValue({
              leftJoin: vi.fn().mockReturnValue({
                leftJoin: vi.fn().mockReturnValue({
                  where: vi.fn().mockResolvedValue([
                    {
                      product: sampleDbRow.product,
                      artisan: null,
                      district: { name: 'Lucknow', slug: 'lucknow' },
                      craft: {
                        slug: 'lucknow-chikankari',
                        name: 'Lucknow Chikankari',
                        giRegistered: true,
                        giRegistrationNumber: '119',
                      },
                    },
                  ]),
                }),
              }),
            }),
          };
        }
        if (callIdx === 2) {
          return {
            where: vi.fn().mockResolvedValue([]),
          };
        }
        return {
          where: vi.fn().mockReturnValue({
            orderBy: vi.fn().mockResolvedValue([]),
          }),
        };
      }),
    })) as unknown as typeof db.select);

    const res = await request(app).get(`/api/products/${sampleProductUuid}/provenance`);

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.isVerifiedArtisan).toBe(false);
    expect(res.body.data.isGiCertified).toBe(false);
    expect(res.body.data.certificate).toBeNull();
  });

  it('enforces per-user rate limit (30 req / 10 min) on POST /api/products/:id/images', async () => {
    productImageUploadRateLimit.reset();

    for (let i = 1; i <= 30; i += 1) {
      const res = await request(app)
        .post(`/api/products/${sampleProductUuid}/images`)
        .set('Authorization', 'Bearer demo-artisan')
        .send({});
      expect(res.status).toBe(400);
      expect(res.headers['ratelimit-limit']).toBe('30');
      expect(res.headers['ratelimit-remaining']).toBe(String(30 - i));
    }

    const blocked = await request(app)
      .post(`/api/products/${sampleProductUuid}/images`)
      .set('Authorization', 'Bearer demo-artisan')
      .send({});
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThanOrEqual(1);

    vi.spyOn(supabaseLib, 'verifySupabaseToken').mockResolvedValueOnce({
      user: {
        id: 'user-artisan-02',
        email: 'artisan2@craftsure.ai',
        email_confirmed_at: '2026-01-01T00:00:00.000Z',
        user_metadata: { full_name: 'Artisan Two' },
      } as unknown as NonNullable<Awaited<ReturnType<typeof supabaseLib.verifySupabaseToken>>['user']>,
      error: null,
    });
    vi.spyOn(db, 'select').mockReturnValueOnce({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([
          {
            id: 'user-artisan-02',
            email: 'artisan2@craftsure.ai',
            emailVerified: true,
            emailVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
            role: 'artisan',
            displayName: 'Artisan Two',
            phone: null,
            phoneVerified: false,
            phoneVerifiedAt: null,
          },
        ]),
      }),
    } as unknown as ReturnType<typeof db.select>);

    const artisan2Res = await request(app)
      .post(`/api/products/${sampleProductUuid}/images`)
      .set('Authorization', 'Bearer second-artisan-jwt')
      .send({});
    expect(artisan2Res.status).toBe(400);
    expect(artisan2Res.headers['ratelimit-remaining']).toBe('29');
    productImageUploadRateLimit.reset();
  });

  it('rejects buyer, store_admin, and platform_admin with 403 on artisan-only product routes', async () => {
    for (const token of ['demo-buyer', 'demo-store-admin', 'demo-platform-admin']) {
      const mineRes = await request(app)
        .get('/api/products/mine')
        .set('Authorization', `Bearer ${token}`);
      expect(mineRes.status).toBe(403);

      const createRes = await request(app)
        .post('/api/products')
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect(createRes.status).toBe(403);

      const patchRes = await request(app)
        .patch(`/api/products/${sampleProductUuid}`)
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect(patchRes.status).toBe(403);

      const imgRes = await request(app)
        .post(`/api/products/${sampleProductUuid}/images`)
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect(imgRes.status).toBe(403);

      const reorderRes = await request(app)
        .patch(`/api/products/${sampleProductUuid}/images/reorder`)
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect(reorderRes.status).toBe(403);
    }
  });

  it('enforces per-user rate limit on POST /api/products and PATCH /api/products/:id', async () => {
    productCreateRateLimit.reset();
    productUpdateRateLimit.reset();

    for (let i = 1; i <= 20; i += 1) {
      const res = await request(app)
        .post('/api/products')
        .set('Authorization', 'Bearer demo-artisan')
        .send({});
      expect(res.status).toBe(400);
    }
    const blockedCreate = await request(app)
      .post('/api/products')
      .set('Authorization', 'Bearer demo-artisan')
      .send({});
    expect(blockedCreate.status).toBe(429);
    expect(blockedCreate.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
    productCreateRateLimit.reset();

    for (let i = 1; i <= 40; i += 1) {
      const res = await request(app)
        .patch(`/api/products/${sampleProductUuid}`)
        .set('Authorization', 'Bearer demo-artisan')
        .send({});
      expect(res.status).toBe(400);
    }
    const blockedUpdate = await request(app)
      .patch(`/api/products/${sampleProductUuid}`)
      .set('Authorization', 'Bearer demo-artisan')
      .send({});
    expect(blockedUpdate.status).toBe(429);
    expect(blockedUpdate.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
    productUpdateRateLimit.reset();
  });
});
