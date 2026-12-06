import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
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
}));

vi.mock('@/components/layout/Header/Header', () => ({
  Header: () => <header data-testid="mock-header" />,
}));

describe('ArtisanDashboardPage Access Control (apps/web/app/artisan/dashboard/page)', () => {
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

  it('renders Artisan Studio when backend confirms artisan role and approved status', async () => {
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

    render(<ArtisanDashboardPage />);

    expect(
      await screen.findByRole('heading', { name: 'Kashi Kadwa Heritage Guild' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/store approved/i)).toBeInTheDocument();
  });

  it('loads artisan products and submits a new product for moderation review', async () => {
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: { id: 'u-art', email: 'artisan@craftsure.ai' } as unknown as User,
      session: null,
      profile: {
        id: 'u-art',
        email: 'artisan@craftsure.ai',
        role: 'artisan',
        displayName: 'Master Weaver',
      },
      artisanProfile: null,
      token: 'jwt-artisan-b2',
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
      approvalNote: null,
      verificationTier: 'master_craftsperson',
      artisanPehchanCardNumber: 'UP/VNS/112',
      giAuthorizationStatus: 'none',
      giAuthorizedUserNumber: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    vi.spyOn(api, 'getMyArtisanProfile').mockResolvedValue(approvedProfile);
    vi.spyOn(api, 'getDistricts').mockResolvedValue([]);
    vi.spyOn(api, 'getCrafts').mockResolvedValue([]);
    vi.spyOn(api, 'getMyProducts').mockResolvedValue([
      {
        id: 'prod-1',
        artisanId: 'p1',
        artisanShopName: 'Kashi Kadwa Heritage Guild',
        title: 'Existing Banarasi Dupatta',
        description: 'Pure silk handloom dupatta.',
        category: 'textiles_handloom',
        craftType: 'banarasi-silk',
        techniques: ['Kadwa'],
        materials: ['Katan Silk'],
        originDistrict: 'Varanasi',
        isGiCraftItem: false,
        priceInPaise: 450000,
        stockCount: 3,
        images: [],
        status: 'draft',
        tags: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        moderationNote: null,
      },
    ]);
    const createSpy = vi.spyOn(api, 'createArtisanProduct').mockResolvedValue({
      id: 'prod-2',
      artisanId: 'p1',
      artisanShopName: 'Kashi Kadwa Heritage Guild',
      title: 'Handwoven Silk Stole',
      description: 'Handcrafted Banarasi silk stole with zari border.',
      category: 'textiles_handloom',
      craftType: 'textiles_handloom',
      techniques: [],
      materials: [],
      isGiCraftItem: false,
      priceInPaise: 285000,
      stockCount: 5,
      images: [],
      status: 'draft',
      tags: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    render(<ArtisanDashboardPage />);

    expect(await screen.findByText('Existing Banarasi Dupatta')).toBeInTheDocument();
    expect(screen.getByText('Pending Review')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /add new product/i }));
    fireEvent.change(screen.getByPlaceholderText(/Hand-Embroidered Lucknowi Chikankari Kurta/i), {
      target: { value: 'Handwoven Silk Stole' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Describe craftsmanship/i), {
      target: { value: 'Handcrafted Banarasi silk stole with zari border.' },
    });
    fireEvent.change(screen.getByPlaceholderText('2850'), {
      target: { value: '2850' },
    });

    fireEvent.click(screen.getByRole('button', { name: /submit product for review/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Handwoven Silk Stole',
          priceInPaise: 285000,
        }),
        'jwt-artisan-b2',
      );
    });
    expect(await screen.findByText(/submitted for admin moderation review/i)).toBeInTheDocument();
  });
});
