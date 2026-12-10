import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import React from 'react';
import type { User } from '@supabase/supabase-js';
import AdminConsolePage from './page';
import * as AuthContextModule from '@/lib/auth/AuthContext';
import { api } from '@/lib/api/client';
import type { ArtisanProfile } from '@craftsure/shared-types';

vi.mock('@/components/layout/Header/Header', () => ({
  Header: () => <header data-testid="mock-header" />,
}));

const samplePersistedArtisan: ArtisanProfile = {
  id: '11111111-2222-4333-8444-555555555555',
  userId: '66666666-7777-4888-8999-000000000000',
  shopName: 'Verified Persisted Workshop',
  bio: 'Real DB profile',
  districtId: 'dist-lucknow',
  location: { city: 'Lucknow', state: 'Uttar Pradesh' },
  craftSpecializations: ['lucknow-chikankari'],
  approvalStatus: 'pending',
  approvalNote: null,
  verificationTier: 'identity_verified',
  artisanPehchanCardNumber: 'UP/LKO/001',
  giAuthorizationStatus: 'submitted_for_review',
  giAuthorizedUserNumber: 'GI/AU/001',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

describe('AdminConsolePage Role Separation (apps/web/app/admin/page)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('denies access to buyer role and renders Access Denied', () => {
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: { id: 'u1', email: 'buyer@craftsure.ai' } as unknown as User,
      session: null,
      profile: {
        id: 'u1',
        email: 'buyer@craftsure.ai',
        role: 'buyer',
        displayName: 'Buyer',
      },
      artisanProfile: null,
      token: 'jwt-buyer',
      isLoading: false,
      profileError: null,
      isAuthenticated: true,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });

    render(<AdminConsolePage />);
    expect(screen.getByRole('heading', { name: /access denied/i })).toBeInTheDocument();
  });

  it('store_admin loads verifications WITHOUT requesting platform-admin audit logs and disables GI mutation buttons', async () => {
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: { id: 'sa1', email: 'curator@craftsure.ai' } as unknown as User,
      session: null,
      profile: {
        id: 'sa1',
        email: 'curator@craftsure.ai',
        role: 'store_admin',
        displayName: 'Store Curator',
      },
      artisanProfile: null,
      token: 'jwt-store-admin',
      isLoading: false,
      profileError: null,
      isAuthenticated: true,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });

    const verificationsSpy = vi
      .spyOn(api, 'getAdminVerifications')
      .mockResolvedValue([samplePersistedArtisan]);
    const auditLogsSpy = vi.spyOn(api, 'getAdminAuditLogs');

    render(<AdminConsolePage />);

    expect(
      await screen.findByRole('heading', { name: 'Verified Persisted Workshop' }),
    ).toBeInTheDocument();
    expect(verificationsSpy).toHaveBeenCalledWith('jwt-store-admin');
    expect(auditLogsSpy).not.toHaveBeenCalled();

    // Platform-admin-only GI controls must be locked for store_admin
    expect(
      screen.getByText(/statutory gi authorization controls are restricted to platform administrators/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'gi authorized user' })).not.toBeInTheDocument();
  });

  it('platform_admin loads verifications even if audit logs fail', async () => {
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: { id: 'pa1', email: 'admin@craftsure.ai' } as unknown as User,
      session: null,
      profile: {
        id: 'pa1',
        email: 'admin@craftsure.ai',
        role: 'platform_admin',
        displayName: 'Platform Admin',
      },
      artisanProfile: null,
      token: 'jwt-platform-admin',
      isLoading: false,
      profileError: null,
      isAuthenticated: true,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });

    vi.spyOn(api, 'getAdminVerifications').mockResolvedValue([samplePersistedArtisan]);
    vi.spyOn(api, 'getAdminAuditLogs').mockRejectedValue(new Error('Audit log table unavailable'));

    render(<AdminConsolePage />);

    expect(
      await screen.findByRole('heading', { name: 'Verified Persisted Workshop' }),
    ).toBeInTheDocument();
    expect(await screen.findByText(/audit logs unavailable/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /gi authorized user/i })).toBeInTheDocument();
    });
  });

  it('renders empty database state without showing fake INITIAL_ARTISANS mock records', async () => {
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: { id: 'pa1', email: 'admin@craftsure.ai' } as unknown as User,
      session: null,
      profile: {
        id: 'pa1',
        email: 'admin@craftsure.ai',
        role: 'platform_admin',
        displayName: 'Platform Admin',
      },
      artisanProfile: null,
      token: 'jwt-platform-admin',
      isLoading: false,
      profileError: null,
      isAuthenticated: true,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });

    vi.spyOn(api, 'getAdminVerifications').mockResolvedValue([]);
    vi.spyOn(api, 'getAdminAuditLogs').mockResolvedValue([]);

    render(<AdminConsolePage />);

    expect(
      await screen.findByText(/no persisted artisan applications were found in the database/i),
    ).toBeInTheDocument();
    expect(screen.queryByText('Awadh Heritage Crafts')).not.toBeInTheDocument();
  });

  it('allows admin to inspect pending products, require rejection reason, and approve product', async () => {
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: { id: 'sa1', email: 'storeadmin@craftsure.ai' } as unknown as User,
      session: null,
      profile: {
        id: 'sa1',
        email: 'storeadmin@craftsure.ai',
        role: 'store_admin',
        displayName: 'Store Admin',
      },
      artisanProfile: null,
      token: 'jwt-store-admin-b2',
      isLoading: false,
      profileError: null,
      isAuthenticated: true,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });

    vi.spyOn(api, 'getAdminVerifications').mockResolvedValue([]);
    vi.spyOn(api, 'getAdminProducts').mockResolvedValue([
      {
        id: '70000000-0000-4000-8000-000000000001',
        artisanId: 'p1',
        artisanShopName: 'Awadh Heritage Crafts',
        title: 'Pending Chikankari Kurta',
        description: 'Pure mulmul cotton kurta.',
        category: 'textiles_handloom',
        craftType: 'chikankari',
        techniques: ['Bakhiya'],
        materials: ['Mulmul'],
        originDistrict: 'Lucknow',
        isGiCraftItem: false,
        priceInPaise: 285000,
        stockCount: 4,
        images: [],
        status: 'draft',
        tags: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        moderationNote: null,
      },
    ]);
    const moderateSpy = vi.spyOn(api, 'moderateAdminProduct').mockResolvedValue({
      product: {
        id: '70000000-0000-4000-8000-000000000001',
        artisanId: 'p1',
        artisanShopName: 'Awadh Heritage Crafts',
        title: 'Pending Chikankari Kurta',
        description: 'Pure mulmul cotton kurta.',
        category: 'textiles_handloom',
        craftType: 'chikankari',
        techniques: ['Bakhiya'],
        materials: ['Mulmul'],
        originDistrict: 'Lucknow',
        isGiCraftItem: false,
        priceInPaise: 285000,
        stockCount: 4,
        images: [],
        status: 'active',
        tags: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        moderationNote: null,
      },
      audit: {
        id: 'aud-1',
        actorId: 'sa1',
        action: 'APPROVE_PRODUCT',
        targetEntity: 'product',
        targetId: '70000000-0000-4000-8000-000000000001',
        previousState: { status: 'draft' },
        newState: { status: 'active' },
        timestamp: new Date().toISOString(),
      },
    });

    render(<AdminConsolePage />);

    fireEvent.click(await screen.findByRole('button', { name: /product moderation/i }));

    expect(await screen.findByRole('heading', { name: 'Pending Chikankari Kurta' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /reject with reason/i }));
    expect(await screen.findByText(/please provide a rejection reason/i)).toBeInTheDocument();
    expect(moderateSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /approve & publish/i }));
    await waitFor(() => {
      expect(moderateSpy).toHaveBeenCalledWith(
        '70000000-0000-4000-8000-000000000001',
        { decision: 'approve' },
        'jwt-store-admin-b2',
      );
    });
  });

  it('loads Orders & Payments tab and advances confirmed order to shipped', async () => {
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: { id: 'sa1', email: 'storeadmin@craftsure.ai' } as unknown as User,
      session: null,
      profile: {
        id: 'sa1',
        email: 'storeadmin@craftsure.ai',
        role: 'store_admin',
        displayName: 'Store Admin',
      },
      artisanProfile: null,
      token: 'jwt-store-admin-d1',
      isLoading: false,
      profileError: null,
      isAuthenticated: true,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });

    vi.spyOn(api, 'getAdminVerifications').mockResolvedValue([]);
    vi.spyOn(api, 'getAdminOrders').mockResolvedValue({
      summary: {
        totalOrders: 1,
        pendingOrders: 0,
        confirmedOrders: 1,
        shippedOrders: 0,
        deliveredOrders: 0,
        cancelledOrders: 0,
        paidRevenuePaise: 285000,
        pendingPaymentCount: 0,
      },
      orders: [
        {
          id: 'CS-UP-2026-500001',
          buyerId: 'b1',
          buyerName: 'Ananya',
          buyerEmail: 'ananya@example.in',
          buyerPhone: '9876543210',
          status: 'confirmed',
          paymentMethod: 'razorpay',
          paymentStatus: 'paid',
          razorpayOrderId: 'order_1',
          razorpayPaymentId: 'pay_1',
          totalInPaise: 285000,
          shippingCity: 'Lucknow',
          shippingState: 'Uttar Pradesh',
          shippingPincode: '226001',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          lineItems: [
            {
              productId: 'p1',
              quantity: 1,
              snapshotPriceInPaise: 285000,
              snapshotTitle: 'Mulmul Chikankari Kurta',
            },
          ],
        },
      ],
    });
    const updateStatusSpy = vi.spyOn(api, 'updateAdminOrderStatus').mockResolvedValue({
      id: 'CS-UP-2026-500001',
      status: 'shipped',
      paymentStatus: 'paid',
    });

    render(<AdminConsolePage />);

    fireEvent.click(await screen.findByRole('button', { name: /orders & payments/i }));

    expect(await screen.findByRole('heading', { name: 'Order CS-UP-2026-500001' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /mark shipped/i }));
    await waitFor(() => {
      expect(updateStatusSpy).toHaveBeenCalledWith(
        'CS-UP-2026-500001',
        { status: 'shipped' },
        'jwt-store-admin-d1',
      );
    });
  });
});
