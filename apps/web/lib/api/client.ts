import type {
  ApiResponse,
  PaginatedResponse,
  District,
  CraftDefinition,
  CraftCategory,
  Product,
  ProductImage,
  ProductFilterParams,
  VisualSearchResponse,
  Order,
  Address,
  ArtisanProfile,
  ApprovalStatus,
  VerificationTier,
  GiAuthorizationStatus,
  User,
  UserRole,
  CreatePaymentOrderRequest,
  CreatePaymentOrderResponse,
  VerifyPaymentRequest,
  VerifyPaymentResponse,
  SendRegistrationOtpRequest,
  SendRegistrationOtpResponse,
  VerifyRegistrationOtpResponse,
  CompleteRegistrationRequest,
  SendPhoneLinkOtpRequest,
  SendCheckoutOtpResponse,
  VerifyCheckoutOtpRequest,
  VerifyCheckoutOtpResponse,
} from '@craftsure/shared-types';
import { PRODUCTS } from '../data/catalogue';

const RAW_API_BASE = process.env.NEXT_PUBLIC_API_URL?.trim();
const API_BASE = (
  RAW_API_BASE || (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:4000/api')
).replace(/\/+$/, '');

function buildApiUrl(path: string): string {
  if (!API_BASE) {
    throw new ApiClientError(
      500,
      'CraftSure API base URL (NEXT_PUBLIC_API_URL) is not configured.',
      'CONFIG_ERROR',
    );
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE}${normalizedPath}`;
}

export const PUBLIC_CATALOGUE_TIMEOUT_MS = 35000;
export const PUBLIC_CATALOGUE_TIMEOUT_MESSAGE =
  'The CraftSure catalogue service is taking longer than expected to respond (it may be waking up). Please try again.';

/**
 * Structured API client error representing HTTP 4xx or backend rejections.
 */
export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, message: string, code: string = 'API_ERROR', details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * Strict authenticated fetch that NEVER falls back to mock data or default roles.
 * Preserves HTTP status codes (400, 401, 403, 404, 409, 5xx), timeouts, and network errors
 * as ApiClientError instances so callers never misinterpret failures as unprivileged buyers or success.
 */
async function fetchAuthenticated<T>(
  url: string,
  options?: RequestInit & {
    token?: string | undefined;
    timeoutMs?: number | undefined;
    timeoutMessage?: string | undefined;
  },
): Promise<T> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), options?.timeoutMs ?? 8000);

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(options?.headers as Record<string, string> | undefined),
  };

  if (options?.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }

  let res: Response;
  try {
    res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers,
      cache: 'no-store',
    });
  } catch (err) {
    clearTimeout(timeoutId);
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ApiClientError(
        504,
        options?.timeoutMessage ??
          'Authentication or API verification request timed out. Please try again.',
        'TIMEOUT_ERROR',
      );
    }
    throw new ApiClientError(
      503,
      'Unable to connect to CraftSure API service. Please check your connection and try again.',
      'NETWORK_ERROR',
    );
  }
  clearTimeout(timeoutId);

  let parsedBody: ApiResponse<T> | null = null;
  try {
    parsedBody = (await res.json()) as ApiResponse<T>;
  } catch {
    // Non-JSON response
  }

  if (!res.ok) {
    const errorData = parsedBody && !parsedBody.ok ? parsedBody.error : undefined;
    const defaultCode =
      res.status === 401
        ? 'UNAUTHORIZED'
        : res.status === 403
          ? 'FORBIDDEN'
          : res.status === 404
            ? 'NOT_FOUND'
            : res.status === 409
              ? 'CONFLICT'
              : res.status >= 500
                ? 'SERVER_ERROR'
                : 'API_ERROR';
    throw new ApiClientError(
      res.status,
      errorData?.message ?? `Request failed with status ${res.status}`,
      errorData?.code ?? defaultCode,
      errorData?.details,
    );
  }

  if (!parsedBody || !parsedBody.ok || parsedBody.data === undefined) {
    const errorData = parsedBody && !parsedBody.ok ? parsedBody.error : undefined;
    throw new ApiClientError(
      res.status,
      errorData?.message ?? 'Invalid API response envelope received.',
      errorData?.code ?? 'INVALID_RESPONSE',
      errorData?.details,
    );
  }

  return parsedBody.data;
}

/**
 * Fetch with timeout, optional authorization, and graceful fallback.
 * Strictly surfaces authoritative 400 (validation), 401 (unauthorized),
 * and 403 (forbidden) responses rather than silently falling back.
 */
async function fetchWithFallback<T>(
  url: string,
  fallback: () => T | Promise<T>,
  options?: RequestInit & { token?: string | undefined },
): Promise<T> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);

    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(options?.headers as Record<string, string> | undefined),
    };

    if (options?.token) {
      headers['Authorization'] = `Bearer ${options.token}`;
    }

    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers,
      cache: 'no-store',
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        let errorData: { code: string; message: string; details?: unknown } | undefined;
        try {
          const json = (await res.json()) as ApiResponse<unknown>;
          if (!json.ok) {
            errorData = json.error;
          }
        } catch {
          // Non-JSON response
        }
        throw new ApiClientError(
          res.status,
          errorData?.message ?? `Request failed with status ${res.status}`,
          errorData?.code ?? (res.status === 401 ? 'UNAUTHORIZED' : res.status === 403 ? 'FORBIDDEN' : 'VALIDATION_ERROR'),
          errorData?.details,
        );
      }
      return await fallback();
    }

    const json = (await res.json()) as ApiResponse<T>;
    if (json.ok && json.data !== undefined) {
      return json.data;
    }
    return await fallback();
  } catch (err) {
    if (err instanceof ApiClientError) {
      throw err;
    }
    return await fallback();
  }
}

// In-memory local fallback ledger for offline web mode
const localArtisansFallback: ArtisanProfile[] = [
  {
    id: 'artisan-lucknow-01',
    userId: 'user-artisan-lko',
    shopName: 'Awadh Heritage Crafts',
    bio: 'Generational master Chikankari artisans practicing traditional shadow work and jaali in Chowk, Lucknow.',
    districtId: 'dist-lucknow',
    clusterOrVillage: 'Old Chowk Artisan Cluster',
    location: { city: 'Lucknow', state: 'Uttar Pradesh' },
    craftSpecializations: ['lucknow-chikankari', 'zari-zardozi'],
    approvalStatus: 'approved',
    approvalNote: 'Verified traditional workshop during cluster census.',
    verificationTier: 'master_craftsperson',
    artisanPehchanCardNumber: 'UP/LKO/CHIKAN/0492',
    giAuthorizationStatus: 'gi_authorized_user',
    giAuthorizedUserNumber: 'GI/AU/7890/119',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'artisan-varanasi-01',
    userId: 'user-artisan-vns',
    shopName: 'Kashi Bunkar Sahkari Samiti',
    bio: 'Master weaver cooperative preserving traditional pure Katan silk Kadwa handloom techniques.',
    districtId: 'dist-varanasi',
    clusterOrVillage: 'Madanpura Weavers Colony',
    location: { city: 'Varanasi', state: 'Uttar Pradesh' },
    craftSpecializations: ['banarasi-silk'],
    approvalStatus: 'approved',
    approvalNote: 'Cooperative society registration verified.',
    verificationTier: 'master_craftsperson',
    artisanPehchanCardNumber: 'UP/VNS/WEAVE/1102',
    giAuthorizationStatus: 'gi_authorized_user',
    giAuthorizedUserNumber: 'GI/AU/3421/99',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

export interface CreateOrderInput {
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string;
  shippingAddress: Address;
  lineItems: Array<{
    productId: string;
    quantity: number;
    snapshotPriceInPaise: number;
    snapshotTitle: string;
    snapshotImageUrl?: string | null;
  }>;
  paymentMethod?: 'upi' | 'card' | 'cod';
  checkoutOtpChallengeId: string;
  checkoutOtpToken: string;
}

export interface RegisterArtisanInput {
  shopName: string;
  bio?: string | undefined;
  districtSlug: string;
  clusterOrVillage?: string | undefined;
  craftSpecialization: string;
  artisanPehchanCardNumber?: string | undefined;
  hasGiAuth?: boolean | undefined;
  giAuthorizedUserNumber?: string | undefined;
}

export interface VerificationDecisionInput {
  approvalStatus?: ApprovalStatus | undefined;
  verificationTier?: VerificationTier | undefined;
  giAuthorizationStatus?: GiAuthorizationStatus | undefined;
  approvalNote?: string | undefined;
}

export interface AdminAuditLogEntry {
  id: string;
  actorId: string;
  action: string;
  targetEntity: string;
  targetId: string;
  previousState: unknown;
  newState: unknown;
  timestamp: string;
}

async function fetchOptionalResource<T>(
  url: string,
  options?: RequestInit & {
    token?: string | undefined;
    timeoutMs?: number | undefined;
    timeoutMessage?: string | undefined;
  },
): Promise<T | null> {
  try {
    return await fetchAuthenticated<T>(url, options);
  } catch (err) {
    if (err instanceof ApiClientError && err.status === 404) {
      return null;
    }
    throw err;
  }
}

export interface CraftDistrictLink {
  districtSlug: string;
  districtName: string;
  division: string;
  associationType: string;
  officialSourceStatus: string;
  sourceTitle: string;
  sourceUrl: string | null;
  sourceCitation: string;
  isOdopRecognized: boolean;
}

export interface DistrictCraftLink {
  craftSlug: string;
  craftName: string;
  category: string;
  associationType: string;
  officialSourceStatus: string;
  sourceTitle: string;
  sourceUrl: string | null;
  sourceCitation: string;
  isOdopRecognized: boolean;
  giRegistered: boolean;
  giRegistrationNumber: string | null;
}

export interface ModeratedProduct extends Product {
  moderationNote?: string | null;
  lastModerationAction?: string | null;
  lastModeratedAt?: string | null;
}

export interface ArtisanProductInput {
  title: string;
  description: string;
  category: CraftCategory;
  craftDefinitionId?: string | undefined;
  craftSlug?: string | undefined;
  craftType?: string | undefined;
  districtId?: string | undefined;
  districtSlug?: string | undefined;
  techniques?: string[] | undefined;
  materials?: string[] | undefined;
  fabric?: string | undefined;
  originCluster?: string | undefined;
  priceInPaise: number;
  stockCount: number;
  tags?: string[] | undefined;
}

export interface AdminOrderSummary {
  totalOrders: number;
  pendingOrders: number;
  confirmedOrders: number;
  shippedOrders: number;
  deliveredOrders: number;
  cancelledOrders: number;
  paidRevenuePaise: number;
  pendingPaymentCount: number;
}

export interface AdminOrderItem {
  id: string;
  buyerId: string | null;
  buyerName: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  totalInPaise: number;
  shippingCity: string;
  shippingState: string;
  shippingPincode: string;
  createdAt: string;
  updatedAt: string;
  lineItems: Array<{
    productId: string;
    quantity: number;
    snapshotPriceInPaise: number;
    snapshotTitle: string;
    snapshotImageUrl?: string | null;
  }>;
}

export interface ProductProvenanceData {
  productId: string;
  isVerifiedArtisan: boolean;
  isGiCertified: boolean;
  attributionText?: string | null;
  originDistrict: string | null;
  originCluster: string | null;
  districtSlug: string | null;
  craft: {
    slug: string;
    name: string;
    giRegistered: boolean;
    giRegistrationNumber?: string | null;
  } | null;
  officialCitation: {
    sourceTitle: string;
    sourceCitation: string;
    isOdopRecognized: boolean;
  } | null;
  artisan: {
    id: string;
    shopName: string;
    approvalStatus: string;
    verificationTier: string;
    giAuthorizationStatus: string;
    giAuthorizedUserNumber?: string | null;
  } | null;
  certificate: {
    id: string;
    certificateCode: string;
    status: string;
    provenanceHash: string;
    issuedAt: string;
    revocationReason?: string | null;
  } | null;
  verificationHistory: Array<{
    action: string;
    targetEntity: string;
    timestamp: string;
  }>;
}

export interface CertificateVerificationData {
  certificate: {
    id: string;
    certificateCode: string;
    status: string;
    revocationReason?: string | null;
    craftOriginSummary: string;
    verificationTier: string;
    giAuthorizationStatus: string;
    giAuthorizedUserNumber?: string | null;
    provenanceHash: string;
    hashValid: boolean;
    issuedAt: string;
    revokedAt?: string | null;
  };
  product: {
    id: string;
    title: string;
    category: string | null;
    craftType: string;
    originDistrict: string | null;
    originCluster: string | null;
    status: string;
  } | null;
  artisan: {
    id: string;
    shopName: string;
    locationCity: string;
    locationState: string;
    approvalStatus: string;
  } | null;
  craft: {
    slug: string;
    name: string;
    giRegistered: boolean;
    giRegistrationNumber?: string | null;
  } | null;
  district: {
    slug: string;
    name: string;
    division: string;
  } | null;
  verificationHistory: Array<{
    action: string;
    timestamp: string;
  }>;
}

export const api = {
  async getDistricts(division?: string): Promise<District[]> {
    const url = new URL(buildApiUrl('/districts'));
    if (division) url.searchParams.set('division', division);
    url.searchParams.set('pageSize', '50');

    const data = await fetchAuthenticated<PaginatedResponse<District> | District[]>(url.toString(), {
      timeoutMs: PUBLIC_CATALOGUE_TIMEOUT_MS,
      timeoutMessage: PUBLIC_CATALOGUE_TIMEOUT_MESSAGE,
    });
    return Array.isArray(data) ? data : data.items;
  },

  async getDistrict(slug: string): Promise<{ district: District; crafts: DistrictCraftLink[] } | null> {
    return fetchOptionalResource<{ district: District; crafts: DistrictCraftLink[] }>(
      buildApiUrl(`/districts/${encodeURIComponent(slug)}`),
      {
        timeoutMs: PUBLIC_CATALOGUE_TIMEOUT_MS,
        timeoutMessage: PUBLIC_CATALOGUE_TIMEOUT_MESSAGE,
      },
    );
  },

  async getCrafts(category?: string, giOnly?: boolean): Promise<CraftDefinition[]> {
    const url = new URL(buildApiUrl('/crafts'));
    if (category) url.searchParams.set('category', category);
    if (giOnly) url.searchParams.set('giOnly', 'true');
    url.searchParams.set('pageSize', '50');

    const data = await fetchAuthenticated<PaginatedResponse<CraftDefinition> | CraftDefinition[]>(
      url.toString(),
      {
        timeoutMs: PUBLIC_CATALOGUE_TIMEOUT_MS,
        timeoutMessage: PUBLIC_CATALOGUE_TIMEOUT_MESSAGE,
      },
    );
    return Array.isArray(data) ? data : data.items;
  },

  async getCraft(slug: string): Promise<{ craft: CraftDefinition; districts: CraftDistrictLink[] } | null> {
    return fetchOptionalResource<{ craft: CraftDefinition; districts: CraftDistrictLink[] }>(
      buildApiUrl(`/crafts/${encodeURIComponent(slug)}`),
      {
        timeoutMs: PUBLIC_CATALOGUE_TIMEOUT_MS,
        timeoutMessage: PUBLIC_CATALOGUE_TIMEOUT_MESSAGE,
      },
    );
  },

  async getProductsPage(
    params?: ProductFilterParams & {
      q?: string | undefined;
      page?: number | undefined;
      pageSize?: number | undefined;
    },
  ): Promise<PaginatedResponse<Product>> {
    const url = new URL(buildApiUrl('/products'));
    if (params?.district) url.searchParams.set('district', params.district);
    if (params?.category) url.searchParams.set('category', params.category);
    if (params?.craft) url.searchParams.set('craft', params.craft);
    if (params?.q?.trim()) url.searchParams.set('q', params.q.trim());
    if (params?.giCertifiedOnly) url.searchParams.set('giCertifiedOnly', 'true');
    if (params?.sort) url.searchParams.set('sort', params.sort);
    if (params?.page && params.page > 1) url.searchParams.set('page', String(params.page));
    url.searchParams.set('pageSize', String(params?.pageSize ?? 24));

    const data = await fetchAuthenticated<PaginatedResponse<Product> | Product[]>(url.toString(), {
      timeoutMs: PUBLIC_CATALOGUE_TIMEOUT_MS,
      timeoutMessage: PUBLIC_CATALOGUE_TIMEOUT_MESSAGE,
    });
    if (Array.isArray(data)) {
      return {
        items: data,
        total: data.length,
        page: params?.page ?? 1,
        pageSize: params?.pageSize ?? 24,
        hasNextPage: false,
      };
    }
    return data;
  },

  async getProducts(params?: ProductFilterParams & { q?: string }): Promise<Product[]> {
    const page = await this.getProductsPage({ ...params, pageSize: 50 });
    return page.items;
  },

  async getProduct(id: string): Promise<Product | null> {
    return fetchOptionalResource<Product>(buildApiUrl(`/products/${encodeURIComponent(id)}`), {
      timeoutMs: PUBLIC_CATALOGUE_TIMEOUT_MS,
      timeoutMessage: PUBLIC_CATALOGUE_TIMEOUT_MESSAGE,
    });
  },

  // ── Orders & Payments API ───────────────────────────────────────────────────
  async createPaymentOrder(
    payload: CreatePaymentOrderRequest,
    token?: string,
  ): Promise<CreatePaymentOrderResponse> {
    return fetchAuthenticated<CreatePaymentOrderResponse>(`${API_BASE}/payments/create-order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      token,
    });
  },

  async verifyPayment(
    payload: VerifyPaymentRequest,
    token?: string,
  ): Promise<VerifyPaymentResponse> {
    return fetchAuthenticated<VerifyPaymentResponse>(`${API_BASE}/payments/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      token,
    });
  },

  async createOrder(payload: CreateOrderInput, token?: string): Promise<Order> {
    return fetchAuthenticated<Order>(`${API_BASE}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      token,
    });
  },

  async getOrders(token?: string): Promise<Order[]> {
    return fetchAuthenticated<Order[]>(`${API_BASE}/orders`, { token });
  },

  async getOrderById(id: string, token?: string): Promise<Order | null> {
    return fetchOptionalResource<Order>(`${API_BASE}/orders/${encodeURIComponent(id)}`, { token });
  },

  // ── Artisans API ────────────────────────────────────────────────────────────
  async registerArtisan(payload: RegisterArtisanInput, token?: string): Promise<ArtisanProfile> {
    return fetchAuthenticated<ArtisanProfile>(`${API_BASE}/artisans/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      token,
    });
  },

  async getMyArtisanProfile(token: string): Promise<ArtisanProfile | null> {
    return fetchAuthenticated<ArtisanProfile | null>(`${API_BASE}/artisans/me`, {
      token,
    });
  },

  async getArtisans(params?: { district?: string; craft?: string }): Promise<ArtisanProfile[]> {
    const url = new URL(`${API_BASE}/artisans`);
    if (params?.district) url.searchParams.set('district', params.district);
    if (params?.craft) url.searchParams.set('craft', params.craft);

    return fetchWithFallback<ArtisanProfile[]>(
      url.toString(),
      () => {
        let items = localArtisansFallback;
        if (params?.district) {
          items = items.filter((a) => a.location.city.toLowerCase().includes(params.district!.toLowerCase()));
        }
        if (params?.craft) {
          items = items.filter((a) => a.craftSpecializations.includes(params.craft!));
        }
        return items;
      },
    );
  },

  async getArtisanById(id: string): Promise<ArtisanProfile | null> {
    return fetchWithFallback<ArtisanProfile | null>(
      `${API_BASE}/artisans/${id}`,
      () => localArtisansFallback.find((a) => a.id === id) ?? null,
    );
  },

  // ── Admin Verification & Audit API ──────────────────────────────────────────
  async getAdminVerifications(token: string): Promise<ArtisanProfile[]> {
    return fetchAuthenticated<ArtisanProfile[]>(`${API_BASE}/admin/verifications`, {
      token,
    });
  },

  async updateVerificationDecision(
    id: string,
    decision: VerificationDecisionInput,
    token: string,
  ): Promise<ArtisanProfile> {
    const data = await fetchAuthenticated<
      ArtisanProfile | { artisan: ArtisanProfile; audit?: unknown }
    >(`${API_BASE}/admin/verifications/${id}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(decision),
      token,
    });

    if (data && typeof data === 'object' && 'artisan' in data) {
      return data.artisan;
    }
    return data;
  },

  async getAdminAuditLogs(
    token: string,
    params?: AdminAuditLogsQueryParams,
  ): Promise<PaginatedResponse<AdminAuditLogEntry>> {
    const url = new URL(`${API_BASE}/admin/audit-logs`);
    if (params?.page !== undefined) url.searchParams.set('page', String(params.page));
    if (params?.pageSize !== undefined) url.searchParams.set('pageSize', String(params.pageSize));
    if (params?.entity && params.entity !== 'all') url.searchParams.set('entity', params.entity);
    if (params?.q) url.searchParams.set('q', params.q);
    return fetchAuthenticated<PaginatedResponse<AdminAuditLogEntry>>(url.toString(), {
      token,
    });
  },

  // ── Artisan Product CRUD & Admin Moderation API ─────────────────────────────
  async getMyProducts(token: string): Promise<ModeratedProduct[]> {
    return fetchAuthenticated<ModeratedProduct[]>(`${API_BASE}/products/mine`, {
      token,
    });
  },

  async createArtisanProduct(payload: ArtisanProductInput, token: string): Promise<Product> {
    return fetchAuthenticated<Product>(`${API_BASE}/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      token,
    });
  },

  async updateArtisanProduct(
    id: string,
    payload: Partial<ArtisanProductInput>,
    token: string,
  ): Promise<Product> {
    return fetchAuthenticated<Product>(`${API_BASE}/products/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      token,
    });
  },

  async getAdminProducts(token: string, status?: string): Promise<ModeratedProduct[]> {
    const url = new URL(`${API_BASE}/admin/products`);
    if (status && status !== 'all') {
      url.searchParams.set('status', status);
    }
    return fetchAuthenticated<ModeratedProduct[]>(url.toString(), {
      token,
    });
  },

  async moderateAdminProduct(
    id: string,
    payload: { decision: 'approve' | 'reject'; reason?: string | undefined },
    token: string,
  ): Promise<{ product: ModeratedProduct; audit: AdminAuditLogEntry }> {
    return fetchAuthenticated<{ product: ModeratedProduct; audit: AdminAuditLogEntry }>(
      `${API_BASE}/admin/products/${encodeURIComponent(id)}/moderate`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        token,
      },
    );
  },

  // ── B3: Product Image Management API ────────────────────────────────────────
  async uploadProductImage(
    productId: string,
    payload: {
      fileName?: string | undefined;
      mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
      dataBase64: string;
      altText?: string | undefined;
      isPrimary?: boolean | undefined;
      replaceImageId?: string | undefined;
    },
    token: string,
  ): Promise<ProductImage> {
    return fetchAuthenticated<ProductImage>(
      `${API_BASE}/products/${encodeURIComponent(productId)}/images`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        token,
      },
    );
  },

  async reorderProductImages(
    productId: string,
    payload: { imageIds: string[]; primaryImageId?: string | undefined },
    token: string,
  ): Promise<ProductImage[]> {
    return fetchAuthenticated<ProductImage[]>(
      `${API_BASE}/products/${encodeURIComponent(productId)}/images/reorder`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        token,
      },
    );
  },

  async deleteProductImage(
    productId: string,
    imageId: string,
    token: string,
  ): Promise<{ deletedImageId: string }> {
    return fetchAuthenticated<{ deletedImageId: string }>(
      `${API_BASE}/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(imageId)}`,
      {
        method: 'DELETE',
        token,
      },
    );
  },

  // ── B5: Buyer Order History & Tracking API ──────────────────────────────────
  async getMyOrders(token: string): Promise<Order[]> {
    return fetchAuthenticated<Order[]>(`${API_BASE}/orders`, {
      token,
    });
  },

  async cancelOrder(id: string, token: string): Promise<Order> {
    return fetchAuthenticated<Order>(`${API_BASE}/orders/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
      token,
    });
  },

  // ── D1 & D2: Admin Orders, Provenance & Authenticity Certificates ───────────
  async getAdminOrders(
    token: string,
    status?: string,
    paymentStatus?: string,
  ): Promise<{ orders: AdminOrderItem[]; summary: AdminOrderSummary }> {
    const url = new URL(`${API_BASE}/admin/orders`);
    if (status && status !== 'all') url.searchParams.set('status', status);
    if (paymentStatus && paymentStatus !== 'all') {
      url.searchParams.set('paymentStatus', paymentStatus);
    }
    return fetchAuthenticated<{ orders: AdminOrderItem[]; summary: AdminOrderSummary }>(
      url.toString(),
      { token },
    );
  },

  async updateAdminOrderStatus(
    id: string,
    payload: { status: 'confirmed' | 'shipped' | 'delivered' | 'cancelled'; note?: string },
    token: string,
  ): Promise<{ id: string; status: string; paymentStatus: string }> {
    return fetchAuthenticated<{ id: string; status: string; paymentStatus: string }>(
      `${API_BASE}/admin/orders/${encodeURIComponent(id)}/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        token,
      },
    );
  },

  async issueProductCertificate(
    productId: string,
    token: string,
  ): Promise<{ id: string; certificateCode: string; status: string; provenanceHash: string }> {
    return fetchAuthenticated<{
      id: string;
      certificateCode: string;
      status: string;
      provenanceHash: string;
    }>(`${API_BASE}/admin/products/${encodeURIComponent(productId)}/certificate`, {
      method: 'POST',
      token,
    });
  },

  async revokeProductCertificate(
    certificateId: string,
    reason: string,
    token: string,
  ): Promise<{ id: string; certificateCode: string; status: string }> {
    return fetchAuthenticated<{ id: string; certificateCode: string; status: string }>(
      `${API_BASE}/admin/certificates/${encodeURIComponent(certificateId)}/revoke`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
        token,
      },
    );
  },

  async getProductProvenance(productId: string): Promise<ProductProvenanceData | null> {
    return fetchOptionalResource<ProductProvenanceData>(
      `${API_BASE}/products/${encodeURIComponent(productId)}/provenance`,
    );
  },

  async verifyProvenanceCertificate(code: string): Promise<CertificateVerificationData | null> {
    return fetchOptionalResource<CertificateVerificationData>(
      `${API_BASE}/provenance/verify/${encodeURIComponent(code)}`,
    );
  },

  // ── Auth & Identity API ─────────────────────────────────────────────────────
  async getCurrentUser(token: string): Promise<User> {
    return fetchAuthenticated<User>(`${API_BASE}/auth/me`, {
      token,
      timeoutMs: 25000,
    });
  },

  async demoLogin(role: UserRole): Promise<{ token: string; user: { id: string; email: string; role: UserRole; displayName: string } }> {
    if (process.env.NODE_ENV !== 'test') {
      throw new ApiClientError(403, 'Demo authentication is strictly disabled outside tests.', 'FORBIDDEN');
    }

    return fetchWithFallback(
      `${API_BASE}/auth/demo-login`,
      () => ({
        token: `demo-${role.replace('_', '-')}`,
        user: {
          id: `user-${role.replace('_', '-')}-01`,
          email: `${role}@craftsure.ai`,
          role,
          displayName: `${role.toUpperCase()} User`,
        },
      }),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      },
    );
  },

  // ── AI Visual Search ────────────────────────────────────────────────────────
  async visualSearch(payload: {
    imageBase64: string;
    mimeType?: 'image/jpeg' | 'image/png' | 'image/webp' | undefined;
    categoryHint?: string | undefined;
    topK?: number | undefined;
  }): Promise<VisualSearchResponse> {
    return fetchAuthenticated<VisualSearchResponse>(`${API_BASE}/ai/visual-search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      timeoutMs: 55_000,
      timeoutMessage: 'Visual craft analysis timed out. Please try again.',
    });
  },

  // ── Buyer Email OTP (Registration, Checkout) ────────────────────────────────
  async sendRegistrationOtp(
    payload: SendRegistrationOtpRequest,
  ): Promise<SendRegistrationOtpResponse> {
    return fetchAuthenticated<SendRegistrationOtpResponse>(
      buildApiUrl('/auth/register/send-otp'),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
    );
  },

  async verifyRegistrationOtp(payload: {
    challengeId: string;
    otp: string;
  }): Promise<VerifyRegistrationOtpResponse> {
    return fetchAuthenticated<VerifyRegistrationOtpResponse>(
      buildApiUrl('/auth/register/verify-otp'),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
    );
  },

  async completeBuyerRegistration(payload: CompleteRegistrationRequest): Promise<{
    user: {
      id: string;
      email: string;
      emailVerified: boolean;
      emailVerifiedAt: string;
      role: UserRole;
      displayName: string;
      phone: string | null;
      phoneVerified: boolean;
      phoneVerifiedAt: string | null;
    };
  }> {
    return fetchAuthenticated(buildApiUrl('/auth/register/complete'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  async sendPhoneLinkOtp(
    payload: SendPhoneLinkOtpRequest,
    token: string,
  ): Promise<SendRegistrationOtpResponse> {
    return fetchAuthenticated<SendRegistrationOtpResponse>(buildApiUrl('/auth/phone/send-otp'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      token,
    });
  },

  async verifyPhoneLinkOtp(
    payload: { challengeId: string; otp: string },
    token: string,
  ): Promise<{ phone: string; phoneVerified: boolean; phoneVerifiedAt: string }> {
    return fetchAuthenticated(buildApiUrl('/auth/phone/verify'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      token,
    });
  },

  async sendCheckoutOtp(token: string): Promise<SendCheckoutOtpResponse> {
    return fetchAuthenticated<SendCheckoutOtpResponse>(buildApiUrl('/orders/checkout-otp/send'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
      token,
    });
  },

  async verifyCheckoutOtp(
    payload: VerifyCheckoutOtpRequest,
    token: string,
  ): Promise<VerifyCheckoutOtpResponse> {
    return fetchAuthenticated<VerifyCheckoutOtpResponse>(
      buildApiUrl('/orders/checkout-otp/verify'),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        token,
      },
    );
  },

  // ── Phase 1.2 Step 2A: Artisan Studio Profile & Orders API ──────────────────
  async updateMyArtisanProfile(
    payload: UpdateArtisanProfileInput,
    token: string,
  ): Promise<ArtisanProfile> {
    const sanitizedBody: UpdateArtisanProfileInput = {
      ...(payload.bio !== undefined ? { bio: payload.bio } : {}),
      ...(payload.clusterOrVillage !== undefined
        ? { clusterOrVillage: payload.clusterOrVillage }
        : {}),
      ...(payload.locationCity !== undefined ? { locationCity: payload.locationCity } : {}),
      ...(payload.craftSpecializations !== undefined
        ? { craftSpecializations: payload.craftSpecializations }
        : {}),
    };

    return fetchAuthenticated<ArtisanProfile>(buildApiUrl('/artisans/me'), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sanitizedBody),
      token,
    });
  },

  async getArtisanOrders(
    token: string,
    params?: ArtisanOrderQueryParams,
  ): Promise<ArtisanOrdersResponse> {
    const url = new URL(buildApiUrl('/orders/artisan/mine'));
    if (params?.page !== undefined) {
      url.searchParams.set('page', String(params.page));
    }
    if (params?.pageSize !== undefined) {
      url.searchParams.set('pageSize', String(params.pageSize));
    }
    if (params?.status !== undefined) {
      url.searchParams.set('status', params.status);
    }

    return fetchAuthenticated<ArtisanOrdersResponse>(url.toString(), {
      token,
    });
  },

  async updateArtisanOrderStatus(
    id: string,
    payload: { status: 'shipped' },
    token: string,
  ): Promise<ArtisanOrderStatusUpdateResponse> {
    return fetchAuthenticated<ArtisanOrderStatusUpdateResponse>(
      buildApiUrl(`/orders/artisan/${encodeURIComponent(id)}/status`),
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: payload.status }),
        token,
      },
    );
  },

  // ── Phase 1.3.5: Store Admin Workspace APIs ─────────────────────────────────
  async getMyStores(token: string): Promise<StoreMembershipSummary[]> {
    return fetchAuthenticated<StoreMembershipSummary[]>(buildApiUrl('/store/me'), { token });
  },

  async getStoreDetails(storeId: string, token: string): Promise<StoreDetailsResponse> {
    return fetchAuthenticated<StoreDetailsResponse>(
      buildApiUrl(`/store/${encodeURIComponent(storeId)}`),
      { token },
    );
  },

  async getStoreProducts(storeId: string, token: string): Promise<StoreOwnedProduct[]> {
    return fetchAuthenticated<StoreOwnedProduct[]>(
      buildApiUrl(`/store/${encodeURIComponent(storeId)}/products`),
      { token },
    );
  },

  async createStoreProduct(
    storeId: string,
    payload: CreateStoreProductInput,
    token: string,
  ): Promise<StoreOwnedProduct> {
    return fetchAuthenticated<StoreOwnedProduct>(
      buildApiUrl(`/store/${encodeURIComponent(storeId)}/products`),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        token,
      },
    );
  },

  async updateStoreProduct(
    storeId: string,
    productId: string,
    payload: UpdateStoreProductInput,
    token: string,
  ): Promise<StoreOwnedProduct> {
    return fetchAuthenticated<StoreOwnedProduct>(
      buildApiUrl(`/store/${encodeURIComponent(storeId)}/products/${encodeURIComponent(productId)}`),
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        token,
      },
    );
  },

  async getStoreListings(storeId: string, token: string): Promise<StoreListingItem[]> {
    return fetchAuthenticated<StoreListingItem[]>(
      buildApiUrl(`/store/${encodeURIComponent(storeId)}/listings`),
      { token },
    );
  },

  async createStoreListing(
    storeId: string,
    payload: CreateStoreListingInput,
    token: string,
  ): Promise<StoreListingItem> {
    return fetchAuthenticated<StoreListingItem>(
      buildApiUrl(`/store/${encodeURIComponent(storeId)}/listings`),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        token,
      },
    );
  },

  async updateStoreListing(
    storeId: string,
    listingId: string,
    payload: UpdateStoreListingInput,
    token: string,
  ): Promise<StoreListingItem> {
    return fetchAuthenticated<StoreListingItem>(
      buildApiUrl(`/store/${encodeURIComponent(storeId)}/listings/${encodeURIComponent(listingId)}`),
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        token,
      },
    );
  },

  async adjustStoreInventory(
    storeId: string,
    listingId: string,
    payload: AdjustStoreInventoryInput,
    token: string,
  ): Promise<AdjustStoreInventoryResponse> {
    return fetchAuthenticated<AdjustStoreInventoryResponse>(
      buildApiUrl(
        `/store/${encodeURIComponent(storeId)}/inventory/${encodeURIComponent(listingId)}`,
      ),
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        token,
      },
    );
  },

  async getStoreOrders(storeId: string, token: string): Promise<StoreOrderSummary[]> {
    return fetchAuthenticated<StoreOrderSummary[]>(
      buildApiUrl(`/store/${encodeURIComponent(storeId)}/orders`),
      { token },
    );
  },

  async fulfillStoreOrder(
    storeId: string,
    orderId: string,
    token: string,
  ): Promise<StoreOrderLineItem[]> {
    return fetchAuthenticated<StoreOrderLineItem[]>(
      buildApiUrl(
        `/store/${encodeURIComponent(storeId)}/orders/${encodeURIComponent(orderId)}/fulfill`,
      ),
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'shipped' }),
        token,
      },
    );
  },

  async getStoreMembers(storeId: string, token: string): Promise<StoreMemberDto[]> {
    return fetchAuthenticated<StoreMemberDto[]>(
      buildApiUrl(`/store/${encodeURIComponent(storeId)}/members`),
      { token },
    );
  },

  async addStoreMember(
    storeId: string,
    payload: { userId: string; memberRole: 'manager' | 'staff' },
    token: string,
  ): Promise<StoreMemberDto> {
    return fetchAuthenticated<StoreMemberDto>(
      buildApiUrl(`/store/${encodeURIComponent(storeId)}/members`),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        token,
      },
    );
  },

  async updateStoreMember(
    storeId: string,
    memberId: string,
    payload: { memberRole?: 'owner' | 'manager' | 'staff'; status?: 'active' | 'inactive' | 'revoked' },
    token: string,
  ): Promise<StoreMemberDto> {
    return fetchAuthenticated<StoreMemberDto>(
      buildApiUrl(`/store/${encodeURIComponent(storeId)}/members/${encodeURIComponent(memberId)}`),
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        token,
      },
    );
  },

  async updateStoreSettings(
    storeId: string,
    payload: { name?: string; description?: string; locationCity?: string },
    token: string,
  ): Promise<StoreDetailsResponse> {
    return fetchAuthenticated<StoreDetailsResponse>(
      buildApiUrl(`/store/${encodeURIComponent(storeId)}/settings`),
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        token,
      },
    );
  },

  async getStoreAuthorizations(
    storeId: string,
    token: string,
  ): Promise<StoreAuthorizationSummary[]> {
    return fetchAuthenticated<StoreAuthorizationSummary[]>(
      buildApiUrl(`/store/${encodeURIComponent(storeId)}/authorizations`),
      { token },
    );
  },

  // ── Phase 1.4.2: Platform Admin Workspace APIs ──────────────────────────────
  async getAdminOverview(token: string): Promise<AdminOverviewResponse> {
    return fetchAuthenticated<AdminOverviewResponse>(buildApiUrl('/admin/overview'), { token });
  },

  async getAdminUsers(
    token: string,
    params?: AdminUsersQueryParams,
  ): Promise<PaginatedResponse<AdminUserDto>> {
    const url = new URL(buildApiUrl('/admin/users'));
    if (params?.page !== undefined) url.searchParams.set('page', String(params.page));
    if (params?.pageSize !== undefined) url.searchParams.set('pageSize', String(params.pageSize));
    if (params?.role !== undefined) url.searchParams.set('role', params.role);
    if (params?.q !== undefined && params.q.trim() !== '') url.searchParams.set('q', params.q.trim());
    return fetchAuthenticated<PaginatedResponse<AdminUserDto>>(url.toString(), { token });
  },

  async updateAdminUserRole(
    userId: string,
    role: UserRole,
    token: string,
  ): Promise<AdminUserDto> {
    return fetchAuthenticated<AdminUserDto>(
      buildApiUrl(`/admin/users/${encodeURIComponent(userId)}/role`),
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
        token,
      },
    );
  },

  async getAdminStores(
    token: string,
    params?: AdminStoresQueryParams,
  ): Promise<PaginatedResponse<AdminStoreDto>> {
    const url = new URL(buildApiUrl('/admin/stores'));
    if (params?.page !== undefined) url.searchParams.set('page', String(params.page));
    if (params?.pageSize !== undefined) url.searchParams.set('pageSize', String(params.pageSize));
    if (params?.status !== undefined) {
      url.searchParams.set('status', params.status);
    }
    return fetchAuthenticated<PaginatedResponse<AdminStoreDto>>(url.toString(), { token });
  },

  async getAdminCertificates(
    token: string,
    params?: AdminCertificatesQueryParams,
  ): Promise<PaginatedResponse<AdminCertificateDto>> {
    const url = new URL(buildApiUrl('/admin/certificates'));
    if (params?.page !== undefined) url.searchParams.set('page', String(params.page));
    if (params?.pageSize !== undefined) url.searchParams.set('pageSize', String(params.pageSize));
    if (params?.status !== undefined) {
      url.searchParams.set('status', params.status);
    }
    return fetchAuthenticated<PaginatedResponse<AdminCertificateDto>>(url.toString(), { token });
  },

  async getAdminSystemStatus(token: string): Promise<AdminSystemStatusDto> {
    return fetchAuthenticated<AdminSystemStatusDto>(buildApiUrl('/admin/system-status'), {
      token,
    });
  },

  async getAdminStoreApplications(token: string): Promise<AdminStoreApplicationDto[]> {
    return fetchAuthenticated<AdminStoreApplicationDto[]>(
      buildApiUrl('/admin/store-applications'),
      { token },
    );
  },

  async decideAdminStoreApplication(
    applicationId: string,
    payload: { decision: 'approve' | 'reject' | 'changes_requested'; reviewNote?: string },
    token: string,
  ): Promise<{ application: AdminStoreApplicationDto; store: AdminStoreDto | null }> {
    return fetchAuthenticated<{ application: AdminStoreApplicationDto; store: AdminStoreDto | null }>(
      buildApiUrl(`/admin/store-applications/${encodeURIComponent(applicationId)}/decision`),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        token,
      },
    );
  },

  async updateAdminStoreStatus(
    storeId: string,
    payload: { status: 'approved' | 'suspended' | 'archived'; reason?: string },
    token: string,
  ): Promise<AdminStoreDto> {
    return fetchAuthenticated<AdminStoreDto>(
      buildApiUrl(`/admin/stores/${encodeURIComponent(storeId)}/status`),
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        token,
      },
    );
  },

  async syncAiProducts(token: string): Promise<Record<string, unknown>> {
    return fetchAuthenticated<Record<string, unknown>>(buildApiUrl('/ai/sync-products'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
      token,
    });
  },

  async reconcileExpiredAdminOrders(
    token: string,
    ttlMinutes = 30,
  ): Promise<{ releasedOrderIds: string[] }> {
    return fetchAuthenticated<{ releasedOrderIds: string[] }>(
      buildApiUrl('/admin/orders/reconcile-expired'),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttlMinutes }),
        token,
      },
    );
  },
};

export interface UpdateArtisanProfileInput {
  readonly bio?: string | undefined;
  readonly clusterOrVillage?: string | null | undefined;
  readonly locationCity?: string | undefined;
  readonly craftSpecializations?: string[] | undefined;
}

export interface ArtisanOrderSummary {
  readonly id: string;
  readonly status: Order['status'];
  readonly paymentMethod: string;
  readonly paymentStatus: 'pending' | 'paid' | 'failed' | 'refunded';
  readonly shippingDestination: {
    readonly recipientName: string;
    readonly city: string;
    readonly state: string;
    readonly pincode: string;
    readonly country: string;
  };
  readonly lineItems: Order['lineItems'];
  readonly artisanSubtotalInPaise: number;
  readonly isMultiArtisanOrder: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ArtisanOrderQueryParams {
  readonly page?: number | undefined;
  readonly pageSize?: number | undefined;
  readonly status?: string | undefined;
}

export type ArtisanOrdersResponse = PaginatedResponse<ArtisanOrderSummary>;

export interface ArtisanOrderStatusUpdateResponse {
  readonly id: string;
  readonly status: Order['status'];
  readonly updatedAt: string;
}

export type StoreMemberRole = 'owner' | 'manager' | 'staff';

export interface StoreMembershipSummary {
  readonly storeId: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly locationCity: string;
  readonly locationState: string;
  readonly status: string;
  readonly memberRole: StoreMemberRole;
  readonly memberStatus: string;
  readonly acceptedAt: string | null;
}

export interface StoreDetailsResponse {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly districtId: string | null;
  readonly locationCity: string;
  readonly locationState: string;
  readonly status: string;
  readonly memberRole?: StoreMemberRole;
  readonly approvedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type StoreProductCategory =
  | 'textiles_handloom'
  | 'metal_glass'
  | 'woodwork'
  | 'pottery_ceramics'
  | 'natural_fibre'
  | 'stone_inlay'
  | 'leather_craft'
  | 'other';

export interface StoreOwnedProduct {
  readonly id: string;
  readonly ownerType: 'store';
  readonly ownerStoreId: string;
  readonly title: string;
  readonly description: string;
  readonly category: StoreProductCategory | null;
  readonly craftType: string;
  readonly priceInPaise: number;
  readonly stockCount: number;
  readonly status: 'draft' | 'active' | 'out_of_stock' | 'archived';
  readonly tags: string[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CreateStoreProductInput {
  readonly title: string;
  readonly description?: string;
  readonly category: StoreProductCategory;
  readonly craftType: string;
  readonly priceInPaise: number;
  readonly stockCount?: number;
  readonly tags?: string[];
}

export interface UpdateStoreProductInput {
  readonly title?: string;
  readonly description?: string;
  readonly priceInPaise?: number;
  readonly stockCount?: number;
  readonly status?: 'draft' | 'out_of_stock' | 'archived';
  readonly tags?: string[];
}

export interface StoreListingItem {
  readonly id: string;
  readonly storeId: string;
  readonly productId: string;
  readonly authorizationId: string | null;
  readonly listingStatus: 'draft' | 'active' | 'paused' | 'out_of_stock' | 'archived';
  readonly storePriceInPaise: number;
  readonly stockCount: number;
  readonly sku: string | null;
  readonly isFeatured: boolean;
  readonly productTitle?: string;
  readonly productOwnerType?: 'artisan' | 'store' | 'legacy_unowned';
  readonly productStatus?: string;
  readonly productArtisanId?: string | null;
  readonly updatedAt: string;
}

export interface CreateStoreListingInput {
  readonly productId: string;
  readonly authorizationId?: string;
  readonly storePriceInPaise: number;
  readonly stockCount?: number;
  readonly sku?: string;
  readonly listingStatus?: 'draft' | 'active';
}

export interface UpdateStoreListingInput {
  readonly listingStatus?: 'draft' | 'active' | 'paused' | 'out_of_stock' | 'archived';
  readonly storePriceInPaise?: number;
  readonly sku?: string | null;
  readonly isFeatured?: boolean;
}

export interface AdjustStoreInventoryInput {
  readonly delta: number;
  readonly reason: 'manual_adjustment' | 'restock' | 'initial_stock';
  readonly idempotencyKey: string;
}

export interface AdjustStoreInventoryResponse {
  readonly listing: StoreListingItem;
  readonly ledger: {
    readonly id: string;
    readonly delta: number;
    readonly previousStock: number;
    readonly newStock: number;
    readonly reason: string;
    readonly idempotencyKey: string | null;
    readonly createdAt: string;
  };
}

export interface StoreOrderLineItem {
  readonly id: string;
  readonly productId: string | null;
  readonly storeProductId: string | null;
  readonly quantity: number;
  readonly snapshotPriceInPaise: number;
  readonly snapshotLineSubtotalInPaise: number;
  readonly snapshotTitle: string;
  readonly snapshotImageUrl: string | null;
  readonly snapshotOwnerType: string | null;
  readonly fulfillmentStatus: string;
}

export interface StoreOrderSummary {
  readonly id: string;
  readonly orderStatus: Order['status'];
  readonly paymentMethod: string;
  readonly paymentStatus: 'pending' | 'paid' | 'failed' | 'refunded';
  readonly shippingDestination: {
    readonly recipientName: string;
    readonly city: string;
    readonly state: string;
    readonly pincode: string;
    readonly country: string;
  };
  readonly storeSubtotalInPaise: number;
  readonly isMultiStoreOrder: boolean;
  readonly lineItems: StoreOrderLineItem[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface StoreMemberDto {
  readonly id: string;
  readonly userId: string;
  readonly displayName?: string;
  readonly memberRole: StoreMemberRole;
  readonly status: 'pending_invite' | 'active' | 'inactive' | 'revoked';
  readonly acceptedAt: string | null;
  readonly createdAt: string;
}

export interface StoreAuthorizationSummary {
  readonly id: string;
  readonly storeId: string;
  readonly artisanId: string;
  readonly productId: string | null;
  readonly status: 'pending_artisan_consent' | 'active' | 'rejected' | 'revoked' | 'expired';
  readonly expiresAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface AdminOverviewResponse {
  readonly users: {
    readonly total: number;
    readonly byRole: {
      readonly buyer: number;
      readonly artisan: number;
      readonly store_admin: number;
      readonly platform_admin: number;
    };
  };
  readonly stores: {
    readonly total: number;
    readonly approved: number;
    readonly suspended: number;
    readonly pending: number;
  };
  readonly storeApplications: {
    readonly pending: number;
  };
  readonly artisans: {
    readonly pendingVerification: number;
  };
  readonly products: {
    readonly pendingModeration: number;
    readonly active: number;
  };
  readonly orders: {
    readonly total: number;
    readonly confirmed: number;
    readonly shipped: number;
    readonly delivered: number;
    readonly cancelled: number;
  };
}

export interface AdminUserDto {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
  readonly role: UserRole;
  readonly emailVerified: boolean;
  readonly phoneVerified: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface AdminAuditLogsQueryParams {
  readonly page?: number;
  readonly pageSize?: number;
  readonly entity?: string;
  readonly q?: string;
}

export interface AdminUsersQueryParams {
  readonly page?: number;
  readonly pageSize?: number;
  readonly role?: UserRole | 'all';
  readonly q?: string;
}

export interface AdminStoreDto {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly locationCity: string;
  readonly locationState: string;
  readonly status: 'pending' | 'approved' | 'changes_requested' | 'rejected' | 'suspended' | 'archived';
  readonly applicationStatus: string | null;
  readonly activeMemberCount: number;
  readonly approvedAt: string | null;
  readonly suspendedAt: string | null;
  readonly createdAt: string;
}

export interface AdminStoresQueryParams {
  readonly page?: number;
  readonly pageSize?: number;
  readonly status?: AdminStoreDto['status'] | 'all';
}

export interface AdminCertificateDto {
  readonly id: string;
  readonly certificateCode: string;
  readonly productId: string;
  readonly productTitle: string | null;
  readonly artisanId: string;
  readonly artisanShopName: string | null;
  readonly verificationTier: VerificationTier;
  readonly giAuthorizationStatus: GiAuthorizationStatus;
  readonly status: 'active' | 'revoked';
  readonly revocationReason: string | null;
  readonly issuedAt: string;
  readonly revokedAt: string | null;
}

export interface AdminCertificatesQueryParams {
  readonly page?: number;
  readonly pageSize?: number;
  readonly status?: 'active' | 'revoked' | 'all';
}

export interface AdminSystemStatusDto {
  readonly environment: string;
  readonly aiServiceConfigured: boolean;
  readonly razorpayConfigured: boolean;
  readonly razorpayWebhookConfigured: boolean;
  readonly supabaseConfigured: boolean;
  readonly emailOtpConfigured: boolean;
}

export interface AdminStoreApplicationDto {
  readonly id: string;
  readonly applicantUserId: string;
  readonly proposedSlug: string;
  readonly proposedName: string;
  readonly description: string;
  readonly locationCity: string;
  readonly locationState: string;
  readonly status: 'pending' | 'approved' | 'changes_requested' | 'rejected';
  readonly reviewNote: string | null;
  readonly approvedStoreId: string | null;
  readonly createdAt: string;
}

export const apiClient = api;
export default api;
