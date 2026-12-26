import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import type { User } from '@supabase/supabase-js';
import ArtisanDashboardPage from './page';
import * as AuthContextModule from '@/lib/auth/AuthContext';
import { api } from '@/lib/api/client';
import type { ArtisanProfile } from '@craftsure/shared-types';

const mockReplace = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: mockReplace,
    prefetch: vi.fn(),
  }),
  usePathname: () => '/artisan/dashboard',
}));

describe('ArtisanDashboardPage Overview & Access Control', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockReplace.mockReset();
  });

  it('redirects unauthenticated visitors to sign-in', async () => {
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: null,
      session: null,
      profile: null,
      artisanProfile: null,
      token: null,
      isLoading: false,
      profileError: null,
      isAuthenticated: false,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });

    render(<ArtisanDashboardPage />);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/auth/sign-in?returnUrl=/artisan/dashboard');
    });
  });

  it('denies access when buyer attempts to open /artisan/dashboard directly', async () => {
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: { id: 'u-buyer', email: 'buyer@craftsure.ai' } as unknown as User,
      session: null,
      profile: {
        id: 'u-buyer',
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

    render(<ArtisanDashboardPage />);

    expect(await screen.findByRole('heading', { name: /access denied/i })).toBeInTheDocument();
  });

  it('redirects pending artisan back to /artisan/apply even if frontend role claims artisan', async () => {
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: { id: 'u-art', email: 'art@craftsure.ai' } as unknown as User,
      session: null,
      profile: {
        id: 'u-art',
        email: 'art@craftsure.ai',
        role: 'artisan',
        displayName: 'Pending Artisan',
      },
      artisanProfile: null,
      token: 'jwt-art',
      isLoading: false,
      profileError: null,
      isAuthenticated: true,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });

    vi.spyOn(api, 'getMyArtisanProfile').mockResolvedValue({
      id: 'p1',
      userId: 'u-art',
      shopName: 'Unapproved Studio',
      bio: '',
      districtId: 'dist-lucknow',
      location: { city: 'Lucknow', state: 'Uttar Pradesh' },
      craftSpecializations: ['lucknow-chikankari'],
      approvalStatus: 'pending',
      approvalNote: null,
      verificationTier: 'unverified',
      artisanPehchanCardNumber: null,
      giAuthorizationStatus: 'none',
      giAuthorizedUserNumber: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    render(<ArtisanDashboardPage />);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/artisan/apply');
    });
  });

  it('renders workshop overview KPIs and recent orders for approved artisan', async () => {
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: { id: 'u-art', email: 'art@craftsure.ai' } as unknown as User,
      session: null,
      profile: {
        id: 'u-art',
        email: 'art@craftsure.ai',
        role: 'artisan',
        displayName: 'Approved Artisan',
      },
      artisanProfile: null,
      token: 'jwt-art',
      isLoading: false,
      profileError: null,
      isAuthenticated: true,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });

    const approvedProfile: ArtisanProfile = {
      id: 'p1',
      userId: 'u-art',
      shopName: 'Kashi Kadwa Heritage Guild',
      bio: 'Verified silk weavers',
      districtId: 'dist-varanasi',
      location: { city: 'Varanasi', state: 'Uttar Pradesh' },
      craftSpecializations: ['banarasi-silk'],
      approvalStatus: 'approved',
      approvalNote: 'Verified in Varanasi.',
      verificationTier: 'master_craftsperson',
      artisanPehchanCardNumber: 'UP/VNS/112',
      giAuthorizationStatus: 'gi_authorized_user',
      giAuthorizedUserNumber: 'GI/AU/112',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    vi.spyOn(api, 'getMyArtisanProfile').mockResolvedValue(approvedProfile);
    vi.spyOn(api, 'getMyProducts').mockResolvedValue([
      {
        id: 'prod-1',
        artisanId: 'p1',
        artisanShopName: 'Kashi Kadwa Heritage Guild',
        title: 'Banarasi Saree',
        description: 'Pure silk.',
        category: 'textiles_handloom',
        craftType: 'banarasi-silk',
        techniques: [],
        priceInPaise: 500000,
        stockCount: 2,
        images: [],
        status: 'active',
        tags: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        id: 'prod-2',
        artisanId: 'p1',
        artisanShopName: 'Kashi Kadwa Heritage Guild',
        title: 'Draft Stole',
        description: 'Pending stole.',
        category: 'textiles_handloom',
        craftType: 'banarasi-silk',
        techniques: [],
        priceInPaise: 150000,
        stockCount: 4,
        images: [],
        status: 'draft',
        tags: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]);
    vi.spyOn(api, 'getArtisanOrders').mockResolvedValue({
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
          lineItems: [
            {
              productId: 'prod-1',
              quantity: 1,
              snapshotPriceInPaise: 500000,
              snapshotTitle: 'Banarasi Saree',
              snapshotImageUrl: null,
            },
          ],
          artisanSubtotalInPaise: 500000,
          isMultiArtisanOrder: false,
          createdAt: '2026-12-10T10:00:00.000Z',
          updatedAt: '2026-12-10T10:00:00.000Z',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 5,
      hasNextPage: false,
    });

    render(<ArtisanDashboardPage />);

    expect(
      await screen.findByRole('heading', { name: 'Kashi Kadwa Heritage Guild' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/store approved/i)).toBeInTheDocument();
    expect(await screen.findByText('CS-UP-2026-100001')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /manage products/i })).toHaveAttribute(
      'href',
      '/artisan/dashboard/products',
    );
  });
});
