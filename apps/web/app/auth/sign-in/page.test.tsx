import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import type { Session, User } from '@supabase/supabase-js';
import SignInPage from './page';
import * as supabaseClientModule from '@/lib/supabase/client';
import { api } from '@/lib/api/client';
import type { ArtisanProfile, UserRole } from '@craftsure/shared-types';

const mockPush = vi.fn();
let mockReturnUrl: string | null = null;

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
  useSearchParams: () => ({
    get: (key: string) => (key === 'returnUrl' ? mockReturnUrl : null),
  }),
}));

vi.mock('@/components/layout/Header/Header', () => ({
  Header: () => <header data-testid="mock-header" />,
}));

describe('SignInPage Role-Based Routing (apps/web/app/auth/sign-in/page)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockPush.mockReset();
    mockReturnUrl = null;
  });

  async function submitCredentials(email: string) {
    const user = userEvent.setup();
    render(<SignInPage />);
    await user.type(screen.getByLabelText(/email address/i), email);
    await user.type(screen.getByLabelText(/^password$/i), 'StrongPass123!');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));
  }

  function mockSignInSession(role: UserRole, artisanProfile: ArtisanProfile | null = null) {
    vi.spyOn(supabaseClientModule, 'signInWithPassword').mockResolvedValue({
      data: {
        user: { id: 'usr-1', email: `${role}@craftsure.ai` } as unknown as User,
        session: { access_token: 'valid-jwt' } as unknown as Session,
      },
      error: null,
    });
    vi.spyOn(api, 'getCurrentUser').mockResolvedValue({
      id: 'usr-1',
      email: `${role}@craftsure.ai`,
      role,
      displayName: 'Test User',
      avatarUrl: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    vi.spyOn(api, 'getMyArtisanProfile').mockResolvedValue(artisanProfile);
  }

  it('routes buyer without application to /browse', async () => {
    mockSignInSession('buyer', null);
    await submitCredentials('buyer@craftsure.ai');

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('/browse');
    });
  });

  it('routes approved artisan to /artisan/dashboard', async () => {
    mockSignInSession('artisan', {
      id: 'art-1',
      userId: 'usr-1',
      shopName: 'Kashi Loom',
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
    await submitCredentials('artisan@craftsure.ai');

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('/artisan/dashboard');
    });
  });

  it('routes pending artisan applicant to /artisan/apply', async () => {
    mockSignInSession('buyer', {
      id: 'art-pending',
      userId: 'usr-1',
      shopName: 'Pending Studio',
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
    await submitCredentials('pending@craftsure.ai');

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('/artisan/apply');
    });
  });

  it('routes store_admin to /store/dashboard and platform_admin to /admin', async () => {
    for (const role of ['store_admin', 'platform_admin'] as const) {
      mockPush.mockReset();
      mockSignInSession(role);
      const { unmount } = render(<SignInPage />);
      const user = userEvent.setup();
      await user.type(screen.getByLabelText(/email address/i), `${role}@craftsure.ai`);
      await user.type(screen.getByLabelText(/^password$/i), 'StrongPass123!');
      await user.click(screen.getByRole('button', { name: /^sign in$/i }));

      const expectedRoute = role === 'platform_admin' ? '/admin' : '/store/dashboard';
      await waitFor(() => {
        expect(mockPush).toHaveBeenCalledWith(expectedRoute);
      });
      unmount();
    }
  });

  it('prevents buyer from using returnUrl=/admin and falls back to /browse', async () => {
    mockReturnUrl = '/admin';
    mockSignInSession('buyer', null);
    await submitCredentials('buyer@craftsure.ai');

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('/browse');
    });
  });

  it('honors legitimate /checkout returnUrl for buyer', async () => {
    mockReturnUrl = '/checkout';
    mockSignInSession('buyer', null);
    await submitCredentials('buyer@craftsure.ai');

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('/checkout');
    });
  });

  it('does NOT redirect or downgrade to buyer when /api/auth/me fails during login', async () => {
    vi.spyOn(supabaseClientModule, 'signInWithPassword').mockResolvedValue({
      data: {
        user: { id: 'usr-admin', email: 'admin@craftsure.ai' } as unknown as User,
        session: { access_token: 'valid-jwt' } as unknown as Session,
      },
      error: null,
    });
    vi.spyOn(api, 'getCurrentUser').mockRejectedValue(new Error('500 Server Error'));

    await submitCredentials('admin@craftsure.ai');

    expect(
      await screen.findByText(/could not verify your account role with the server/i),
    ).toBeInTheDocument();
    expect(mockPush).not.toHaveBeenCalled();
  });
});
