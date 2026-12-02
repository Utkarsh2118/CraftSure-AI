import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { AuthProvider, useAuth } from './AuthContext';
import * as supabaseClientModule from '../supabase/client';
import { api } from '../api/client';

describe('AuthContext Role Hardening (apps/web/lib/auth/AuthContext)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('uses trusted role and artisan status from backend when synchronization succeeds', async () => {
    const mockAuthUser = {
      id: 'usr-artisan-1',
      email: 'artisan@craftsure.ai',
      user_metadata: {
        full_name: 'Master Weaver Ramzan',
        role: 'buyer', // Client metadata says buyer, but backend knows it is approved artisan
      },
    };

    const mockSession = {
      access_token: 'valid-jwt',
      user: mockAuthUser,
    };

    const mockSupabase = {
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: mockSession }, error: null }),
        onAuthStateChange: vi.fn().mockReturnValue({
          data: { subscription: { unsubscribe: vi.fn() } },
        }),
      },
    };

    vi.spyOn(supabaseClientModule, 'getSupabaseBrowserClient').mockReturnValue(
      mockSupabase as unknown as ReturnType<typeof supabaseClientModule.getSupabaseBrowserClient>,
    );

    vi.spyOn(api, 'getCurrentUser').mockResolvedValue({
      id: 'usr-artisan-1',
      email: 'artisan@craftsure.ai',
      role: 'artisan',
      displayName: 'Master Weaver Ramzan',
      avatarUrl: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    vi.spyOn(api, 'getMyArtisanProfile').mockResolvedValue({
      id: 'prof-1',
      userId: 'usr-artisan-1',
      shopName: 'Ramzan Heritage Looms',
      bio: 'Master weaver studio',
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

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AuthProvider>{children}</AuthProvider>
    );

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.profile).not.toBeNull();
    expect(result.current.profile?.role).toBe('artisan');
    expect(result.current.artisanProfile?.approvalStatus).toBe('approved');
    expect(result.current.profileError).toBeNull();
  });

  it('CRITICAL SECURITY TEST: fails closed with profile=null and profileError on backend /api/auth/me failure (no buyer downgrade and no forged metadata trust)', async () => {
    const mockAdminOrAttackerUser = {
      id: 'usr-admin-or-attacker',
      email: 'admin@craftsure.ai',
      user_metadata: {
        full_name: 'Admin User',
        role: 'platform_admin', // Metadata must NEVER be trusted
      },
    };

    const mockSession = {
      access_token: 'valid-jwt-but-api-down',
      user: mockAdminOrAttackerUser,
    };

    const mockSupabase = {
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: mockSession }, error: null }),
        onAuthStateChange: vi.fn().mockReturnValue({
          data: { subscription: { unsubscribe: vi.fn() } },
        }),
      },
    };

    vi.spyOn(supabaseClientModule, 'getSupabaseBrowserClient').mockReturnValue(
      mockSupabase as unknown as ReturnType<typeof supabaseClientModule.getSupabaseBrowserClient>,
    );

    // Backend sync fails (500 / timeout / network offline)
    vi.spyOn(api, 'getCurrentUser').mockRejectedValue(new Error('API service unavailable'));

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AuthProvider>{children}</AuthProvider>
    );

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    // Must NOT synthesize a fake buyer profile AND must NOT trust metadata role
    expect(result.current.profile).toBeNull();
    expect(result.current.artisanProfile).toBeNull();
    expect(result.current.profileError).toBe('API service unavailable');
  });
});
