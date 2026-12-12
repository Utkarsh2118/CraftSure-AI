import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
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

  it('prevents an older slow JWT request from overwriting a newer authenticated session', async () => {
    const mockSupabase = {
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
        onAuthStateChange: vi.fn().mockReturnValue({
          data: { subscription: { unsubscribe: vi.fn() } },
        }),
      },
    };

    vi.spyOn(supabaseClientModule, 'getSupabaseBrowserClient').mockReturnValue(
      mockSupabase as unknown as ReturnType<typeof supabaseClientModule.getSupabaseBrowserClient>,
    );

    let resolveOld!: (val: Awaited<ReturnType<typeof api.getCurrentUser>>) => void;
    const oldPromise = new Promise<Awaited<ReturnType<typeof api.getCurrentUser>>>((r) => {
      resolveOld = r;
    });

    vi.spyOn(api, 'getCurrentUser').mockImplementation((jwt: string) => {
      if (jwt === 'old-jwt') return oldPromise;
      return Promise.resolve({
        id: 'usr-new-admin',
        email: 'new-admin@craftsure.ai',
        role: 'store_admin',
        displayName: 'New Store Admin',
        avatarUrl: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    });

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AuthProvider>{children}</AuthProvider>
    );

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    // Start slow older JWT sync, then supersede with newer JWT sync
    let oldSyncCall!: Promise<Awaited<ReturnType<typeof result.current.syncSessionProfile>>>;
    await act(async () => {
      oldSyncCall = result.current.syncSessionProfile('old-jwt');
      const newSyncResult = await result.current.syncSessionProfile('new-jwt');
      expect(newSyncResult?.profile.id).toBe('usr-new-admin');
    });

    // Now resolve the older slow request; it must return null and NOT overwrite state
    await act(async () => {
      resolveOld({
        id: 'usr-old-buyer',
        email: 'old-buyer@example.com',
        role: 'buyer',
        displayName: 'Old Buyer',
        avatarUrl: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      const oldSyncResult = await oldSyncCall;
      expect(oldSyncResult).toBeNull();
    });

    await waitFor(() => {
      expect(result.current.profile?.id).toBe('usr-new-admin');
      expect(result.current.profile?.role).toBe('store_admin');
    });
  });

  it('deduplicates concurrent syncSessionProfile calls for the same JWT into one API request', async () => {
    const mockSupabase = {
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
        onAuthStateChange: vi.fn().mockReturnValue({
          data: { subscription: { unsubscribe: vi.fn() } },
        }),
      },
    };

    vi.spyOn(supabaseClientModule, 'getSupabaseBrowserClient').mockReturnValue(
      mockSupabase as unknown as ReturnType<typeof supabaseClientModule.getSupabaseBrowserClient>,
    );

    let resolveUser!: (val: Awaited<ReturnType<typeof api.getCurrentUser>>) => void;
    const getUserSpy = vi.spyOn(api, 'getCurrentUser').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveUser = resolve;
        }),
    );

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AuthProvider>{children}</AuthProvider>
    );

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    let p1!: Promise<Awaited<ReturnType<typeof result.current.syncSessionProfile>>>;
    let p2!: Promise<Awaited<ReturnType<typeof result.current.syncSessionProfile>>>;
    await act(async () => {
      p1 = result.current.syncSessionProfile('same-jwt');
      p2 = result.current.syncSessionProfile('same-jwt');
    });

    expect(getUserSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveUser({
        id: 'usr-shared',
        email: 'admin@craftsure.ai',
        role: 'platform_admin',
        displayName: 'Platform Admin',
        avatarUrl: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      const [res1, res2] = await Promise.all([p1, p2]);
      expect(res1?.profile.id).toBe('usr-shared');
      expect(res2).toEqual(res1);
    });

    await waitFor(() => {
      expect(result.current.profile?.role).toBe('platform_admin');
    });
  });

  it('prevents stale profile restoration when signOut occurs during an in-flight request', async () => {
    const mockSupabase = {
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
        onAuthStateChange: vi.fn().mockReturnValue({
          data: { subscription: { unsubscribe: vi.fn() } },
        }),
        signOut: vi.fn().mockResolvedValue({ error: null }),
      },
    };

    vi.spyOn(supabaseClientModule, 'getSupabaseBrowserClient').mockReturnValue(
      mockSupabase as unknown as ReturnType<typeof supabaseClientModule.getSupabaseBrowserClient>,
    );

    let resolveInFlight!: (val: Awaited<ReturnType<typeof api.getCurrentUser>>) => void;
    vi.spyOn(api, 'getCurrentUser').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveInFlight = resolve;
        }),
    );

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AuthProvider>{children}</AuthProvider>
    );

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    let syncCall!: Promise<Awaited<ReturnType<typeof result.current.syncSessionProfile>>>;
    await act(async () => {
      syncCall = result.current.syncSessionProfile('inflight-jwt');
      await result.current.signOut();
    });

    await act(async () => {
      resolveInFlight({
        id: 'usr-stale',
        email: 'stale@craftsure.ai',
        role: 'platform_admin',
        displayName: 'Stale Admin',
        avatarUrl: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      const syncResult = await syncCall;
      expect(syncResult).toBeNull();
    });

    expect(result.current.profile).toBeNull();
    expect(result.current.user).toBeNull();
  });

  it('invalidates an in-flight sync when Supabase session becomes null', async () => {
    let authChangeCb: ((event: string, session: null) => Promise<void>) | null = null;

    const mockSupabase = {
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
        onAuthStateChange: vi.fn((cb: (event: string, session: null) => Promise<void>) => {
          authChangeCb = cb;
          return { data: { subscription: { unsubscribe: vi.fn() } } };
        }),
      },
    };

    vi.spyOn(supabaseClientModule, 'getSupabaseBrowserClient').mockReturnValue(
      mockSupabase as unknown as ReturnType<typeof supabaseClientModule.getSupabaseBrowserClient>,
    );

    let resolveInFlight!: (val: Awaited<ReturnType<typeof api.getCurrentUser>>) => void;
    vi.spyOn(api, 'getCurrentUser').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveInFlight = resolve;
        }),
    );

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AuthProvider>{children}</AuthProvider>
    );

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    let syncCall!: Promise<Awaited<ReturnType<typeof result.current.syncSessionProfile>>>;
    await act(async () => {
      syncCall = result.current.syncSessionProfile('session-before-null-jwt');
      await authChangeCb?.('SIGNED_OUT', null);
    });

    await act(async () => {
      resolveInFlight({
        id: 'usr-nullified',
        email: 'nullified@craftsure.ai',
        role: 'store_admin',
        displayName: 'Nullified Admin',
        avatarUrl: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      const syncResult = await syncCall;
      expect(syncResult).toBeNull();
    });

    expect(result.current.profile).toBeNull();
  });

  it('clears in-flight reference on failure so a subsequent retry succeeds', async () => {
    const mockSupabase = {
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
        onAuthStateChange: vi.fn().mockReturnValue({
          data: { subscription: { unsubscribe: vi.fn() } },
        }),
      },
    };

    vi.spyOn(supabaseClientModule, 'getSupabaseBrowserClient').mockReturnValue(
      mockSupabase as unknown as ReturnType<typeof supabaseClientModule.getSupabaseBrowserClient>,
    );

    const getUserSpy = vi
      .spyOn(api, 'getCurrentUser')
      .mockRejectedValueOnce(new Error('Temporary 500 error'))
      .mockResolvedValueOnce({
        id: 'usr-retry',
        email: 'retry@craftsure.ai',
        role: 'platform_admin',
        displayName: 'Retry Admin',
        avatarUrl: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AuthProvider>{children}</AuthProvider>
    );

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      const firstResult = await result.current.syncSessionProfile('retry-jwt');
      expect(firstResult).toBeNull();
    });
    expect(result.current.profileError).toBe('Temporary 500 error');

    await act(async () => {
      const secondResult = await result.current.syncSessionProfile('retry-jwt');
      expect(secondResult?.profile.role).toBe('platform_admin');
    });
    expect(getUserSpy).toHaveBeenCalledTimes(2);
    expect(result.current.profileError).toBeNull();
  });

  it('maps emailVerified, emailVerifiedAt, phone, phoneVerified, and phoneVerifiedAt from /api/auth/me and defaults cleanly when omitted', async () => {
    const mockSupabase = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: {
            session: {
              access_token: 'buyer-jwt',
              user: { id: 'usr-buyer-1', email: 'buyer@craftsure.ai', user_metadata: {} },
            },
          },
          error: null,
        }),
        onAuthStateChange: vi.fn().mockReturnValue({
          data: { subscription: { unsubscribe: vi.fn() } },
        }),
      },
    };

    vi.spyOn(supabaseClientModule, 'getSupabaseBrowserClient').mockReturnValue(
      mockSupabase as unknown as ReturnType<typeof supabaseClientModule.getSupabaseBrowserClient>,
    );
    vi.spyOn(api, 'getMyArtisanProfile').mockResolvedValue(null);

    vi.spyOn(api, 'getCurrentUser').mockResolvedValueOnce({
      id: 'usr-buyer-1',
      email: 'buyer@craftsure.ai',
      emailVerified: true,
      emailVerifiedAt: '2026-12-10T09:30:00.000Z',
      role: 'buyer',
      displayName: 'Ananya',
      avatarUrl: null,
      phone: '+919876543210',
      phoneVerified: true,
      phoneVerifiedAt: '2026-12-10T10:00:00.000Z',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AuthProvider>{children}</AuthProvider>
    );

    const { result, unmount } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.profile?.emailVerified).toBe(true);
    expect(result.current.profile?.emailVerifiedAt).toBe('2026-12-10T09:30:00.000Z');
    expect(result.current.profile?.phone).toBe('+919876543210');
    expect(result.current.profile?.phoneVerified).toBe(true);
    expect(result.current.profile?.phoneVerifiedAt).toBe('2026-12-10T10:00:00.000Z');
    unmount();

    vi.spyOn(api, 'getCurrentUser').mockResolvedValueOnce({
      id: 'usr-buyer-1',
      email: 'buyer@craftsure.ai',
      role: 'buyer',
      displayName: 'Ananya',
      avatarUrl: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const { result: legacyResult } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(legacyResult.current.isLoading).toBe(false));

    expect(legacyResult.current.profile?.emailVerified).toBe(false);
    expect(legacyResult.current.profile?.emailVerifiedAt).toBeNull();
    expect(legacyResult.current.profile?.phone).toBeNull();
    expect(legacyResult.current.profile?.phoneVerified).toBe(false);
    expect(legacyResult.current.profile?.phoneVerifiedAt).toBeNull();
  });
});
