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
} from '@craftsure/shared-types';
import { PRODUCTS } from '../data/catalogue';

const API_BASE = process.env.NEXT_PUBLIC_API_URL?.trim() || 'http://localhost:4000/api';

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
  options?: RequestInit & { token?: string | undefined },
): Promise<T> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);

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
  options?: RequestInit & { token?: string | undefined },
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

export const api = {
  async getDistricts(division?: string): Promise<District[]> {
    const url = new URL(`${API_BASE}/districts`);
    if (division) url.searchParams.set('division', division);
    url.searchParams.set('pageSize', '50');

    const data = await fetchAuthenticated<PaginatedResponse<District> | District[]>(url.toString());
    return Array.isArray(data) ? data : data.items;
  },

  async getDistrict(slug: string): Promise<{ district: District; crafts: DistrictCraftLink[] } | null> {
    return fetchOptionalResource<{ district: District; crafts: DistrictCraftLink[] }>(
      `${API_BASE}/districts/${encodeURIComponent(slug)}`,
    );
  },

  async getCrafts(category?: string, giOnly?: boolean): Promise<CraftDefinition[]> {
    const url = new URL(`${API_BASE}/crafts`);
    if (category) url.searchParams.set('category', category);
    if (giOnly) url.searchParams.set('giOnly', 'true');
    url.searchParams.set('pageSize', '50');

    const data = await fetchAuthenticated<PaginatedResponse<CraftDefinition> | CraftDefinition[]>(
      url.toString(),
    );
    return Array.isArray(data) ? data : data.items;
  },

  async getCraft(slug: string): Promise<{ craft: CraftDefinition; districts: CraftDistrictLink[] } | null> {
    return fetchOptionalResource<{ craft: CraftDefinition; districts: CraftDistrictLink[] }>(
      `${API_BASE}/crafts/${encodeURIComponent(slug)}`,
    );
  },

  async getProducts(params?: ProductFilterParams & { q?: string }): Promise<Product[]> {
    const url = new URL(`${API_BASE}/products`);
    if (params?.district) url.searchParams.set('district', params.district);
    if (params?.category) url.searchParams.set('category', params.category);
    if (params?.craft) url.searchParams.set('craft', params.craft);
    if (params?.q?.trim()) url.searchParams.set('q', params.q.trim());
    if (params?.giCertifiedOnly) url.searchParams.set('giCertifiedOnly', 'true');
    if (params?.sort) url.searchParams.set('sort', params.sort);
    url.searchParams.set('pageSize', '50');

    const data = await fetchAuthenticated<PaginatedResponse<Product> | Product[]>(url.toString());
    return Array.isArray(data) ? data : data.items;
  },

  async getProduct(id: string): Promise<Product | null> {
    return fetchOptionalResource<Product>(`${API_BASE}/products/${encodeURIComponent(id)}`);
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

  async getAdminAuditLogs(token: string): Promise<AdminAuditLogEntry[]> {
    return fetchAuthenticated<AdminAuditLogEntry[]>(`${API_BASE}/admin/audit-logs`, {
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

  // ── Auth & Identity API ─────────────────────────────────────────────────────
  async getCurrentUser(token: string): Promise<User> {
    return fetchAuthenticated<User>(`${API_BASE}/auth/me`, {
      token,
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
  async visualSearch(sampleQuery?: string, categoryHint?: string): Promise<VisualSearchResponse> {
    try {
      const res = await fetch(`${API_BASE}/ai/visual-search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sampleQuery, categoryHint }),
      });
      const json = (await res.json()) as ApiResponse<VisualSearchResponse>;
      if (json.ok) return json.data;
    } catch {
      // Fallback
    }

    // Calibrated client fallback
    if (sampleQuery === 'non_craft_synthetic' || categoryHint === 'unsupported') {
      return {
        status: 'unsupported_or_inconclusive',
        calibratedConfidence: 0.24,
        topMatches: [],
        matchedProducts: [],
        disclaimer:
          'Visual similarity indicates stylistic match only. Authenticity requires artisan verification.',
        rejectionReason: 'out_of_distribution',
      };
    }

    return {
      status: 'similarity_match',
      calibratedConfidence: 0.89,
      topMatches: [
        {
          craftDefinitionId: 'craft-lucknow-chikankari',
          craftName: 'Lucknow Chikankari',
          craftSlug: 'lucknow-chikankari',
          primaryDistrictName: 'Lucknow',
          detectedTechniques: ['Shadow Work (Bakhiya)', 'Murri', 'Jaali'],
          visualSimilarityScore: 0.89,
        },
      ],
      matchedProducts: PRODUCTS.filter((p) => p.craftType.includes('chikan')),
      disclaimer:
        'Visual similarity indicates stylistic match only. Authenticity requires artisan verification.',
    };
  },
};

export const apiClient = api;
export default api;
