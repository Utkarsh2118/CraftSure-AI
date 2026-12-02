import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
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
});
