import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import StoreDashboardLayout from './layout';
import * as AuthContextModule from '@/lib/auth/AuthContext';

const mockReplace = vi.fn();

vi.mock('next/navigation', () => ({
  usePathname: () => '/store/dashboard',
  useRouter: () => ({ replace: mockReplace }),
}));

describe('StoreDashboardLayout Hydration & Auth Guard', () => {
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
      <StoreDashboardLayout>
        <div>Secret Store Content</div>
      </StoreDashboardLayout>,
    );

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/auth/sign-in?returnUrl=%2Fstore%2Fdashboard');
    });
    expect(screen.queryByText('Secret Store Content')).not.toBeInTheDocument();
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
      <StoreDashboardLayout>
        <div>Secret Store Content</div>
      </StoreDashboardLayout>,
    );

    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValueOnce({
      ...baseAuth,
      isLoading: true,
    });
    const clientInitialHtml = renderToString(
      <StoreDashboardLayout>
        <div>Secret Store Content</div>
      </StoreDashboardLayout>,
    );

    expect(ssrHtml).toBe(clientInitialHtml);
    expect(ssrHtml).not.toContain('Secret Store Content');
  });
});
