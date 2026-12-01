import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import AuthCallbackPage from './page';
import * as supabaseClientModule from '@/lib/supabase/client';
import { api } from '@/lib/api/client';

const mockReplace = vi.fn();
let mockReturnUrl: string | null = null;

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: mockReplace,
    prefetch: vi.fn(),
  }),
  useSearchParams: () => ({
    get: (key: string) => (key === 'returnUrl' ? mockReturnUrl : null),
  }),
}));

vi.mock('@/components/layout/Header/Header', () => ({
  Header: () => <header data-testid="mock-header" />,
}));

describe('AuthCallbackPage OAuth & Password Recovery Routing', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockReplace.mockReset();
    mockReturnUrl = null;
  });

  it('routes platform_admin OAuth sign-in to /admin after syncing DB profile', async () => {
    const mockSupabase = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: 'oauth-jwt' } },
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
    vi.spyOn(api, 'getCurrentUser').mockResolvedValue({
      id: 'adm-1',
      email: 'admin@craftsure.ai',
      role: 'platform_admin',
      displayName: 'Platform Admin',
      avatarUrl: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    render(<AuthCallbackPage />);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/admin');
    });
  });

  it('preserves password recovery redirect to /auth/reset-password', async () => {
    mockReturnUrl = '/auth/reset-password';
    const mockSupabase = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: 'recovery-jwt' } },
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

    render(<AuthCallbackPage />);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/auth/reset-password');
    });
  });

  it('shows error and does NOT fall back to /browse when backend profile sync fails during OAuth callback', async () => {
    const mockSupabase = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: 'oauth-jwt' } },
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
    vi.spyOn(api, 'getCurrentUser').mockRejectedValue(new Error('503 Service Unavailable'));

    render(<AuthCallbackPage />);

    expect(
      await screen.findByText(/could not verify your account profile with the server/i),
    ).toBeInTheDocument();
    expect(mockReplace).not.toHaveBeenCalled();
  });
});
