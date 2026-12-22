import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import type { User } from '@supabase/supabase-js';
import ArtisanVerificationPage from './page';
import * as AuthContextModule from '@/lib/auth/AuthContext';
import { api } from '@/lib/api/client';

describe('ArtisanVerificationPage (apps/web/app/artisan/dashboard/verification/page)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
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
      token: 'jwt-artisan',
      isLoading: false,
      profileError: null,
      isAuthenticated: true,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });
  });

  it('renders decoupled verification axes, AI disclaimer, and product provenance certificates', async () => {
    vi.spyOn(api, 'getMyArtisanProfile').mockResolvedValue({
      id: 'p1',
      userId: 'u-art',
      shopName: 'Awadh Heritage Crafts',
      bio: 'Chikankari',
      districtId: 'dist-lucknow',
      location: { city: 'Lucknow', state: 'Uttar Pradesh' },
      craftSpecializations: ['lucknow-chikankari'],
      approvalStatus: 'approved',
      approvalNote: 'Verified during cluster census.',
      verificationTier: 'master_craftsperson',
      artisanPehchanCardNumber: 'UP/LKO/0492',
      giAuthorizationStatus: 'gi_authorized_user',
      giAuthorizedUserNumber: 'GI/AU/7890/119',
      verifiedAt: '2026-12-01T00:00:00.000Z',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    });

    vi.spyOn(api, 'getMyProducts').mockResolvedValue([
      {
        id: 'prod-1',
        artisanId: 'p1',
        artisanShopName: 'Awadh Heritage Crafts',
        title: 'Mulmul Chikankari Kurta',
        description: 'Pure mulmul.',
        category: 'textiles_handloom',
        craftType: 'lucknow-chikankari',
        techniques: [],
        priceInPaise: 285000,
        stockCount: 4,
        images: [],
        status: 'active',
        tags: [],
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
    ]);

    vi.spyOn(api, 'getProductProvenance').mockResolvedValue({
      productId: 'prod-1',
      isVerifiedArtisan: true,
      isGiCertified: true,
      originDistrict: 'Lucknow',
      originCluster: 'Old Chowk',
      districtSlug: 'lucknow',
      craft: null,
      artisan: {
        id: 'p1',
        shopName: 'Awadh Heritage Crafts',
        approvalStatus: 'approved',
        verificationTier: 'master_craftsperson',
        giAuthorizationStatus: 'gi_authorized_user',
        giAuthorizedUserNumber: 'GI/AU/7890/119',
      },
      officialCitation: null,
      verificationHistory: [],
      certificate: {
        id: 'cert-1',
        certificateCode: 'CS-CERT-2026-AABBCCDD',
        status: 'active',
        provenanceHash: 'abc',
        issuedAt: '2026-12-05T00:00:00.000Z',
      },
    });

    render(<ArtisanVerificationPage />);

    expect(await screen.findByText('UP/LKO/0492')).toBeInTheDocument();
    expect(screen.getByText('GI/AU/7890/119')).toBeInTheDocument();
    expect(screen.getByText(/ai visual similarity never proves/i)).toBeInTheDocument();
    expect(await screen.findByText(/CS-CERT-2026-AABBCCDD/)).toBeInTheDocument();
  });
});
