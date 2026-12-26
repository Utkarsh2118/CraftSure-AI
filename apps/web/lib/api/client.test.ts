import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  api,
  ApiClientError,
  PUBLIC_CATALOGUE_TIMEOUT_MS,
  PUBLIC_CATALOGUE_TIMEOUT_MESSAGE,
} from './client';

describe('Web API Client (apps/web/lib/api/client)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('Catalogue Queries (Districts, Crafts, Products)', () => {
    it('returns districts from live API', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          data: {
            items: [
              {
                id: 'dist-lucknow',
                slug: 'lucknow',
                name: 'Lucknow',
                division: 'Lucknow Division',
                state: 'Uttar Pradesh',
                heroImageUrl: null,
                overview: 'Chikankari hub',
                odopPortalUrl: 'https://odopup.in/en/districts',
                odopFocalCrafts: ['Chikankari'],
                isActive: true,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
            ],
            total: 1,
            page: 1,
            pageSize: 50,
            hasNextPage: false,
          },
        }),
      } as Response);

      const districts = await api.getDistricts();
      expect(Array.isArray(districts)).toBe(true);
      expect(districts.length).toBe(1);
      expect(districts[0]).toHaveProperty('slug', 'lucknow');
      expect(districts[0]).toHaveProperty('name', 'Lucknow');
    });

    it('returns craft definition for a valid slug and null on 404', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          data: {
            craft: {
              id: 'craft-lucknow-chikankari',
              slug: 'lucknow-chikankari',
              name: 'Lucknow Chikankari',
              category: 'textiles_handloom',
              giRegistered: true,
              giRegistrationNumber: '119',
              giRegistrationYear: 2008,
              description: 'Chikankari embroidery',
              historicalContext: '',
              standardTechniques: ['Bakhiya'],
              typicalMaterials: ['Mulmul'],
              isActive: true,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
            districts: [],
          },
        }),
      } as Response);

      const result = await api.getCraft('lucknow-chikankari');
      expect(result).not.toBeNull();
      expect(result?.craft.name).toBe('Lucknow Chikankari');
      expect(result?.craft.category).toBe('textiles_handloom');

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: false,
        status: 404,
        json: async () => ({
          ok: false,
          error: { code: 'CRAFT_NOT_FOUND', message: 'Not found' },
        }),
      } as Response);

      const missing = await api.getCraft('unknown-craft');
      expect(missing).toBeNull();
    });

    it('returns filtered products with integer paise pricing and forwards q search param', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          data: {
            items: [
              {
                id: '10000000-0000-4000-8000-000000000001',
                artisanId: '',
                artisanShopName: 'CraftSure Reference Catalogue',
                title: 'Hand-embroidered Mulmul Chikankari Kurta',
                description: 'Pure mulmul kurta',
                craftType: 'chikankari',
                techniques: ['Bakhiya'],
                priceInPaise: 285000,
                stockCount: 8,
                images: [],
                status: 'active',
                tags: [],
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
            ],
            total: 1,
            page: 1,
            pageSize: 50,
            hasNextPage: false,
          },
        }),
      } as Response);

      const products = await api.getProducts({ craft: 'lucknow-chikankari', q: 'Kurta' });
      expect(Array.isArray(products)).toBe(true);
      expect(products.length).toBe(1);
      expect(typeof products[0]?.priceInPaise).toBe('number');
      expect(Number.isInteger(products[0]?.priceInPaise)).toBe(true);
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('q=Kurta'),
        expect.any(Object),
      );
    });
  });

  describe('Orders API Client Integration', () => {
    it('creates an order with integer paise calculations and forwards Authorization token', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          data: {
            id: 'CS-UP-2026-123456',
            buyerId: 'usr-buyer-1',
            status: 'confirmed',
            totalInPaise: 900000,
            shippingAddress: {
              line1: '12 Hazratganj',
              city: 'Lucknow',
              state: 'Uttar Pradesh',
              pincode: '226001',
              country: 'India',
            },
            lineItems: [
              {
                productId: 'prod-chikankari-kurta-01',
                quantity: 2,
                snapshotPriceInPaise: 450000,
                snapshotTitle: 'Handcrafted Chikankari Kurta',
              },
            ],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        }),
      } as Response);

      const payload = {
        buyerName: 'Priya Sharma',
        buyerEmail: 'priya@example.in',
        buyerPhone: '9876543210',
        shippingAddress: {
          line1: '12 Hazratganj',
          city: 'Lucknow',
          state: 'Uttar Pradesh',
          pincode: '226001',
          country: 'India',
        },
        lineItems: [
          {
            productId: 'prod-chikankari-kurta-01',
            quantity: 2,
            snapshotPriceInPaise: 450000,
            snapshotTitle: 'Handcrafted Chikankari Kurta',
          },
        ],
        checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
        checkoutOtpToken: 'checkout-otp-tok-1',
      };

      const order = await api.createOrder(payload, 'jwt-buyer-01');
      expect(order).toBeDefined();
      expect(order.id).toMatch(/^CS-UP-/);
      expect(order.status).toBe('confirmed');
      expect(typeof order.totalInPaise).toBe('number');
      expect(Number.isInteger(order.totalInPaise)).toBe(true);
      expect(order.totalInPaise).toBe(900000);
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('/orders'),
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: 'Bearer jwt-buyer-01',
          }),
        }),
      );
    });

    it('retrieves orders list with Authorization token', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ok: true, data: [] }),
      } as Response);

      const orders = await api.getOrders('jwt-buyer-01');
      expect(Array.isArray(orders)).toBe(true);
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('/orders'),
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: 'Bearer jwt-buyer-01',
          }),
        }),
      );
    });

    it('throws ApiClientError when backend rejects order with 400 validation error', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: false,
        status: 400,
        statusText: 'Bad Request',
        json: async () => ({
          ok: false,
          error: { code: 'VALIDATION_ERROR', message: 'Invalid order creation payload.' },
        }),
      } as Response);

      await expect(
        api.createOrder({
          buyerName: 'A',
          buyerEmail: 'not-an-email',
          buyerPhone: '123',
          shippingAddress: {
            line1: '',
            city: '',
            state: '',
            pincode: 'abc',
            country: 'India',
          },
          lineItems: [],
          checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000099',
          checkoutOtpToken: 'checkout-otp-tok-1',
        }),
      ).rejects.toThrow(ApiClientError);
    });
  });

  describe('Artisans API Client Integration', () => {
    it('submits application to POST /api/artisans/apply with authorization token', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          data: {
            id: '11111111-1111-4111-8111-111111111111',
            userId: 'user-01',
            shopName: 'Awadh Chikan Shilpkar',
            districtId: 'dist-lucknow',
            location: { city: 'Lucknow', state: 'Uttar Pradesh' },
            craftSpecializations: ['lucknow-chikankari'],
            approvalStatus: 'pending',
            verificationTier: 'identity_verified',
            giAuthorizationStatus: 'submitted_for_review',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        }),
      } as Response);

      const payload = {
        shopName: 'Awadh Chikan Shilpkar',
        districtSlug: 'lucknow',
        craftSpecialization: 'lucknow-chikankari',
        artisanPehchanCardNumber: 'UP/LKO/12345',
        hasGiAuth: true,
        giAuthorizedUserNumber: 'GI/AU/9999/01',
      };

      const artisan = await api.registerArtisan(payload, 'jwt-token-01');
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('/artisans/apply'),
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer jwt-token-01',
          }),
        }),
      );
      expect(artisan.approvalStatus).toBe('pending');
      expect(artisan.verificationTier).toBe('identity_verified');
    });

    it('preserves 409 Conflict ApiClientError for duplicate artisan application without fallback', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: false,
        status: 409,
        statusText: 'Conflict',
        json: async () => ({
          ok: false,
          error: {
            code: 'DUPLICATE_APPLICATION',
            message: 'An artisan application has already been submitted for this account.',
          },
        }),
      } as Response);

      await expect(
        api.registerArtisan(
          {
            shopName: 'Duplicate Studio',
            districtSlug: 'lucknow',
            craftSpecialization: 'lucknow-chikankari',
          },
          'jwt-token-01',
        ),
      ).rejects.toMatchObject({
        status: 409,
        code: 'DUPLICATE_APPLICATION',
      });
    });

    it('throws ApiClientError on network failure for registerArtisan instead of returning mock profile', async () => {
      vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('Network down'));

      await expect(
        api.registerArtisan({
          shopName: 'Offline Test Shop',
          districtSlug: 'lucknow',
          craftSpecialization: 'lucknow-chikankari',
        }),
      ).rejects.toMatchObject({
        code: 'NETWORK_ERROR',
      });
    });

    it('throws ApiClientError when backend rejects invalid artisan application', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: false,
        status: 400,
        statusText: 'Bad Request',
        json: async () => ({
          ok: false,
          error: { code: 'VALIDATION_ERROR', message: 'Invalid artisan application data.' },
        }),
      } as Response);

      await expect(
        api.registerArtisan({
          shopName: '',
          districtSlug: '',
          craftSpecialization: '',
        }),
      ).rejects.toThrow(ApiClientError);
    });

    it('fetches authenticated user artisan profile via GET /api/artisans/me', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ok: true, data: null }),
      } as Response);

      const profile = await api.getMyArtisanProfile('jwt-buyer');
      expect(profile).toBeNull();
    });
  });

  describe('Admin Console & Audit Trail Integration', () => {
    it('fetches admin verification queue with authorization token', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          data: [
            {
              id: '11111111-1111-4111-8111-111111111111',
              userId: '22222222-2222-4222-8222-222222222222',
              shopName: 'Awadh Heritage Crafts',
              districtId: 'dist-lucknow',
              location: { city: 'Lucknow', state: 'Uttar Pradesh' },
              craftSpecializations: ['lucknow-chikankari'],
              approvalStatus: 'pending',
              verificationTier: 'identity_verified',
              giAuthorizationStatus: 'submitted_for_review',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
        }),
      } as Response);

      const verifications = await api.getAdminVerifications('jwt-store-admin');
      expect(Array.isArray(verifications)).toBe(true);
      expect(verifications).toHaveLength(1);
      expect(verifications[0]).toHaveProperty('approvalStatus', 'pending');
    });

    it('updates verification decision with audit note via POST /verifications/:id/decision', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          data: {
            artisan: {
              id: '11111111-1111-4111-8111-111111111111',
              userId: 'user-artisan-lko',
              shopName: 'Awadh Heritage Crafts',
              districtId: 'dist-lucknow',
              location: { city: 'Lucknow', state: 'Uttar Pradesh' },
              craftSpecializations: ['lucknow-chikankari'],
              approvalStatus: 'approved',
              verificationTier: 'master_craftsperson',
              giAuthorizationStatus: 'gi_authorized_user',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          },
        }),
      } as Response);

      const updated = await api.updateVerificationDecision(
        '11111111-1111-4111-8111-111111111111',
        {
          approvalStatus: 'approved',
          verificationTier: 'master_craftsperson',
          approvalNote: 'Approved after verifying state award certificate.',
        },
        'jwt-store-admin',
      );

      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('/admin/verifications/11111111-1111-4111-8111-111111111111/decision'),
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer jwt-store-admin',
          }),
        }),
      );
      expect(updated.approvalStatus).toBe('approved');
    });

    it('throws ApiClientError on 404, 500, and timeout for admin endpoints without mock fallback', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: false,
        status: 404,
        json: async () => ({
          ok: false,
          error: { code: 'ARTISAN_NOT_FOUND', message: 'Not found' },
        }),
      } as Response);

      await expect(
        api.updateVerificationDecision('missing-id', { approvalStatus: 'approved' }, 'jwt-admin'),
      ).rejects.toMatchObject({ status: 404, code: 'ARTISAN_NOT_FOUND' });

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => ({
          ok: false,
          error: { code: 'DATABASE_ERROR', message: 'DB error' },
        }),
      } as Response);

      await expect(api.getAdminVerifications('jwt-admin')).rejects.toMatchObject({
        status: 500,
        code: 'DATABASE_ERROR',
      });

      const abortErr = new Error('Aborted');
      abortErr.name = 'AbortError';
      vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(abortErr);

      await expect(api.getAdminAuditLogs('jwt-platform-admin')).rejects.toMatchObject({
        status: 504,
        code: 'TIMEOUT_ERROR',
      });
    });

    it('throws ApiClientError when admin access is unauthorized (401)', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        json: async () => ({
          ok: false,
          error: { code: 'UNAUTHORIZED', message: 'You must be signed in to access this resource.' },
        }),
      } as Response);

      await expect(api.getAdminVerifications('invalid-token')).rejects.toThrow(ApiClientError);
    });

    it('throws ApiClientError when user lacks admin privileges (403 Forbidden)', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: false,
        status: 403,
        statusText: 'Forbidden',
        json: async () => ({
          ok: false,
          error: { code: 'FORBIDDEN', message: 'You do not have permission to access this resource.' },
        }),
      } as Response);

      await expect(api.getAdminAuditLogs('demo-buyer')).rejects.toThrow(ApiClientError);
    });

    it('retrieves admin audit log entries for platform_admin', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          data: {
            items: [
              {
                id: 'log-01',
                actorId: 'admin-uuid',
                action: 'UPDATE_ARTISAN_VERIFICATION',
                targetEntity: 'artisan_profile',
                targetId: 'profile-uuid',
                previousState: { approvalStatus: 'pending' },
                newState: { approvalStatus: 'approved' },
                timestamp: new Date().toISOString(),
              },
            ],
            total: 1,
            page: 1,
            pageSize: 20,
          },
        }),
      } as Response);

      const logs = await api.getAdminAuditLogs('jwt-platform-admin');
      expect(logs.total).toBe(1);
      expect(logs.items[0]).toHaveProperty('actorId', 'admin-uuid');
      expect(logs.items[0]).toHaveProperty('action', 'UPDATE_ARTISAN_VERIFICATION');
    });
  });

  describe('Auth Client Integration', () => {
    it('provides user profile from /api/auth/me for authenticated session', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          data: {
            id: 'usr-1',
            email: 'admin@craftsure.ai',
            role: 'platform_admin',
            displayName: 'Platform Admin',
            avatarUrl: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        }),
      } as Response);

      const user = await api.getCurrentUser('jwt-admin');
      expect(user.role).toBe('platform_admin');
    });

    it('throws ApiClientError on /api/auth/me failure (500 / timeout) without silently returning a buyer profile', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => ({
          ok: false,
          error: { code: 'DATABASE_ERROR', message: 'DB failure' },
        }),
      } as Response);

      await expect(api.getCurrentUser('jwt-admin')).rejects.toMatchObject({
        status: 500,
        code: 'DATABASE_ERROR',
      });
    });

    it('issues deterministic demo login payload only in test mode', async () => {
      const login = await api.demoLogin('store_admin');
      expect(login.token).toBe('demo-store-admin');
      expect(login.user.role).toBe('store_admin');
    });
  });

  describe('AI Visual Search Client Integration', () => {
    it('configures a 55,000 ms timeout for visualSearch without altering global fetchAuthenticated timeout', async () => {
      const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          data: {
            status: 'similarity_match',
            calibratedConfidence: 0.85,
            topMatches: [],
            matchedProducts: [],
            disclaimer: 'Visual similarity indicates stylistic match only.',
          },
        }),
      } as Response);

      await api.visualSearch({ imageBase64: 'data:image/png;base64,AAAA', mimeType: 'image/png' });

      expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 55000);
    });

    it('throws ApiClientError with visual-search timeout message when visualSearch aborts', async () => {
      const abortErr = new Error('Aborted');
      abortErr.name = 'AbortError';
      vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(abortErr);

      await expect(
        api.visualSearch({ imageBase64: 'data:image/png;base64,AAAA', mimeType: 'image/png' }),
      ).rejects.toMatchObject({
        status: 504,
        code: 'TIMEOUT_ERROR',
        message: 'Visual craft analysis timed out. Please try again.',
      });
    });

    it('configures a cold-start resilient timeout and catalogue timeout message for public getProducts', async () => {
      const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          data: { items: [], total: 0, page: 1, pageSize: 50, hasNextPage: false },
        }),
      } as Response);

      await api.getProducts();
      expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), PUBLIC_CATALOGUE_TIMEOUT_MS);

      const abortErr = new Error('Aborted');
      abortErr.name = 'AbortError';
      vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(abortErr);

      await expect(api.getProducts()).rejects.toMatchObject({
        status: 504,
        code: 'TIMEOUT_ERROR',
        message: PUBLIC_CATALOGUE_TIMEOUT_MESSAGE,
      });
    });
  });

  describe('Buyer Phone OTP API Client Methods', () => {
    it('calls unauthenticated registration OTP endpoints with expected method, URL, and payload', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            ok: true,
            data: {
              challengeId: 'chal-reg-1',
              email: 'buyer@craftsure.ai',
              maskedEmail: 'b***r@craftsure.ai',
              expiresAt: '2026-12-10T10:05:00.000Z',
            },
          }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            ok: true,
            data: {
              verified: true,
              challengeId: 'chal-reg-1',
              email: 'buyer@craftsure.ai',
              registrationToken: 'reg-tok-1',
              expiresAt: '2026-12-10T10:10:00.000Z',
            },
          }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            ok: true,
            data: {
              user: {
                id: 'usr-1',
                email: 'buyer@craftsure.ai',
                emailVerified: true,
                emailVerifiedAt: '2026-12-10T10:02:00.000Z',
                role: 'buyer',
                displayName: 'Ananya',
                phone: null,
                phoneVerified: false,
                phoneVerifiedAt: null,
              },
            },
          }),
        } as Response);

      const sendRes = await api.sendRegistrationOtp({
        email: 'buyer@craftsure.ai',
      });
      expect(sendRes.challengeId).toBe('chal-reg-1');
      expect(sendRes.maskedEmail).toBe('b***r@craftsure.ai');

      const verifyRes = await api.verifyRegistrationOtp({
        challengeId: 'chal-reg-1',
        otp: '123456',
      });
      expect(verifyRes.registrationToken).toBe('reg-tok-1');

      const completeRes = await api.completeBuyerRegistration({
        challengeId: 'chal-reg-1',
        registrationToken: 'reg-tok-1',
        email: 'buyer@craftsure.ai',
        password: 'Password123!',
        displayName: 'Ananya',
      });
      expect(completeRes.user.emailVerified).toBe(true);

      expect(fetchSpy).toHaveBeenNthCalledWith(
        1,
        expect.stringMatching(/\/auth\/register\/send-otp$/),
        expect.objectContaining({
          method: 'POST',
          headers: expect.not.objectContaining({ Authorization: expect.any(String) }),
          body: JSON.stringify({ email: 'buyer@craftsure.ai' }),
        }),
      );
      expect(fetchSpy).toHaveBeenNthCalledWith(
        2,
        expect.stringMatching(/\/auth\/register\/verify-otp$/),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ challengeId: 'chal-reg-1', otp: '123456' }),
        }),
      );
      expect(fetchSpy).toHaveBeenNthCalledWith(
        3,
        expect.stringMatching(/\/auth\/register\/complete$/),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            challengeId: 'chal-reg-1',
            registrationToken: 'reg-tok-1',
            email: 'buyer@craftsure.ai',
            password: 'Password123!',
            displayName: 'Ananya',
          }),
        }),
      );
    });

    it('calls authenticated phone-linking and checkout OTP endpoints without sending a phone number on checkout send', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            ok: true,
            data: {
              challengeId: 'chal-link-1',
              email: 'buyer@craftsure.ai',
              maskedEmail: 'b***r@craftsure.ai',
              phone: '+919876543210',
              expiresAt: '2026-12-10T10:05:00.000Z',
            },
          }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            ok: true,
            data: {
              phone: '+919876543210',
              phoneVerified: true,
              phoneVerifiedAt: '2026-12-10T10:02:00.000Z',
            },
          }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            ok: true,
            data: {
              challengeId: 'chal-chk-1',
              maskedEmail: 'b***r@craftsure.ai',
              expiresAt: '2026-12-10T10:05:00.000Z',
            },
          }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            ok: true,
            data: {
              verified: true,
              checkoutOtpToken: 'chk-tok-1',
              expiresAt: '2026-12-10T10:10:00.000Z',
            },
          }),
        } as Response);

      await api.sendPhoneLinkOtp({ phone: '+919876543210' }, 'buyer-jwt');
      await api.verifyPhoneLinkOtp({ challengeId: 'chal-link-1', otp: '123456' }, 'buyer-jwt');
      const checkoutSend = await api.sendCheckoutOtp('buyer-jwt');
      expect(checkoutSend.maskedEmail).toBe('b***r@craftsure.ai');
      const checkoutVerify = await api.verifyCheckoutOtp(
        { challengeId: 'chal-chk-1', otp: '654321' },
        'buyer-jwt',
      );
      expect(checkoutVerify.checkoutOtpToken).toBe('chk-tok-1');

      expect(fetchSpy).toHaveBeenNthCalledWith(
        1,
        expect.stringMatching(/\/auth\/phone\/send-otp$/),
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({ Authorization: 'Bearer buyer-jwt' }),
        }),
      );
      expect(fetchSpy).toHaveBeenNthCalledWith(
        2,
        expect.stringMatching(/\/auth\/phone\/verify$/),
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({ Authorization: 'Bearer buyer-jwt' }),
        }),
      );
      expect(fetchSpy).toHaveBeenNthCalledWith(
        3,
        expect.stringMatching(/\/orders\/checkout-otp\/send$/),
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({ Authorization: 'Bearer buyer-jwt' }),
          body: '{}',
        }),
      );
      expect(fetchSpy).toHaveBeenNthCalledWith(
        4,
        expect.stringMatching(/\/orders\/checkout-otp\/verify$/),
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({ Authorization: 'Bearer buyer-jwt' }),
          body: JSON.stringify({ challengeId: 'chal-chk-1', otp: '654321' }),
        }),
      );
    });
  });

  describe('Artisan Studio Profile & Order API client methods', () => {
    it('calls PATCH /artisans/me with only allowlisted editable fields and Authorization header', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          data: {
            id: 'art-1',
            userId: 'u-1',
            shopName: 'Kashi Weavers',
            bio: 'Updated bio',
            location: { city: 'Varanasi', state: 'Uttar Pradesh' },
            craftSpecializations: ['banarasi-silk'],
            approvalStatus: 'approved',
            approvalNote: null,
            verificationTier: 'master_craftsperson',
            giAuthorizationStatus: 'none',
            createdAt: '2026-12-01T00:00:00.000Z',
            updatedAt: '2026-12-10T00:00:00.000Z',
          },
        }),
      } as Response);

      const updated = await api.updateMyArtisanProfile(
        {
          bio: 'Updated bio',
          locationCity: 'Varanasi',
          craftSpecializations: ['banarasi-silk'],
        },
        'artisan-jwt',
      );

      expect(updated.bio).toBe('Updated bio');
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringMatching(/\/artisans\/me$/),
        expect.objectContaining({
          method: 'PATCH',
          headers: expect.objectContaining({
            Authorization: 'Bearer artisan-jwt',
            'Content-Type': 'application/json',
          }),
          body: JSON.stringify({
            bio: 'Updated bio',
            locationCity: 'Varanasi',
            craftSpecializations: ['banarasi-silk'],
          }),
        }),
      );
    });

    it('calls GET /orders/artisan/mine with encoded query parameters', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          data: {
            items: [
              {
                id: 'CS-UP-2026-100001',
                status: 'confirmed',
                paymentMethod: 'cod',
                paymentStatus: 'pending',
                shippingDestination: {
                  recipientName: 'Ananya Sharma',
                  city: 'Prayagraj',
                  state: 'Uttar Pradesh',
                  pincode: '211001',
                  country: 'India',
                },
                lineItems: [],
                artisanSubtotalInPaise: 285000,
                isMultiArtisanOrder: false,
                createdAt: '2026-12-10T00:00:00.000Z',
                updatedAt: '2026-12-10T00:00:00.000Z',
              },
            ],
            total: 1,
            page: 2,
            pageSize: 10,
            hasNextPage: false,
          },
        }),
      } as Response);

      const res = await api.getArtisanOrders('artisan-jwt', {
        page: 2,
        pageSize: 10,
        status: 'confirmed',
      });

      expect(res.items).toHaveLength(1);
      expect(res.total).toBe(1);
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringMatching(/\/orders\/artisan\/mine\?page=2&pageSize=10&status=confirmed$/),
        expect.objectContaining({
          headers: expect.objectContaining({ Authorization: 'Bearer artisan-jwt' }),
        }),
      );
    });

    it('calls PATCH /orders/artisan/:id/status and propagates 409 MULTI_ARTISAN_ORDER_REQUIRES_ITEM_FULFILMENT', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            ok: true,
            data: {
              id: 'CS-UP-2026-100001',
              status: 'shipped',
              updatedAt: '2026-12-10T01:00:00.000Z',
            },
          }),
        } as Response)
        .mockResolvedValueOnce({
          ok: false,
          status: 409,
          json: async () => ({
            ok: false,
            error: {
              code: 'MULTI_ARTISAN_ORDER_REQUIRES_ITEM_FULFILMENT',
              message:
                'Multi-artisan orders cannot be transitioned at the whole-order level by a single artisan.',
            },
          }),
        } as Response);

      const okRes = await api.updateArtisanOrderStatus(
        'CS-UP-2026-100001',
        { status: 'shipped' },
        'artisan-jwt',
      );
      expect(okRes.status).toBe('shipped');
      expect(fetchSpy).toHaveBeenNthCalledWith(
        1,
        expect.stringMatching(/\/orders\/artisan\/CS-UP-2026-100001\/status$/),
        expect.objectContaining({
          method: 'PATCH',
          headers: expect.objectContaining({ Authorization: 'Bearer artisan-jwt' }),
          body: JSON.stringify({ status: 'shipped' }),
        }),
      );

      await expect(
        api.updateArtisanOrderStatus('CS-UP-2026-MULTI', { status: 'shipped' }, 'artisan-jwt'),
      ).rejects.toMatchObject({
        status: 409,
        code: 'MULTI_ARTISAN_ORDER_REQUIRES_ITEM_FULFILMENT',
      });
    });
  });

  describe('Phase 1.4.2 Platform Admin API Client', () => {
    it('fetches overview, users, stores, certificates, and system-status with query encoding and auth headers', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ ok: true, data: { users: { total: 5 } } }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ ok: true, data: { items: [], total: 0, page: 2, pageSize: 10, hasNextPage: false } }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ ok: true, data: { items: [], total: 0, page: 1, pageSize: 20, hasNextPage: false } }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ ok: true, data: { items: [], total: 0, page: 1, pageSize: 20, hasNextPage: false } }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ ok: true, data: { environment: 'test', aiServiceConfigured: true } }),
        } as Response);

      await api.getAdminOverview('pa-jwt');
      await api.getAdminUsers('pa-jwt', { page: 2, pageSize: 10, role: 'buyer', q: 'meera' });
      await api.getAdminStores('pa-jwt', { status: 'suspended' });
      await api.getAdminCertificates('pa-jwt', { status: 'active' });
      await api.getAdminSystemStatus('pa-jwt');

      expect(fetchSpy).toHaveBeenNthCalledWith(
        1,
        expect.stringMatching(/\/admin\/overview$/),
        expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer pa-jwt' }) }),
      );
      expect(fetchSpy).toHaveBeenNthCalledWith(
        2,
        expect.stringMatching(/\/admin\/users\?page=2&pageSize=10&role=buyer&q=meera$/),
        expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer pa-jwt' }) }),
      );
      expect(fetchSpy).toHaveBeenNthCalledWith(
        3,
        expect.stringMatching(/\/admin\/stores\?status=suspended$/),
        expect.anything(),
      );
      expect(fetchSpy).toHaveBeenNthCalledWith(
        4,
        expect.stringMatching(/\/admin\/certificates\?status=active$/),
        expect.anything(),
      );
      expect(fetchSpy).toHaveBeenNthCalledWith(
        5,
        expect.stringMatching(/\/admin\/system-status$/),
        expect.anything(),
      );
    });

    it('sends PATCH /admin/users/:id/role, POST /ai/sync-products, and POST /admin/orders/reconcile-expired', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ ok: true, data: { id: 'u1', role: 'store_admin' } }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ ok: true, data: { indexedCount: 12 } }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ ok: true, data: { releasedOrderIds: ['ORD-1'] } }),
        } as Response);

      const user = await api.updateAdminUserRole('u1', 'store_admin', 'pa-jwt');
      expect(user.role).toBe('store_admin');

      const sync = await api.syncAiProducts('pa-jwt');
      expect(sync['indexedCount']).toBe(12);

      const rec = await api.reconcileExpiredAdminOrders('pa-jwt', 45);
      expect(rec.releasedOrderIds).toEqual(['ORD-1']);

      expect(fetchSpy).toHaveBeenNthCalledWith(
        1,
        expect.stringMatching(/\/admin\/users\/u1\/role$/),
        expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ role: 'store_admin' }) }),
      );
      expect(fetchSpy).toHaveBeenNthCalledWith(
        2,
        expect.stringMatching(/\/ai\/sync-products$/),
        expect.objectContaining({ method: 'POST', body: JSON.stringify({}) }),
      );
      expect(fetchSpy).toHaveBeenNthCalledWith(
        3,
        expect.stringMatching(/\/admin\/orders\/reconcile-expired$/),
        expect.objectContaining({ method: 'POST', body: JSON.stringify({ ttlMinutes: 45 }) }),
      );
    });
  });
});
