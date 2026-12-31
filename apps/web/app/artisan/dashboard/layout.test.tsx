import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import ArtisanDashboardLayout from './layout';
import * as AuthContextModule from '@/lib/auth/AuthContext';

const mockReplace = vi.fn();

vi.mock('next/navigation', () => ({
  usePathname: () => '/artisan/dashboard',
  useRouter: () => ({ replace: mockReplace }),
}));

describe('ArtisanDashboardLayout Hydration & Auth Guard', () => {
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
      <ArtisanDashboardLayout>
        <div>Secret Artisan Content</div>
      </ArtisanDashboardLayout>,
    );

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/auth/sign-in?returnUrl=%2Fartisan%2Fdashboard');
    });
    expect(screen.queryByText('Secret Artisan Content')).not.toBeInTheDocument();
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
      <ArtisanDashboardLayout>
        <div>Secret Artisan Content</div>
      </ArtisanDashboardLayout>,
    );

    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValueOnce({
      ...baseAuth,
      isLoading: true,
    });
    const clientInitialHtml = renderToString(
      <ArtisanDashboardLayout>
        <div>Secret Artisan Content</div>
      </ArtisanDashboardLayout>,
    );

    expect(ssrHtml).toBe(clientInitialHtml);
    expect(ssrHtml).not.toContain('Secret Artisan Content');
  });
});
