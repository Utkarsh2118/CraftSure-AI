import { Router } from 'express';
import type { Request, Response } from 'express';
import { createHash, randomUUID } from 'crypto';
import { z } from 'zod';
import { and, eq, desc, inArray } from 'drizzle-orm';
import type { ApiResponse, Order, OrderLineItem, OrderStatus } from '@craftsure/shared-types';
import {
  db,
  ordersTable,
  orderItemsTable,
  usersTable,
  artisanProfilesTable,
  productsTable,
  adminAuditLogsTable,
} from '../../database';
import { requireAuth } from '../../middleware/authenticate';
import { requireExactRole } from '../../middleware/requireRole';
import { createUserRateLimiter } from '../../middleware/rateLimit';
import { normalizeContactPhone, OtpError, otpService } from '../otp';
import { paymentsService, PaymentError } from '../payments/payments.service';

export const ordersRouter: Router = Router();

// Fallback in-memory order ledger for offline dev & test isolation
export const ordersMap = new Map<string, Order>();

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isValidUuid = (id?: string): id is string => typeof id === 'string' && UUID_REGEX.test(id);
const isAdminRole = (role?: string): boolean => role === 'store_admin' || role === 'platform_admin';

const addressSchema = z.object({
  line1: z.string().min(3),
  line2: z.string().optional(),
  city: z.string().min(2),
  state: z.string().default('Uttar Pradesh'),
  pincode: z.string().regex(/^\d{6}$/, 'Must be a 6-digit Indian PIN code'),
  country: z.string().default('India'),
});

const lineItemSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().int().positive(),
  snapshotPriceInPaise: z.number().int().nonnegative().optional(),
  snapshotTitle: z.string().min(1).optional(),
  snapshotImageUrl: z.string().nullable().optional(),
});

const createOrderSchema = z.object({
  buyerName: z.string().min(2),
  buyerEmail: z.string().email(),
  buyerPhone: z.string().min(10),
  shippingAddress: addressSchema,
  lineItems: z.array(lineItemSchema).min(1, 'Order must contain at least one item'),
  paymentMethod: z.enum(['upi', 'card', 'cod']).default('cod'),
  checkoutOtpChallengeId: z.string().uuid(),
  checkoutOtpToken: z.string().min(1),
});

const verifyCheckoutOtpSchema = z.object({
  challengeId: z.string().uuid(),
  otp: z.string().trim().regex(/^\d{6}$/, 'Verification code must be 6 digits.'),
});

/**
 * POST /api/orders/checkout-otp/send
 * Sends a fresh OTP strictly to the authenticated buyer's verified account email.
 */
ordersRouter.post('/checkout-otp/send', requireAuth, requireExactRole('buyer'), async (req: Request, res: Response) => {
  const rawBody = (req.body ?? {}) as Record<string, unknown>;
  if ('email' in rawBody || 'buyerEmail' in rawBody || 'phone' in rawBody || 'buyerPhone' in rawBody) {
    res.status(400).json({
      ok: false,
      error: {
        code: 'ALTERNATE_DESTINATION_NOT_ALLOWED',
        message: 'Checkout OTP is always sent to your verified account email.',
      },
    } satisfies ApiResponse<never>);
    return;
  }

  try {
    const result = await otpService.sendOtp({
      purpose: 'checkout_verification',
      userId: req.user!.id,
    });

    res.json({
      ok: true,
      data: {
        challengeId: result.challengeId,
        maskedEmail: result.maskedEmail,
        expiresAt: result.expiresAt,
      },
    } satisfies ApiResponse<{
      challengeId: string;
      maskedEmail: string;
      expiresAt: string;
    }>);
  } catch (err) {
    if (err instanceof OtpError) {
      res.status(err.status).json({
        ok: false,
        error: { code: err.code, message: err.message },
      } satisfies ApiResponse<never>);
      return;
    }
    res.status(500).json({
      ok: false,
      error: { code: 'OTP_ERROR', message: 'Unable to send checkout verification code.' },
    } satisfies ApiResponse<never>);
  }
});

/**
 * POST /api/orders/checkout-otp/verify
 * Verifies the buyer's checkout OTP and issues a single-use checkoutOtpToken.
 */
ordersRouter.post('/checkout-otp/verify', requireAuth, requireExactRole('buyer'), async (req: Request, res: Response) => {
  const parseResult = verifyCheckoutOtpSchema.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid checkout OTP payload.',
        details: parseResult.error.flatten().fieldErrors,
      },
    } satisfies ApiResponse<never>);
    return;
  }

  try {
    const verified = await otpService.verifyOtp({
      challengeId: parseResult.data.challengeId,
      otp: parseResult.data.otp,
      purpose: 'checkout_verification',
      userId: req.user!.id,
    });

    res.json({
      ok: true,
      data: {
        verified: true,
        checkoutOtpToken: verified.verificationToken,
        expiresAt: verified.expiresAt,
      },
    } satisfies ApiResponse<{
      verified: boolean;
      checkoutOtpToken: string;
      expiresAt: string;
    }>);
  } catch (err) {
    if (err instanceof OtpError) {
      res.status(err.status).json({
        ok: false,
        error: { code: err.code, message: err.message },
      } satisfies ApiResponse<never>);
      return;
    }
    res.status(500).json({
      ok: false,
      error: { code: 'OTP_ERROR', message: 'Unable to verify checkout code.' },
    } satisfies ApiResponse<never>);
  }
});

export const orderCreationRateLimit = createUserRateLimiter({
  windowMs: 5 * 60 * 1000,
  maxRequests: 20,
  message: 'Too many order creation attempts. Please wait a few minutes before trying again.',
});

/**
 * POST /api/orders
 * Creates an immutable order in the ledger with integer paise snapshot pricing.
 * Persists to PostgreSQL via Drizzle ORM transactions with fallback resilience.
 */
ordersRouter.post('/', requireAuth, requireExactRole('buyer'), orderCreationRateLimit, async (req: Request, res: Response) => {
  const parseResult = createOrderSchema.safeParse(req.body);
  if (!parseResult.success) {
    const errorBody: ApiResponse<never> = {
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid order creation payload.',
        details: parseResult.error.flatten().fieldErrors,
      },
    };
    res.status(400).json(errorBody);
    return;
  }

  const data = parseResult.data;

  // Reject direct unpaid UPI/Card confirmation attempts; online payments must use /api/payments/*
  if (data.paymentMethod !== 'cod') {
    res.status(400).json({
      ok: false,
      error: {
        code: 'PAYMENT_REQUIRED',
        message:
          'Online payments (UPI/Card) must be initiated via /api/payments/create-order and verified before confirmation.',
      },
    } satisfies ApiResponse<never>);
    return;
  }

  const normalizedContactPhone = (() => {
    try {
      return normalizeContactPhone(data.buyerPhone);
    } catch (err) {
      if (err instanceof OtpError) {
        res.status(err.status).json({
          ok: false,
          error: { code: err.code, message: err.message },
        } satisfies ApiResponse<never>);
        return null;
      }
      throw err;
    }
  })();
  if (!normalizedContactPhone) {
    return;
  }

  // Authoritative server-side product, combined stock & price resolution (never trust client prices)
  let orderLineItems: OrderLineItem[] = [];
  let subtotalPaise = 0;

  try {
    const resolved = await paymentsService.resolveOrderLineItems(data.lineItems);
    orderLineItems = resolved.items;
    subtotalPaise = resolved.subtotalPaise;
  } catch (err) {
    if (err instanceof PaymentError) {
      res.status(err.status).json({
        ok: false,
        error: { code: err.code, message: err.message },
      } satisfies ApiResponse<never>);
      return;
    }
    throw err;
  }

  // Free delivery above ₹2,000 (200,000 paise), else ₹120 (12,000 paise)
  const deliveryPaise = subtotalPaise >= 200000 ? 0 : 12000;
  const totalInPaise = subtotalPaise + deliveryPaise;

  const orderId = `CS-UP-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;

  const order: Order = {
    id: orderId,
    buyerId: req.user!.id,
    lineItems: orderLineItems,
    status: 'confirmed',
    paymentMethod: data.paymentMethod,
    paymentStatus: 'pending',
    shippingAddress: {
      line1: data.shippingAddress.line1,
      line2: data.shippingAddress.line2,
      city: data.shippingAddress.city,
      state: data.shippingAddress.state,
      pincode: data.shippingAddress.pincode,
      country: data.shippingAddress.country,
    },
    totalInPaise,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  // Attempt Drizzle PostgreSQL persistence inside database transaction
  let persistedInDb = false;
  try {
    const validBuyerId = isValidUuid(req.user?.id) ? req.user.id : null;

    await db.transaction(async (tx) => {
      const consumedOtp = await otpService.consumeVerificationToken(
        {
          challengeId: data.checkoutOtpChallengeId,
          verificationToken: data.checkoutOtpToken,
          purpose: 'checkout_verification',
          userId: req.user!.id,
        },
        tx,
      );

      if (data.buyerEmail.trim().toLowerCase() !== consumedOtp.email.toLowerCase()) {
        throw new OtpError(
          'Checkout email must match your verified account email.',
          'EMAIL_MISMATCH',
          403,
        );
      }

      // Atomically reserve/decrement inventory before creating the order
      await paymentsService.reserveInventoryInTx(tx, orderLineItems);

      // Ensure user record exists if buyerId is provided to satisfy foreign key
      if (validBuyerId && req.user) {
        await tx
          .insert(usersTable)
          .values({
            id: validBuyerId,
            email: req.user.email,
            displayName: req.user.displayName ?? data.buyerName,
            role: req.user.role,
          })
          .onConflictDoNothing();
      }

      await tx.insert(ordersTable).values({
        id: orderId,
        buyerId: validBuyerId,
        buyerName: data.buyerName,
        buyerEmail: consumedOtp.email,
        buyerPhone: normalizedContactPhone,
        status: 'confirmed',
        shippingAddressLine1: data.shippingAddress.line1,
        shippingAddressLine2: data.shippingAddress.line2 ?? null,
        shippingCity: data.shippingAddress.city,
        shippingState: data.shippingAddress.state,
        shippingPincode: data.shippingAddress.pincode,
        shippingCountry: data.shippingAddress.country,
        subtotalInPaise: subtotalPaise,
        deliveryInPaise: deliveryPaise,
        totalInPaise: totalInPaise,
        paymentMethod: data.paymentMethod,
        paymentStatus: 'pending',
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      for (const item of orderLineItems) {
        await tx.insert(orderItemsTable).values({
          orderId,
          productId: item.productId,
          quantity: item.quantity,
          snapshotPriceInPaise: item.snapshotPriceInPaise,
          snapshotTitle: item.snapshotTitle,
          snapshotImageUrl: item.snapshotImageUrl ?? null,
          createdAt: new Date(),
        });
      }
    });

    persistedInDb = true;
  } catch (dbErr) {
    if (dbErr instanceof OtpError) {
      res.status(dbErr.status).json({
        ok: false,
        error: { code: dbErr.code, message: dbErr.message },
      } satisfies ApiResponse<never>);
      return;
    }
    if (dbErr instanceof PaymentError) {
      res.status(dbErr.status).json({
        ok: false,
        error: { code: dbErr.code, message: dbErr.message },
      } satisfies ApiResponse<never>);
      return;
    }
    console.warn(
      '[Orders DB Persistence Warning] PostgreSQL storage failed:',
      (dbErr as Error).message,
    );
    if (process.env['NODE_ENV'] !== 'test') {
      res.status(500).json({
        ok: false,
        error: {
          code: 'DATABASE_ERROR',
          message: 'Failed to persist order to the database. Please try again.',
        },
      } satisfies ApiResponse<never>);
      return;
    }
  }

  // Always sync to cache ledger for ultra-fast reading and test isolation
  ordersMap.set(orderId, order);

  const responseBody: ApiResponse<Order & { persistedInDb?: boolean }> = {
    ok: true,
    data: {
      ...order,
      persistedInDb,
    },
  };

  res.status(201).json(responseBody);
});

/**
 * GET /api/orders
 * Retrieves orders scoped strictly to the authenticated buyer, or all orders for admins.
 */
ordersRouter.get('/', requireAuth, async (req: Request, res: Response) => {
  const authUser = req.user!;
  const isAdmin = isAdminRole(authUser.role);

  try {
    if (isAdmin || isValidUuid(authUser.id)) {
      const dbOrders = isAdmin
        ? await db.select().from(ordersTable).orderBy(desc(ordersTable.createdAt))
        : await db
            .select()
            .from(ordersTable)
            .where(eq(ordersTable.buyerId, authUser.id))
            .orderBy(desc(ordersTable.createdAt));

      if (dbOrders && dbOrders.length > 0) {
        const allOrders: Order[] = [];
        for (const o of dbOrders) {
          const items = await db
            .select()
            .from(orderItemsTable)
            .where(eq(orderItemsTable.orderId, o.id));
          allOrders.push({
            id: o.id,
            buyerId: o.buyerId ?? 'guest-buyer',
            status: o.status as OrderStatus,
            paymentMethod: o.paymentMethod,
            paymentStatus: o.paymentStatus as 'pending' | 'paid' | 'failed' | 'refunded',
            lineItems: items.map((i) => ({
              productId: i.productId ?? '',
              quantity: i.quantity,
              snapshotPriceInPaise: i.snapshotPriceInPaise,
              snapshotTitle: i.snapshotTitle,
              snapshotImageUrl: i.snapshotImageUrl,
            })),
            shippingAddress: {
              line1: o.shippingAddressLine1,
              line2: o.shippingAddressLine2 ?? undefined,
              city: o.shippingCity,
              state: o.shippingState,
              pincode: o.shippingPincode,
              country: o.shippingCountry,
            },
            totalInPaise: o.totalInPaise,
            createdAt: o.createdAt.toISOString(),
            updatedAt: o.updatedAt.toISOString(),
          });
        }

        res.json({ ok: true, data: allOrders });
        return;
      }

      if (process.env['NODE_ENV'] !== 'test') {
        res.json({ ok: true, data: [] });
        return;
      }
    }
  } catch (err) {
    console.warn('[Orders DB Query Warning]', (err as Error).message);
    if (process.env['NODE_ENV'] !== 'test') {
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to retrieve orders from database.' },
      } satisfies ApiResponse<never>);
      return;
    }
  }

  // Test-only in-memory ledger fallback, strictly scoped to owner or admin
  if (process.env['NODE_ENV'] !== 'test') {
    res.json({ ok: true, data: [] });
    return;
  }

  const ordersList = Array.from(ordersMap.values());
  const filtered = isAdmin ? ordersList : ordersList.filter((o) => o.buyerId === authUser.id);

  res.json({
    ok: true,
    data: filtered,
  });
});

const artisanOrderQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
  status: z
    .enum(['pending', 'confirmed', 'shipped', 'delivered', 'cancelled', 'refunded', 'all'])
    .default('all'),
});

const artisanOrderStatusSchema = z
  .object({
    status: z.enum(['shipped']),
  })
  .strict();

export interface ArtisanOrderSummary {
  readonly id: string;
  readonly status: OrderStatus;
  readonly paymentMethod: string;
  readonly paymentStatus: 'pending' | 'paid' | 'failed' | 'refunded';
  readonly shippingDestination: {
    readonly recipientName: string;
    readonly city: string;
    readonly state: string;
    readonly pincode: string;
    readonly country: string;
  };
  readonly lineItems: OrderLineItem[];
  readonly artisanSubtotalInPaise: number;
  readonly isMultiArtisanOrder: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * GET /api/orders/artisan/mine
 * Lists orders containing at least one product owned by the authenticated approved artisan.
 * Filters out other artisans' line items and omits sensitive buyer contact/payment PII.
 */
ordersRouter.get(
  '/artisan/mine',
  requireAuth,
  requireExactRole('artisan'),
  async (req: Request, res: Response) => {
    const parsedQuery = artisanOrderQuerySchema.safeParse(req.query);
    if (!parsedQuery.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid artisan order query parameters.',
          details: parsedQuery.error.flatten().fieldErrors,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    const { page, pageSize, status } = parsedQuery.data;
    const authUser = req.user!;

    if (!isValidUuid(authUser.id)) {
      res.status(403).json({
        ok: false,
        error: {
          code: 'FORBIDDEN',
          message: 'An approved artisan workshop profile is required to view artisan orders.',
        },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const [artisanProfile] = await db
        .select()
        .from(artisanProfilesTable)
        .where(eq(artisanProfilesTable.userId, authUser.id));

      if (!artisanProfile || artisanProfile.approvalStatus !== 'approved') {
        res.status(403).json({
          ok: false,
          error: {
            code: 'FORBIDDEN',
            message: 'An approved artisan workshop profile is required to view artisan orders.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      const ownedProducts = await db
        .select({ id: productsTable.id })
        .from(productsTable)
        .where(eq(productsTable.artisanId, artisanProfile.id));

      const ownedProductIds = new Set(ownedProducts.map((p) => p.id));
      if (ownedProductIds.size === 0) {
        res.json({
          ok: true,
          data: { items: [], total: 0, page, pageSize, hasNextPage: false },
        });
        return;
      }

      const matchingItems = await db
        .select({ orderId: orderItemsTable.orderId })
        .from(orderItemsTable)
        .where(inArray(orderItemsTable.productId, Array.from(ownedProductIds)));

      const matchingOrderIds = Array.from(new Set(matchingItems.map((i) => i.orderId)));
      if (matchingOrderIds.length === 0) {
        res.json({
          ok: true,
          data: { items: [], total: 0, page, pageSize, hasNextPage: false },
        });
        return;
      }

      const orderRows = await db
        .select()
        .from(ordersTable)
        .where(inArray(ordersTable.id, matchingOrderIds))
        .orderBy(desc(ordersTable.createdAt));

      const filteredOrders =
        status === 'all' ? orderRows : orderRows.filter((o) => o.status === status);

      const total = filteredOrders.length;
      const offset = (page - 1) * pageSize;
      const pagedOrders = filteredOrders.slice(offset, offset + pageSize);
      const pagedIds = pagedOrders.map((o) => o.id);

      const allItemsForPage =
        pagedIds.length > 0
          ? await db
              .select()
              .from(orderItemsTable)
              .where(inArray(orderItemsTable.orderId, pagedIds))
          : [];

      const itemsByOrder = new Map<string, typeof allItemsForPage>();
      for (const item of allItemsForPage) {
        const list = itemsByOrder.get(item.orderId) ?? [];
        list.push(item);
        itemsByOrder.set(item.orderId, list);
      }

      const summaries: ArtisanOrderSummary[] = pagedOrders.map((o) => {
        const orderAllItems = itemsByOrder.get(o.id) ?? [];
        const ownItems = orderAllItems.filter(
          (i) => i.productId !== null && ownedProductIds.has(i.productId),
        );
        const isMultiArtisanOrder = orderAllItems.some(
          (i) => i.productId === null || !ownedProductIds.has(i.productId),
        );
        const artisanSubtotalInPaise = ownItems.reduce(
          (sum, i) => sum + i.snapshotPriceInPaise * i.quantity,
          0,
        );

        return {
          id: o.id,
          status: o.status as OrderStatus,
          paymentMethod: o.paymentMethod,
          paymentStatus: o.paymentStatus as 'pending' | 'paid' | 'failed' | 'refunded',
          shippingDestination: {
            recipientName: o.buyerName,
            city: o.shippingCity,
            state: o.shippingState,
            pincode: o.shippingPincode,
            country: o.shippingCountry,
          },
          lineItems: ownItems.map((i) => ({
            productId: i.productId ?? '',
            quantity: i.quantity,
            snapshotPriceInPaise: i.snapshotPriceInPaise,
            snapshotTitle: i.snapshotTitle,
            snapshotImageUrl: i.snapshotImageUrl,
          })),
          artisanSubtotalInPaise,
          isMultiArtisanOrder,
          createdAt: o.createdAt.toISOString(),
          updatedAt: o.updatedAt.toISOString(),
        };
      });

      res.json({
        ok: true,
        data: {
          items: summaries,
          total,
          page,
          pageSize,
          hasNextPage: offset + pagedOrders.length < total,
        },
      });
    } catch (err) {
      console.error('[Artisan Orders Query Error]', (err as Error).message);
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to retrieve artisan orders.' },
      } satisfies ApiResponse<never>);
    }
  },
);

/**
 * PATCH /api/orders/artisan/:id/status
 * Allows an approved artisan to mark a single-artisan confirmed order as 'shipped'.
 * Rejects multi-artisan orders with 409 Conflict until item-level fulfilment status exists.
 */
ordersRouter.patch(
  '/artisan/:id/status',
  requireAuth,
  requireExactRole('artisan'),
  async (req: Request, res: Response) => {
    const parsed = artisanOrderStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid artisan order status update payload.',
          details: parsed.error.flatten().fieldErrors,
        },
      } satisfies ApiResponse<never>);
      return;
    }

    const authUser = req.user!;
    const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';

    if (!isValidUuid(authUser.id)) {
      res.status(403).json({
        ok: false,
        error: {
          code: 'FORBIDDEN',
          message: 'An approved artisan workshop profile is required to update order status.',
        },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const [artisanProfile] = await db
        .select()
        .from(artisanProfilesTable)
        .where(eq(artisanProfilesTable.userId, authUser.id));

      if (!artisanProfile || artisanProfile.approvalStatus !== 'approved') {
        res.status(403).json({
          ok: false,
          error: {
            code: 'FORBIDDEN',
            message: 'An approved artisan workshop profile is required to update order status.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      const [existing] = await db.select().from(ordersTable).where(eq(ordersTable.id, id));
      if (!existing) {
        res.status(404).json({
          ok: false,
          error: { code: 'ORDER_NOT_FOUND', message: `Order "${id}" was not found.` },
        } satisfies ApiResponse<never>);
        return;
      }

      const allItems = await db
        .select()
        .from(orderItemsTable)
        .where(eq(orderItemsTable.orderId, id));

      const ownedProducts = await db
        .select({ id: productsTable.id })
        .from(productsTable)
        .where(eq(productsTable.artisanId, artisanProfile.id));
      const ownedProductIds = new Set(ownedProducts.map((p) => p.id));

      const hasOwnedItem = allItems.some(
        (i) => i.productId !== null && ownedProductIds.has(i.productId),
      );
      if (!hasOwnedItem) {
        res.status(403).json({
          ok: false,
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission to update this order.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      const isMultiArtisanOrder = allItems.some(
        (i) => i.productId === null || !ownedProductIds.has(i.productId),
      );
      if (isMultiArtisanOrder) {
        res.status(409).json({
          ok: false,
          error: {
            code: 'MULTI_ARTISAN_ORDER_REQUIRES_ITEM_FULFILMENT',
            message:
              'Multi-artisan orders cannot be transitioned at the whole-order level by a single artisan.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      if (existing.status !== 'confirmed') {
        res.status(400).json({
          ok: false,
          error: {
            code: 'INVALID_ORDER_STATE',
            message: `Order in status "${existing.status}" cannot be marked as shipped.`,
          },
        } satisfies ApiResponse<never>);
        return;
      }

      if (existing.paymentMethod !== 'cod' && existing.paymentStatus !== 'paid') {
        res.status(400).json({
          ok: false,
          error: {
            code: 'PAYMENT_REQUIRED',
            message: 'Online orders cannot be marked shipped before payment is paid.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      const targetAuditUuid = isValidUuid(id)
        ? id
        : (() => {
            const hex = createHash('sha256').update(`order:${id}`).digest('hex');
            return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
          })();

      const updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(ordersTable)
          .set({ status: parsed.data.status, updatedAt: new Date() })
          .where(and(eq(ordersTable.id, id), eq(ordersTable.status, 'confirmed')))
          .returning();

        if (!row) return null;

        await tx.insert(adminAuditLogsTable).values({
          id: randomUUID(),
          actorId: authUser.id,
          action: 'ARTISAN_SHIP_ORDER',
          targetEntity: 'order',
          targetId: targetAuditUuid,
          previousState: JSON.stringify({ status: existing.status }),
          newState: JSON.stringify({ status: row.status }),
          ipAddress: req.ip ?? null,
          userAgent: req.get('user-agent') ?? null,
        });

        return row;
      });

      if (!updated) {
        res.status(409).json({
          ok: false,
          error: {
            code: 'ORDER_STATE_CONFLICT',
            message: 'Order state changed concurrently; please refresh and try again.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      res.json({
        ok: true,
        data: {
          id: updated.id,
          status: updated.status as OrderStatus,
          updatedAt: updated.updatedAt.toISOString(),
        },
      });
    } catch (err) {
      console.error('[Artisan Order Status Update Error]', (err as Error).message);
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to update artisan order status.' },
      } satisfies ApiResponse<never>);
    }
  },
);

/**
 * GET /api/orders/:id
 * Retrieves a single order if owned by the authenticated user or requested by an admin.
 */
ordersRouter.get('/:id', requireAuth, async (req: Request, res: Response) => {
  const authUser = req.user!;
  const isAdmin = isAdminRole(authUser.role);
  const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';

  // Attempt database retrieval
  try {
    const [dbOrder] = await db.select().from(ordersTable).where(eq(ordersTable.id, id));
    if (dbOrder) {
      if (!isAdmin && dbOrder.buyerId !== authUser.id) {
        res.status(403).json({
          ok: false,
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission to access this order.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      const dbItems = await db.select().from(orderItemsTable).where(eq(orderItemsTable.orderId, id));
      const order: Order = {
        id: dbOrder.id,
        buyerId: dbOrder.buyerId ?? 'guest-buyer',
        status: dbOrder.status as OrderStatus,
        paymentMethod: dbOrder.paymentMethod,
        paymentStatus: dbOrder.paymentStatus as 'pending' | 'paid' | 'failed' | 'refunded',
        lineItems: dbItems.map((item) => ({
          productId: item.productId ?? '',
          quantity: item.quantity,
          snapshotPriceInPaise: item.snapshotPriceInPaise,
          snapshotTitle: item.snapshotTitle,
          snapshotImageUrl: item.snapshotImageUrl,
        })),
        shippingAddress: {
          line1: dbOrder.shippingAddressLine1,
          line2: dbOrder.shippingAddressLine2 ?? undefined,
          city: dbOrder.shippingCity,
          state: dbOrder.shippingState,
          pincode: dbOrder.shippingPincode,
          country: dbOrder.shippingCountry,
        },
        totalInPaise: dbOrder.totalInPaise,
        createdAt: dbOrder.createdAt.toISOString(),
        updatedAt: dbOrder.updatedAt.toISOString(),
      };

      res.json({ ok: true, data: order });
      return;
    }
  } catch (err) {
    console.warn('[Orders DB Query Warning]', (err as Error).message);
    if (process.env['NODE_ENV'] !== 'test') {
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to retrieve order from database.' },
      } satisfies ApiResponse<never>);
      return;
    }
  }

  // Fallback to in-memory ledger in test environment only
  const cachedOrder = process.env['NODE_ENV'] === 'test' ? ordersMap.get(id) : undefined;
  if (!cachedOrder) {
    const errorBody: ApiResponse<never> = {
      ok: false,
      error: {
        code: 'ORDER_NOT_FOUND',
        message: `Order with ID "${id}" was not found.`,
      },
    };
    res.status(404).json(errorBody);
    return;
  }

  if (!isAdmin && cachedOrder.buyerId !== authUser.id) {
    res.status(403).json({
      ok: false,
      error: {
        code: 'FORBIDDEN',
        message: 'You do not have permission to access this order.',
      },
    } satisfies ApiResponse<never>);
    return;
  }

  const responseBody: ApiResponse<Order> = {
    ok: true,
    data: cachedOrder,
  };

  res.json(responseBody);
});

/**
 * POST /api/orders/:id/cancel
 * Cancels an eligible ('pending' or 'confirmed') order owned by the buyer (or admin)
 * and atomically restores reserved inventory in PostgreSQL.
 */
ordersRouter.post('/:id/cancel', requireAuth, async (req: Request, res: Response) => {
  const authUser = req.user!;
  const isAdmin = isAdminRole(authUser.role);
  const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';

  try {
    const [dbOrder] = await db.select().from(ordersTable).where(eq(ordersTable.id, id));
    if (dbOrder) {
      if (!isAdmin && dbOrder.buyerId !== authUser.id) {
        res.status(403).json({
          ok: false,
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have permission to cancel this order.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      if (dbOrder.paymentStatus === 'paid') {
        res.status(400).json({
          ok: false,
          error: {
            code: 'REFUND_REQUIRED',
            message: 'Paid orders cannot be cancelled directly without an authorized refund flow.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      if (dbOrder.status !== 'pending' && dbOrder.status !== 'confirmed') {
        res.status(400).json({
          ok: false,
          error: {
            code: 'INVALID_ORDER_STATE',
            message: `Order in status "${dbOrder.status}" cannot be cancelled.`,
          },
        } satisfies ApiResponse<never>);
        return;
      }

      const dbItems = await db
        .select()
        .from(orderItemsTable)
        .where(eq(orderItemsTable.orderId, id));

      const updatedOrder = await db.transaction(async (tx) => {
        const [cancelled] = await tx
          .update(ordersTable)
          .set({
            status: 'cancelled',
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(ordersTable.id, id),
              inArray(ordersTable.status, ['pending', 'confirmed']),
              eq(ordersTable.paymentStatus, 'pending'),
            ),
          )
          .returning();

        if (!cancelled) {
          return null;
        }

        await paymentsService.restoreInventoryInTx(
          tx,
          dbItems.map((i) => ({ productId: i.productId, quantity: i.quantity })),
        );

        return cancelled;
      });

      if (!updatedOrder) {
        res.status(409).json({
          ok: false,
          error: {
            code: 'CONFLICT',
            message: 'Order state changed concurrently and could not be cancelled.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      const order: Order = {
        id: updatedOrder.id,
        buyerId: updatedOrder.buyerId ?? 'guest-buyer',
        status: updatedOrder.status as OrderStatus,
        paymentMethod: updatedOrder.paymentMethod,
        paymentStatus: updatedOrder.paymentStatus as 'pending' | 'paid' | 'failed' | 'refunded',
        lineItems: dbItems.map((item) => ({
          productId: item.productId ?? '',
          quantity: item.quantity,
          snapshotPriceInPaise: item.snapshotPriceInPaise,
          snapshotTitle: item.snapshotTitle,
          snapshotImageUrl: item.snapshotImageUrl,
        })),
        shippingAddress: {
          line1: updatedOrder.shippingAddressLine1,
          line2: updatedOrder.shippingAddressLine2 ?? undefined,
          city: updatedOrder.shippingCity,
          state: updatedOrder.shippingState,
          pincode: updatedOrder.shippingPincode,
          country: updatedOrder.shippingCountry,
        },
        totalInPaise: updatedOrder.totalInPaise,
        createdAt: updatedOrder.createdAt.toISOString(),
        updatedAt: updatedOrder.updatedAt.toISOString(),
      };

      ordersMap.set(id, order);
      res.json({ ok: true, data: order } satisfies ApiResponse<Order>);
      return;
    }
  } catch (err) {
    console.error('[Orders Cancel Error]', (err as Error).message);
    if (process.env['NODE_ENV'] !== 'test') {
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to cancel order.' },
      } satisfies ApiResponse<never>);
      return;
    }
  }

  const cachedOrder = process.env['NODE_ENV'] === 'test' ? ordersMap.get(id) : undefined;
  if (!cachedOrder) {
    res.status(404).json({
      ok: false,
      error: { code: 'ORDER_NOT_FOUND', message: `Order with ID "${id}" was not found.` },
    } satisfies ApiResponse<never>);
    return;
  }

  if (!isAdmin && cachedOrder.buyerId !== authUser.id) {
    res.status(403).json({
      ok: false,
      error: { code: 'FORBIDDEN', message: 'You do not have permission to cancel this order.' },
    } satisfies ApiResponse<never>);
    return;
  }

  if (cachedOrder.paymentStatus === 'paid') {
    res.status(400).json({
      ok: false,
      error: {
        code: 'REFUND_REQUIRED',
        message: 'Paid orders cannot be cancelled directly without an authorized refund flow.',
      },
    } satisfies ApiResponse<never>);
    return;
  }

  if (cachedOrder.status !== 'pending' && cachedOrder.status !== 'confirmed') {
    res.status(400).json({
      ok: false,
      error: {
        code: 'INVALID_ORDER_STATE',
        message: `Order in status "${cachedOrder.status}" cannot be cancelled.`,
      },
    } satisfies ApiResponse<never>);
    return;
  }

  const cancelledOrder: Order = {
    ...cachedOrder,
    status: 'cancelled',
    updatedAt: new Date().toISOString(),
  };
  ordersMap.set(id, cancelledOrder);
  res.json({ ok: true, data: cancelledOrder } satisfies ApiResponse<Order>);
});
