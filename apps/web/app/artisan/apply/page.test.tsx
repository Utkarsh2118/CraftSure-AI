import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import type { User } from '@supabase/supabase-js';
import ArtisanApplyPage from './page';
import * as AuthContextModule from '@/lib/auth/AuthContext';
import { api, ApiClientError } from '@/lib/api/client';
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

describe('ArtisanApplyPage Status & Submission Flows (apps/web/app/artisan/apply/page)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockReplace.mockReset();
  });

  function mockBuyerAuth() {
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
  }

  it('displays pending application status and prevents duplicate submission', async () => {
    mockBuyerAuth();
    const pendingProfile: ArtisanProfile = {
      id: 'app-123',
      userId: 'u-buyer',
      shopName: 'Awadh Craft Collective',
      bio: '',
      districtId: 'dist-lucknow',
      location: { city: 'Lucknow', state: 'Uttar Pradesh' },
      craftSpecializations: ['lucknow-chikankari'],
      approvalStatus: 'pending',
      approvalNote: null,
      verificationTier: 'identity_verified',
      artisanPehchanCardNumber: 'UP/LKO/789',
      giAuthorizationStatus: 'none',
      giAuthorizedUserNumber: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    vi.spyOn(api, 'getMyArtisanProfile').mockResolvedValue(pendingProfile);

    render(<ArtisanApplyPage />);

    expect(
      await screen.findByRole('heading', { name: /application under review/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('Awadh Craft Collective')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /submit application for audit/i }),
    ).not.toBeInTheDocument();
  });

  it('displays rejected/suspended status with reviewer note and next steps', async () => {
    mockBuyerAuth();
    const rejectedProfile: ArtisanProfile = {
      id: 'app-rejected',
      userId: 'u-buyer',
      shopName: 'Blocked Studio',
      bio: '',
      districtId: 'dist-lucknow',
      location: { city: 'Lucknow', state: 'Uttar Pradesh' },
      craftSpecializations: ['lucknow-chikankari'],
      approvalStatus: 'rejected',
      approvalNote: 'Pehchan card number could not be validated.',
      verificationTier: 'unverified',
      artisanPehchanCardNumber: null,
      giAuthorizationStatus: 'none',
      giAuthorizedUserNumber: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    vi.spyOn(api, 'getMyArtisanProfile').mockResolvedValue(rejectedProfile);

    render(<ArtisanApplyPage />);

    expect(
      await screen.findByRole('heading', { name: /application not approved/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Pehchan card number could not be validated/i)).toBeInTheDocument();
  });

  it('redirects already approved artisan to /artisan/dashboard', async () => {
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: { id: 'u-art', email: 'art@craftsure.ai' } as unknown as User,
      session: null,
      profile: {
        id: 'u-art',
        email: 'art@craftsure.ai',
        role: 'artisan',
        displayName: 'Artisan',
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
      id: 'app-ok',
      userId: 'u-art',
      shopName: 'Approved Looms',
      bio: '',
      districtId: 'dist-varanasi',
      location: { city: 'Varanasi', state: 'Uttar Pradesh' },
      craftSpecializations: ['banarasi-silk'],
      approvalStatus: 'approved',
      approvalNote: null,
      verificationTier: 'master_craftsperson',
      artisanPehchanCardNumber: null,
      giAuthorizationStatus: 'none',
      giAuthorizedUserNumber: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    render(<ArtisanApplyPage />);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/artisan/dashboard');
    });
  });

  it('displays 409 conflict message if concurrent duplicate submission occurs', async () => {
    mockBuyerAuth();
    vi.spyOn(api, 'getMyArtisanProfile').mockResolvedValue(null);
    vi.spyOn(api, 'registerArtisan').mockRejectedValue(
      new ApiClientError(409, 'Already submitted', 'DUPLICATE_APPLICATION'),
    );

    const user = userEvent.setup();
    render(<ArtisanApplyPage />);

    const shopInput = await screen.findByLabelText(/artisan workshop \/ shop name/i);
    await user.type(shopInput, 'Concurrent Guild');
    await user.click(screen.getByRole('button', { name: /submit application for audit/i }));

    expect(
      await screen.findByText(/an artisan application has already been submitted for this account/i),
    ).toBeInTheDocument();
  });
});
