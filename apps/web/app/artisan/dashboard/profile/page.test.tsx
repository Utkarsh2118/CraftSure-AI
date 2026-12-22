import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import type { User } from '@supabase/supabase-js';
import type { ArtisanProfile } from '@craftsure/shared-types';
import ArtisanProfilePage from './page';
import * as AuthContextModule from '@/lib/auth/AuthContext';
import { api } from '@/lib/api/client';

const sampleProfile: ArtisanProfile = {
  id: 'art-1',
  userId: 'u-art',
  shopName: 'Kashi Kadwa Guild',
  bio: 'Traditional silk weavers.',
  districtId: 'dist-varanasi',
  clusterOrVillage: 'Madanpura',
  location: { city: 'Varanasi', state: 'Uttar Pradesh' },
  craftSpecializations: ['banarasi-silk'],
  approvalStatus: 'approved',
  approvalNote: 'Verified',
  verificationTier: 'master_craftsperson',
  artisanPehchanCardNumber: 'UP/VNS/112',
  giAuthorizationStatus: 'gi_authorized_user',
  giAuthorizedUserNumber: 'GI/AU/112',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

describe('ArtisanProfilePage (apps/web/app/artisan/dashboard/profile/page)', () => {
  const refreshProfileMock = vi.fn().mockResolvedValue(null);

  beforeEach(() => {
    vi.restoreAllMocks();
    refreshProfileMock.mockClear();
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: { id: 'u-art', email: 'artisan@craftsure.ai' } as unknown as User,
      session: null,
      profile: {
        id: 'u-art',
        email: 'artisan@craftsure.ai',
        role: 'artisan',
        displayName: 'Master Weaver',
      },
      artisanProfile: sampleProfile,
      token: 'jwt-artisan',
      isLoading: false,
      profileError: null,
      isAuthenticated: true,
      syncSessionProfile: vi.fn(),
      refreshProfile: refreshProfileMock,
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });
  });

  it('loads profile, displays read-only statutory fields, and submits only editable fields', async () => {
    vi.spyOn(api, 'getMyArtisanProfile').mockResolvedValue(sampleProfile);
    const updateSpy = vi.spyOn(api, 'updateMyArtisanProfile').mockResolvedValue({
      ...sampleProfile,
      bio: 'Updated heritage silk bio.',
      location: { city: 'Varanasi', state: 'Uttar Pradesh' },
    });

    render(<ArtisanProfilePage />);

    expect(await screen.findByText('Kashi Kadwa Guild')).toBeInTheDocument();
    expect(screen.getByText('UP/VNS/112')).toBeInTheDocument();
    expect(screen.getByText('GI/AU/112')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/workshop bio/i), {
      target: { value: 'Updated heritage silk bio.' },
    });
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /save profile changes/i }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        {
          bio: 'Updated heritage silk bio.',
          clusterOrVillage: 'Madanpura',
          locationCity: 'Varanasi',
          craftSpecializations: ['banarasi-silk'],
        },
        'jwt-artisan',
      );
    });
    expect(await screen.findByText(/updated successfully/i)).toBeInTheDocument();
    expect(refreshProfileMock).toHaveBeenCalledTimes(1);
  });

  it('validates city length before calling update API', async () => {
    vi.spyOn(api, 'getMyArtisanProfile').mockResolvedValue(sampleProfile);
    const updateSpy = vi.spyOn(api, 'updateMyArtisanProfile');

    render(<ArtisanProfilePage />);

    const cityInput = await screen.findByLabelText(/^city/i);
    fireEvent.change(cityInput, { target: { value: 'A' } });
    fireEvent.click(screen.getByRole('button', { name: /save profile changes/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/at least 2 characters/i);
    expect(updateSpy).not.toHaveBeenCalled();
  });
});
