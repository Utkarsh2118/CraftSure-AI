import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import type { User } from '@supabase/supabase-js';
import ArtisanSettingsPage from './page';
import * as AuthContextModule from '@/lib/auth/AuthContext';

const mockReplace = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: mockReplace,
    prefetch: vi.fn(),
  }),
}));

describe('ArtisanSettingsPage (apps/web/app/artisan/dashboard/settings/page)', () => {
  const signOutMock = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    vi.restoreAllMocks();
    mockReplace.mockReset();
    signOutMock.mockClear();
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: { id: 'u-art', email: 'artisan@craftsure.ai' } as unknown as User,
      session: null,
      profile: {
        id: 'u-art',
        email: 'artisan@craftsure.ai',
        role: 'artisan',
        displayName: 'Master Weaver',
      },
      artisanProfile: {
        id: 'p1',
        userId: 'u-art',
        shopName: 'Kashi Kadwa Guild',
        bio: '',
        location: { city: 'Varanasi', state: 'Uttar Pradesh' },
        craftSpecializations: ['banarasi-silk'],
        approvalStatus: 'approved',
        approvalNote: null,
        verificationTier: 'master_craftsperson',
        giAuthorizationStatus: 'none',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
      token: 'jwt-artisan',
      isLoading: false,
      profileError: null,
      isAuthenticated: true,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: signOutMock,
    });
  });

  it('displays account & workshop summary and signs out via useAuth().signOut', async () => {
    render(<ArtisanSettingsPage />);

    expect(screen.getByText('Master Weaver')).toBeInTheDocument();
    expect(screen.getByText('artisan@craftsure.ai')).toBeInTheDocument();
    expect(screen.getByText(/Kashi Kadwa Guild/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /sign out/i }));
    await waitFor(() => {
      expect(signOutMock).toHaveBeenCalledTimes(1);
      expect(mockReplace).toHaveBeenCalledWith('/auth/sign-in');
    });
  });
});
