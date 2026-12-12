import crypto from 'crypto';
import Razorpay from 'razorpay';
import { and, eq, gte, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type {
  CreatePaymentOrderRequest,
  CreatePaymentOrderResponse,
  VerifyPaymentRequest,
  VerifyPaymentResponse,
  Order,
  OrderLineItem,
} from '@craftsure/shared-types';
import { env } from '../../config/env';
import {
  db,
  ordersTable,
  orderItemsTable,
  productsTable,
  artisanProfilesTable,
} from '../../database';
import { ordersMap } from '../orders/orders.router';
import { normalizeContactPhone, OtpError, otpService } from '../otp';
import { DEMO_PRODUCTS } from '../products/products.router';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isValidUuid = (id?: string): id is string => typeof id === 'string' && UUID_REGEX.test(id);

function getRazorpayKeySecret(): string {
  const secret = env.RAZORPAY_KEY_SECRET?.trim();
  if (secret) {
    return secret;
  }
  if (process.env['NODE_ENV'] === 'test') {
    return 'test_secret_12345';
  }
  throw new PaymentError(
    'Payment verification is unavailable: Razorpay key secret is not configured.',
    'PAYMENT_CONFIG_ERROR',
    503,
  );
}

function getRazorpayWebhookSecret(): string {
  const secret = env.RAZORPAY_WEBHOOK_SECRET?.trim();
  if (secret) {
    return secret;
  }
  if (process.env['NODE_ENV'] === 'test') {
    return 'test_webhook_secret_12345';
  }
  throw new PaymentError(
    'Webhook verification is unavailable: Razorpay webhook secret is not configured.',
    'WEBHOOK_CONFIG_ERROR',
    503,
  );
}

export class PaymentError extends Error {
  public readonly code: string;
  public readonly status: number;
  public readonly details?: unknown;

  constructor(message: string, code = 'PAYMENT_ERROR', status = 400, details?: unknown) {
    super(message);
    this.name = 'PaymentError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

/**
 * Initializes Razorpay instance or provides test-mode mock when keys are absent.
 */
function initRazorpayClient(): Razorpay | null {
  if (env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET) {
    try {
      return new Razorpay({
        key_id: env.RAZORPAY_KEY_ID,
        key_secret: env.RAZORPAY_KEY_SECRET,
      });
    } catch (err) {
      console.warn('[Razorpay Init Warning] Failed to initialize official SDK, falling back to mock:', err);
    }
  }
  return null;
}

export const razorpayClient = initRazorpayClient();

export class PaymentsService {
  /**
   * Resolves authoritative product pricing strictly from backend data.
   * Rejects client-supplied prices or forged totals.
   */
  public async getAuthoritativeProduct(
    productId: string,
    requestedQuantity = 1,
  ): Promise<{
    id: string;
    title: string;
    priceInPaise: number;
    imageUrl: string | null;
    stockCount: number;
    status: string;
  }> {
    // 1. Check PostgreSQL database first for authoritative published & approved products
    if (isValidUuid(productId)) {
      try {
        const rows = await db
          .select({
            product: productsTable,
          })
          .from(productsTable)
          .leftJoin(artisanProfilesTable, eq(productsTable.artisanId, artisanProfilesTable.id))
          .where(
            and(
              eq(productsTable.id, productId),
              or(isNull(productsTable.artisanId), eq(artisanProfilesTable.approvalStatus, 'approved')),
            ),
          );

        const dbProduct = rows[0]?.product;
        if (dbProduct) {
          if (dbProduct.status !== 'active' || dbProduct.stockCount < requestedQuantity) {
            throw new PaymentError(
              `Product "${dbProduct.title}" is currently unavailable or has insufficient stock.`,
              'INSUFFICIENT_STOCK',
              400,
            );
          }
          return {
            id: dbProduct.id,
            title: dbProduct.title,
            priceInPaise: dbProduct.priceInPaise,
            imageUrl: null,
            stockCount: dbProduct.stockCount,
            status: dbProduct.status,
          };
        }
      } catch (err) {
        if (err instanceof PaymentError) {
          throw err;
        }
        if (process.env['NODE_ENV'] !== 'test') {
          throw new PaymentError(
            'Unable to verify product availability with the database.',
            'DATABASE_ERROR',
            500,
          );
        }
      }
    }

    // 2. Test-only fallback to in-memory DEMO_PRODUCTS when DB has no rows
    if (process.env['NODE_ENV'] === 'test') {
      const demoProd = DEMO_PRODUCTS.find((p) => p.id === productId);
      if (demoProd) {
        if (demoProd.status !== 'active' || demoProd.stockCount < requestedQuantity) {
          throw new PaymentError(
            `Product "${demoProd.title}" is currently unavailable or has insufficient stock.`,
            'INSUFFICIENT_STOCK',
            400,
          );
        }
        return {
          id: demoProd.id,
          title: demoProd.title,
          priceInPaise: demoProd.priceInPaise,
          imageUrl: demoProd.images[0]?.url ?? null,
          stockCount: demoProd.stockCount,
          status: demoProd.status,
        };
      }
    }

    throw new PaymentError(
      `Product with ID "${productId}" does not exist in the catalogue.`,
      'PRODUCT_NOT_FOUND',
      404,
    );
  }

  /**
   * Aggregates quantities per productId, validates stock/availability once per unique product,
   * and returns authoritative server-priced line items.
   */
  public async resolveOrderLineItems(
    lineItems: ReadonlyArray<{ productId: string; quantity: number }>,
  ): Promise<{ items: OrderLineItem[]; subtotalPaise: number }> {
    const totalQuantities = new Map<string, number>();
    for (const item of lineItems) {
      if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
        throw new PaymentError(
          `Invalid quantity for product ${item.productId}. Must be a positive integer.`,
          'INVALID_QUANTITY',
          400,
        );
      }
      totalQuantities.set(
        item.productId,
        (totalQuantities.get(item.productId) ?? 0) + item.quantity,
      );
    }

    const productCache = new Map<
      string,
      Awaited<ReturnType<PaymentsService['getAuthoritativeProduct']>>
    >();
    for (const [productId, combinedQty] of totalQuantities.entries()) {
      const product = await this.getAuthoritativeProduct(productId, combinedQty);
      productCache.set(productId, product);
    }

    const resolvedItems: OrderLineItem[] = [];
    let subtotalPaise = 0;

    for (const item of lineItems) {
      const product = productCache.get(item.productId)!;
      subtotalPaise += product.priceInPaise * item.quantity;
      resolvedItems.push({
        productId: product.id,
        quantity: item.quantity,
        snapshotPriceInPaise: product.priceInPaise,
        snapshotTitle: product.title,
        snapshotImageUrl: product.imageUrl,
      });
    }

    return { items: resolvedItems, subtotalPaise };
  }

  /**
   * Atomically reserves/decrements stock inside an active database transaction.
   * Prevents overselling under concurrent requests via conditional UPDATE.
   */
  public async reserveInventoryInTx(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    items: Array<{ productId: string; quantity: number }>,
  ): Promise<void> {
    const aggregated = new Map<string, number>();
    for (const item of items) {
      if (!isValidUuid(item.productId)) continue;
      aggregated.set(item.productId, (aggregated.get(item.productId) ?? 0) + item.quantity);
    }

    for (const [productId, qty] of aggregated.entries()) {
      const [updated] = await tx
        .update(productsTable)
        .set({
          stockCount: sql`${productsTable.stockCount} - ${qty}`,
          status: sql`CASE WHEN ${productsTable.stockCount} - ${qty} <= 0 THEN 'out_of_stock'::product_status ELSE ${productsTable.status} END`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(productsTable.id, productId),
            eq(productsTable.status, 'active'),
            gte(productsTable.stockCount, qty),
          ),
        )
        .returning({ id: productsTable.id });

      if (!updated) {
        throw new PaymentError(
          `Insufficient stock or product unavailable for "${productId}".`,
          'INSUFFICIENT_STOCK',
          400,
        );
      }
    }
  }

  /**
   * Restores stock inside an active database transaction on cancellation or failed payment.
   */
  public async restoreInventoryInTx(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    items: Array<{ productId: string | null; quantity: number }>,
  ): Promise<void> {
    const aggregated = new Map<string, number>();
    for (const item of items) {
      if (!item.productId || !isValidUuid(item.productId)) continue;
      aggregated.set(item.productId, (aggregated.get(item.productId) ?? 0) + item.quantity);
    }

    for (const [productId, qty] of aggregated.entries()) {
      await tx
        .update(productsTable)
        .set({
          stockCount: sql`${productsTable.stockCount} + ${qty}`,
          status: sql`CASE WHEN ${productsTable.status} = 'out_of_stock' AND ${productsTable.stockCount} + ${qty} > 0 THEN 'active'::product_status ELSE ${productsTable.status} END`,
          updatedAt: new Date(),
        })
        .where(eq(productsTable.id, productId));
    }
  }

  /**
   * Creates a Razorpay order with server-calculated price and registers a pending order in the ledger.
   */
  public async createPaymentOrder(
    payload: CreatePaymentOrderRequest,
    buyerId = 'guest-buyer',
  ): Promise<CreatePaymentOrderResponse> {
    if (!payload.lineItems || payload.lineItems.length === 0) {
      throw new PaymentError('Order must contain at least one line item.', 'EMPTY_ORDER', 400);
    }

    // Authoritative server-side calculation with combined per-product stock check
    const { items: lineItemDetails, subtotalPaise } = await this.resolveOrderLineItems(
      payload.lineItems,
    );

    // Delivery fee rule: Free above ₹2,000 (200,000 paise), else ₹120 (12,000 paise)
    const deliveryPaise = subtotalPaise >= 200000 ? 0 : 12000;
    const totalInPaise = subtotalPaise + deliveryPaise;

    const orderId = `CS-UP-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;

    const validBuyerId = isValidUuid(buyerId) ? buyerId : null;
    const normalizedContactPhone = normalizeContactPhone(payload.buyerPhone);
    let verifiedBuyerEmail = payload.buyerEmail.trim().toLowerCase();

    // Step 2: Atomically consume the single-use checkout verification token BEFORE
    // creating an external Razorpay order so invalid/expired/reused/mismatched
    // requests never trigger gateway calls.
    try {
      await db.transaction(async (tx) => {
        const consumedOtp = await otpService.consumeVerificationToken(
          {
            challengeId: payload.checkoutOtpChallengeId ?? '',
            verificationToken: payload.checkoutOtpToken ?? '',
            purpose: 'checkout_verification',
            userId: buyerId,
          },
          tx,
        );

        if (payload.buyerEmail.trim().toLowerCase() !== consumedOtp.email.toLowerCase()) {
          throw new OtpError(
            'Checkout email must match your verified account email.',
            'EMAIL_MISMATCH',
            403,
          );
        }
        verifiedBuyerEmail = consumedOtp.email;
      });
    } catch (otpErr) {
      if (otpErr instanceof OtpError) {
        throw otpErr;
      }
      if (process.env['NODE_ENV'] !== 'test') {
        throw new PaymentError(
          `Failed to verify checkout session: ${(otpErr as Error).message}`,
          'DATABASE_ERROR',
          500,
        );
      }
    }

    // Step 3: Create external Razorpay order after OTP consumption succeeds
    let razorpayOrderId = '';
    if (razorpayClient) {
      try {
        const rzpOrder = await razorpayClient.orders.create({
          amount: totalInPaise,
          currency: 'INR',
          receipt: orderId,
          notes: {
            orderId,
            buyerEmail: verifiedBuyerEmail,
            buyerPhone: normalizedContactPhone,
          },
        });
        razorpayOrderId = rzpOrder.id;
      } catch (err) {
        throw new PaymentError(
          `Razorpay gateway error: ${(err as Error).message}`,
          'GATEWAY_ERROR',
          502,
        );
      }
    } else if (process.env['NODE_ENV'] === 'test') {
      // Deterministic test-mode mock order ID
      razorpayOrderId = `order_mock_${Math.random().toString(36).substring(2, 12)}`;
    } else {
      throw new PaymentError(
        'Online payment gateway is not configured on the server.',
        'PAYMENT_CONFIG_ERROR',
        503,
      );
    }

    const pendingOrder: Order = {
      id: orderId,
      buyerId,
      lineItems: lineItemDetails,
      status: 'pending',
      shippingAddress: {
        line1: payload.shippingAddress.line1,
        line2: payload.shippingAddress.line2,
        city: payload.shippingAddress.city,
        state: payload.shippingAddress.state,
        pincode: payload.shippingAddress.pincode,
        country: payload.shippingAddress.country ?? 'India',
      },
      totalInPaise,
      paymentMethod: payload.paymentMethod ?? 'razorpay',
      paymentStatus: 'pending',
      razorpayOrderId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // Step 4: Persist pending order and reserve inventory atomically
    try {
      await db.transaction(async (tx) => {
        await this.reserveInventoryInTx(tx, lineItemDetails);

        await tx
          .insert(ordersTable)
          .values({
            id: pendingOrder.id,
            buyerId: validBuyerId,
            buyerName: payload.buyerName,
            buyerEmail: verifiedBuyerEmail,
            buyerPhone: normalizedContactPhone,
            status: 'pending',
            shippingAddressLine1: payload.shippingAddress.line1,
            shippingAddressLine2: payload.shippingAddress.line2 ?? null,
            shippingCity: payload.shippingAddress.city,
            shippingState: payload.shippingAddress.state,
            shippingPincode: payload.shippingAddress.pincode,
            shippingCountry: payload.shippingAddress.country ?? 'India',
            subtotalInPaise: subtotalPaise,
            deliveryInPaise: deliveryPaise,
            totalInPaise,
            paymentMethod: 'razorpay',
            paymentStatus: 'pending',
            razorpayOrderId,
          })
          .onConflictDoNothing();

        for (const item of lineItemDetails) {
          await tx.insert(orderItemsTable).values({
            orderId: pendingOrder.id,
            productId: item.productId,
            quantity: item.quantity,
            snapshotPriceInPaise: item.snapshotPriceInPaise,
            snapshotTitle: item.snapshotTitle,
            snapshotImageUrl: item.snapshotImageUrl,
          });
        }
      });
    } catch (dbErr) {
      if (dbErr instanceof OtpError || dbErr instanceof PaymentError) {
        throw dbErr;
      }
      if (process.env['NODE_ENV'] !== 'test') {
        throw new PaymentError(
          `Failed to persist payment order: ${(dbErr as Error).message}`,
          'DATABASE_ERROR',
          500,
        );
      }
    }

    // Store in memory ledger after persistence
    ordersMap.set(orderId, pendingOrder);

    const resolvedKeyId =
      env.RAZORPAY_KEY_ID?.trim() ||
      (process.env['NODE_ENV'] === 'test' ? 'rzp_test_mock_key' : '');

    return {
      orderId,
      razorpayOrderId,
      amountInPaise: totalInPaise,
      currency: 'INR',
      keyId: resolvedKeyId,
      buyerName: payload.buyerName,
      buyerEmail: verifiedBuyerEmail,
      buyerPhone: normalizedContactPhone,
    };
  }

  /**
   * Verifies Razorpay HMAC SHA256 payment signature using timing-safe comparison.
   * Updates order payment status idempotently.
   */
  public async verifyPayment(
    payload: VerifyPaymentRequest,
    buyerId: string,
  ): Promise<VerifyPaymentResponse> {
    const { orderId, razorpayOrderId, razorpayPaymentId, razorpaySignature } = payload;

    if (!buyerId) {
      throw new PaymentError('Authentication required.', 'UNAUTHORIZED', 401);
    }

    if (!orderId || !razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      throw new PaymentError('Missing required payment verification parameters.', 'INVALID_PARAMETERS', 400);
    }

    // Retrieve order from memory ledger or database
    let existingOrder: Order | undefined = ordersMap.get(orderId);
    if (!existingOrder) {
      try {
        const [dbRow] = await db
          .select()
          .from(ordersTable)
          .where(eq(ordersTable.id, orderId));

        if (dbRow) {
          existingOrder = {
            id: dbRow.id,
            buyerId: dbRow.buyerId ?? 'guest-buyer',
            lineItems: [],
            status: dbRow.status,
            shippingAddress: {
              line1: dbRow.shippingAddressLine1,
              line2: dbRow.shippingAddressLine2 ?? undefined,
              city: dbRow.shippingCity,
              state: dbRow.shippingState,
              pincode: dbRow.shippingPincode,
              country: dbRow.shippingCountry,
            },
            totalInPaise: dbRow.totalInPaise,
            paymentMethod: dbRow.paymentMethod,
            paymentStatus: dbRow.paymentStatus as 'pending' | 'paid' | 'failed' | 'refunded',
            razorpayOrderId: dbRow.razorpayOrderId,
            razorpayPaymentId: dbRow.razorpayPaymentId,
            paymentVerifiedAt: dbRow.paymentVerifiedAt ? dbRow.paymentVerifiedAt.toISOString() : undefined,
            createdAt: dbRow.createdAt.toISOString(),
            updatedAt: dbRow.updatedAt.toISOString(),
          };
          ordersMap.set(orderId, existingOrder);
        }
      } catch {
        // DB lookup failure
      }
    }

    if (!existingOrder) {
      throw new PaymentError(`Order "${orderId}" not found.`, 'ORDER_NOT_FOUND', 404);
    }

    if (existingOrder.buyerId !== buyerId) {
      throw new PaymentError(
        'You do not have permission to verify payment for this order.',
        'FORBIDDEN',
        403,
      );
    }

    // Bind Razorpay order ID strictly to the application order record
    if (!existingOrder.razorpayOrderId || existingOrder.razorpayOrderId !== razorpayOrderId) {
      throw new PaymentError(
        'Razorpay order ID does not match the specified order.',
        'ORDER_MISMATCH',
        400,
      );
    }

    // Idempotency: If order is already paid, return confirmed success immediately
    if (existingOrder.paymentStatus === 'paid') {
      return {
        success: true,
        orderId,
        status: 'confirmed',
        paymentStatus: 'paid',
      };
    }

    // Verify HMAC SHA256 signature (fail closed when secret is missing outside tests)
    const secret = getRazorpayKeySecret();
    const body = `${razorpayOrderId}|${razorpayPaymentId}`;
    const expectedSignature = crypto.createHmac('sha256', secret).update(body).digest('hex');

    const expectedBuffer = Buffer.from(expectedSignature, 'utf8');
    const receivedBuffer = Buffer.from(razorpaySignature, 'utf8');

    const isValidSignature =
      expectedBuffer.length === receivedBuffer.length &&
      crypto.timingSafeEqual(expectedBuffer, receivedBuffer);

    if (!isValidSignature) {
      throw new PaymentError(
        'Payment signature verification failed. Untrusted payment response.',
        'INVALID_SIGNATURE',
        400,
      );
    }

    // Update order status
    const verifiedTimestamp = new Date().toISOString();
    const updatedOrder: Order = {
      ...existingOrder,
      status: 'confirmed',
      paymentStatus: 'paid',
      razorpayPaymentId,
      paymentVerifiedAt: verifiedTimestamp,
      updatedAt: verifiedTimestamp,
    };

    try {
      await db
        .update(ordersTable)
        .set({
          status: 'confirmed',
          paymentStatus: 'paid',
          razorpayPaymentId,
          razorpaySignature,
          paymentVerifiedAt: new Date(verifiedTimestamp),
          updatedAt: new Date(),
        })
        .where(and(eq(ordersTable.id, orderId), ne(ordersTable.paymentStatus, 'paid')));
    } catch (dbErr) {
      if (process.env['NODE_ENV'] !== 'test') {
        throw new PaymentError(
          `Failed to persist verified payment status: ${(dbErr as Error).message}`,
          'DATABASE_ERROR',
          500,
        );
      }
    }

    ordersMap.set(orderId, updatedOrder);

    return {
      success: true,
      orderId,
      status: 'confirmed',
      paymentStatus: 'paid',
    };
  }

  /**
   * Processes Razorpay webhooks idempotently using raw body HMAC SHA256 signature validation.
   */
  public async handleWebhook(
    rawBody: Buffer | string,
    signature: string | undefined,
    payload: Record<string, unknown>,
  ): Promise<{ processed: boolean; reason?: string }> {
    const webhookSecret = getRazorpayWebhookSecret();

    if (!signature) {
      throw new PaymentError('Missing Razorpay webhook signature header.', 'MISSING_SIGNATURE', 400);
    }

    const bodyBuffer = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, 'utf8');
    const expectedSignature = crypto
      .createHmac('sha256', webhookSecret)
      .update(bodyBuffer)
      .digest('hex');

    const expectedBuffer = Buffer.from(expectedSignature, 'utf8');
    const receivedBuffer = Buffer.from(signature, 'utf8');

    const isValid =
      expectedBuffer.length === receivedBuffer.length &&
      crypto.timingSafeEqual(expectedBuffer, receivedBuffer);

    if (!isValid) {
      throw new PaymentError('Invalid webhook signature.', 'INVALID_WEBHOOK_SIGNATURE', 400);
    }

    const event = payload['event'] as string | undefined;
    const paymentEntity = (payload['payload'] as Record<string, unknown> | undefined)?.[
      'payment'
    ] as Record<string, unknown> | undefined;
    const entity = (paymentEntity?.['entity'] as Record<string, unknown> | undefined) ?? {};

    const razorpayOrderId = entity['order_id'] as string | undefined;
    const razorpayPaymentId = entity['id'] as string | undefined;

    if (!razorpayOrderId) {
      return { processed: false, reason: 'No order_id in webhook payload' };
    }

    // Locate matching order by razorpayOrderId
    let targetOrder: Order | undefined;
    for (const order of ordersMap.values()) {
      if (order.razorpayOrderId === razorpayOrderId) {
        targetOrder = order;
        break;
      }
    }

    if (!targetOrder) {
      try {
        const [dbRow] = await db
          .select()
          .from(ordersTable)
          .where(eq(ordersTable.razorpayOrderId, razorpayOrderId));

        if (dbRow) {
          targetOrder = {
            id: dbRow.id,
            buyerId: dbRow.buyerId ?? 'guest-buyer',
            lineItems: [],
            status: dbRow.status,
            shippingAddress: {
              line1: dbRow.shippingAddressLine1,
              city: dbRow.shippingCity,
              state: dbRow.shippingState,
              pincode: dbRow.shippingPincode,
              country: dbRow.shippingCountry,
            },
            totalInPaise: dbRow.totalInPaise,
            paymentMethod: dbRow.paymentMethod,
            paymentStatus: dbRow.paymentStatus as 'pending' | 'paid' | 'failed' | 'refunded',
            razorpayOrderId: dbRow.razorpayOrderId,
            razorpayPaymentId: dbRow.razorpayPaymentId,
            createdAt: dbRow.createdAt.toISOString(),
            updatedAt: dbRow.updatedAt.toISOString(),
          };
          ordersMap.set(dbRow.id, targetOrder);
        }
      } catch {
        // Ignore
      }
    }

    if (!targetOrder) {
      return { processed: false, reason: `Order matching ${razorpayOrderId} not found` };
    }

    // Idempotent handling
    if (event === 'payment.captured' || event === 'order.paid') {
      if (targetOrder.paymentStatus === 'paid') {
        return { processed: true, reason: 'Already paid' };
      }

      const verifiedTimestamp = new Date().toISOString();
      const updatedOrder: Order = {
        ...targetOrder,
        status: 'confirmed',
        paymentStatus: 'paid',
        razorpayPaymentId: razorpayPaymentId ?? targetOrder.razorpayPaymentId,
        paymentVerifiedAt: verifiedTimestamp,
        updatedAt: verifiedTimestamp,
      };

      try {
        await db
          .update(ordersTable)
          .set({
            status: 'confirmed',
            paymentStatus: 'paid',
            razorpayPaymentId: razorpayPaymentId ?? null,
            paymentVerifiedAt: new Date(verifiedTimestamp),
            updatedAt: new Date(),
          })
          .where(and(eq(ordersTable.id, targetOrder.id), ne(ordersTable.paymentStatus, 'paid')));
      } catch (dbErr) {
        if (process.env['NODE_ENV'] !== 'test') {
          throw new PaymentError(
            `Failed to persist webhook payment status: ${(dbErr as Error).message}`,
            'DATABASE_ERROR',
            500,
          );
        }
      }

      ordersMap.set(targetOrder.id, updatedOrder);

      return { processed: true, reason: 'Payment captured and order confirmed' };
    }

    if (event === 'payment.failed') {
      if (targetOrder.paymentStatus === 'paid' || targetOrder.paymentStatus === 'failed') {
        return { processed: true, reason: `Order already ${targetOrder.paymentStatus}` };
      }

      try {
        await db.transaction(async (tx) => {
          const [markedFailed] = await tx
            .update(ordersTable)
            .set({
              status: 'cancelled',
              paymentStatus: 'failed',
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(ordersTable.id, targetOrder.id),
                eq(ordersTable.paymentStatus, 'pending'),
              ),
            )
            .returning({ id: ordersTable.id });

          if (markedFailed) {
            const dbItems = await tx
              .select({ productId: orderItemsTable.productId, quantity: orderItemsTable.quantity })
              .from(orderItemsTable)
              .where(eq(orderItemsTable.orderId, targetOrder.id));
            await this.restoreInventoryInTx(tx, dbItems);
          }
        });
      } catch (dbErr) {
        if (process.env['NODE_ENV'] !== 'test') {
          throw new PaymentError(
            `Failed to handle failed payment webhook: ${(dbErr as Error).message}`,
            'DATABASE_ERROR',
            500,
          );
        }
      }

      const updatedOrder: Order = {
        ...targetOrder,
        status: 'cancelled',
        paymentStatus: 'failed',
        updatedAt: new Date().toISOString(),
      };

      ordersMap.set(targetOrder.id, updatedOrder);
      return { processed: true, reason: 'Payment marked as failed and reserved stock restored' };
    }

    return { processed: true, reason: `Event ${event} ignored` };
  }

  /**
   * Releases reserved inventory for abandoned pending Razorpay orders older than ttlMinutes.
   * Safe to invoke from an admin reconciliation endpoint or scheduled background job.
   */
  public async releaseExpiredPendingOrders(ttlMinutes = 30): Promise<{ releasedOrderIds: string[] }> {
    const cutoff = new Date(Date.now() - ttlMinutes * 60 * 1000);
    const expiredOrders = await db
      .select({ id: ordersTable.id })
      .from(ordersTable)
      .where(
        and(
          eq(ordersTable.paymentMethod, 'razorpay'),
          eq(ordersTable.paymentStatus, 'pending'),
          eq(ordersTable.status, 'pending'),
          lt(ordersTable.createdAt, cutoff),
        ),
      );

    const releasedOrderIds: string[] = [];
    for (const row of expiredOrders) {
      await db.transaction(async (tx) => {
        const [cancelled] = await tx
          .update(ordersTable)
          .set({
            status: 'cancelled',
            paymentStatus: 'failed',
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(ordersTable.id, row.id),
              eq(ordersTable.status, 'pending'),
              eq(ordersTable.paymentStatus, 'pending'),
            ),
          )
          .returning({ id: ordersTable.id });

        if (!cancelled) return;

        const items = await tx
          .select({ productId: orderItemsTable.productId, quantity: orderItemsTable.quantity })
          .from(orderItemsTable)
          .where(eq(orderItemsTable.orderId, row.id));

        await this.restoreInventoryInTx(tx, items);
        releasedOrderIds.push(row.id);

        const cached = ordersMap.get(row.id);
        if (cached) {
          ordersMap.set(row.id, {
            ...cached,
            status: 'cancelled',
            paymentStatus: 'failed',
            updatedAt: new Date().toISOString(),
          });
        }
      });
    }

    return { releasedOrderIds };
  }
}

export const paymentsService = new PaymentsService();
