import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import type { User } from '@supabase/supabase-js';
import PlatformAdminLayout from './layout';
import * as AuthContextModule from '@/lib/auth/AuthContext';

const mockReplace = vi.fn();

vi.mock('next/navigation', () => ({
  usePathname: () => '/admin',
  useRouter: () => ({ replace: mockReplace }),
}));

describe('PlatformAdminLayout Authorization Guard', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockReplace.mockReset();
  });

  it('redirects unauthenticated users to /auth/sign-in with sanitized returnUrl', async () => {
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

    render(
      <PlatformAdminLayout>
        <div>Secret Admin Content</div>
      </PlatformAdminLayout>,
    );

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/auth/sign-in?returnUrl=%2Fadmin');
    });
    expect(screen.queryByText('Secret Admin Content')).not.toBeInTheDocument();
  });

  it.each(['buyer', 'artisan', 'store_admin'] as const)(
    'denies %s role from entering /admin',
    (role) => {
      vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
        user: { id: 'u1', email: `${role}@craftsure.ai` } as unknown as User,
        session: null,
        profile: {
          id: 'u1',
          email: `${role}@craftsure.ai`,
          role,
          displayName: role,
        },
        artisanProfile: null,
        token: 'jwt',
        isLoading: false,
        profileError: null,
        isAuthenticated: true,
        syncSessionProfile: vi.fn(),
        refreshProfile: vi.fn(),
        signInWithGoogle: vi.fn(),
        signOut: vi.fn(),
      });

      render(
        <PlatformAdminLayout>
          <div>Secret Admin Content</div>
        </PlatformAdminLayout>,
      );

      expect(screen.getByRole('heading', { name: 'Access Denied' })).toBeInTheDocument();
      expect(screen.queryByText('Secret Admin Content')).not.toBeInTheDocument();
    },
  );

  it('renders retry state when profile verification fails', () => {
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: { id: 'u1', email: 'admin@craftsure.ai' } as unknown as User,
      session: null,
      profile: null,
      artisanProfile: null,
      token: 'jwt',
      isLoading: false,
      profileError: 'Network failure',
      isAuthenticated: false,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });

    render(
      <PlatformAdminLayout>
        <div>Secret Admin Content</div>
      </PlatformAdminLayout>,
    );

    expect(screen.getByRole('heading', { name: 'Account Verification Unavailable' })).toBeInTheDocument();
    expect(screen.queryByText('Secret Admin Content')).not.toBeInTheDocument();
  });

  it('renders PlatformAdminShell and children exclusively for platform_admin', () => {
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: { id: 'pa-1', email: 'admin@craftsure.ai' } as unknown as User,
      session: null,
      profile: {
        id: 'pa-1',
        email: 'admin@craftsure.ai',
        role: 'platform_admin',
        displayName: 'Platform Lead',
      },
      artisanProfile: null,
      token: 'jwt-pa',
      isLoading: false,
      profileError: null,
      isAuthenticated: true,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });

    render(
      <PlatformAdminLayout>
        <div>Platform Overview Content</div>
      </PlatformAdminLayout>,
    );

    expect(screen.getByText('Platform Overview Content')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Platform Admin navigation' })).toBeInTheDocument();
  });

  it('produces identical initial markup between SSR (isLoading=false) and client hydration (isLoading=true)', () => {
    const baseAuth = {
      user: null,
      session: null,
      profile: null,
      artisanProfile: null,
      token: null,
      profileError: null,
      isAuthenticated: false,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    };

    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValueOnce({
      ...baseAuth,
      isLoading: false,
    });
    const ssrHtml = renderToString(
      <PlatformAdminLayout>
        <div>Secret Admin Content</div>
      </PlatformAdminLayout>,
    );

    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValueOnce({
      ...baseAuth,
      isLoading: true,
    });
    const clientInitialHtml = renderToString(
      <PlatformAdminLayout>
        <div>Secret Admin Content</div>
      </PlatformAdminLayout>,
    );

    expect(ssrHtml).toBe(clientInitialHtml);
    expect(ssrHtml).not.toContain('Secret Admin Content');
  });
});
