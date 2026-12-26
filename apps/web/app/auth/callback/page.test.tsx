import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import React from 'react';
import AuthCallbackPage from './page';
import { AuthProvider } from '@/lib/auth/AuthContext';
import * as supabaseClientModule from '@/lib/supabase/client';
import { api, ApiClientError } from '@/lib/api/client';

const mockReplace = vi.fn();
let mockReturnUrl: string | null = null;
const mockRouter = {
  push: vi.fn(),
  replace: mockReplace,
  prefetch: vi.fn(),
};
const mockSearchParams = {
  get: (key: string) => (key === 'returnUrl' ? mockReturnUrl : null),
};

vi.mock('next/navigation', () => ({
  useRouter: () => mockRouter,
  useSearchParams: () => mockSearchParams,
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

  it('deduplicates simultaneous getSession and SIGNED_IN events with AuthProvider for Google buyer OAuth and redirects to /browse', async () => {
    const mockBuyerSession = {
      access_token: 'google-buyer-jwt',
      user: {
        id: 'buyer-google-1',
        email: 'buyer@example.com',
        user_metadata: { full_name: 'Google Buyer' },
      },
    };

    const listeners: Array<(event: string, session: typeof mockBuyerSession | null) => void> = [];
    const mockSupabase = {
      auth: {
        getSession: vi.fn().mockImplementation(async () => {
          // Simulate SIGNED_IN firing concurrently while getSession resolves
          for (const cb of listeners) {
            cb('SIGNED_IN', mockBuyerSession);
          }
          return { data: { session: mockBuyerSession }, error: null };
        }),
        onAuthStateChange: vi.fn((cb: (event: string, session: typeof mockBuyerSession | null) => void) => {
          listeners.push(cb);
          return { data: { subscription: { unsubscribe: vi.fn() } } };
        }),
      },
    };

    vi.spyOn(supabaseClientModule, 'getSupabaseBrowserClient').mockReturnValue(
      mockSupabase as unknown as ReturnType<typeof supabaseClientModule.getSupabaseBrowserClient>,
    );

    const getUserSpy = vi.spyOn(api, 'getCurrentUser').mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 60));
      return {
        id: 'buyer-google-1',
        email: 'buyer@example.com',
        role: 'buyer',
        displayName: 'Google Buyer',
        avatarUrl: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    });

    vi.spyOn(api, 'getMyArtisanProfile').mockResolvedValue(null);

    render(
      <AuthProvider>
        <AuthCallbackPage />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/browse');
    });

    // Deduplicated while in-flight across AuthProvider + CallbackHandler for the same JWT
    expect(getUserSpy).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByText(/could not verify your account profile with the server/i),
    ).not.toBeInTheDocument();
  });

  it.each([
    ['401 Unauthorized', new ApiClientError(401, 'Unauthorized', 'UNAUTHORIZED')],
    ['500 Server Error', new ApiClientError(500, 'Internal Server Error', 'SERVER_ERROR')],
    ['504 Timeout', new ApiClientError(504, 'Request timed out', 'TIMEOUT_ERROR')],
  ])('fails closed inside AuthProvider when /api/auth/me rejects with %s', async (_label, apiError) => {
    const mockSession = {
      access_token: 'failing-jwt',
      user: { id: 'usr-1', email: 'buyer@example.com' },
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
    vi.spyOn(api, 'getCurrentUser').mockRejectedValue(apiError);

    render(
      <AuthProvider>
        <AuthCallbackPage />
      </AuthProvider>,
    );

    expect(
      await screen.findByText(/could not verify your account profile with the server/i),
    ).toBeInTheDocument();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('unsubscribes auth listener and clears timeout when callback unmounts before session arrives', async () => {
    vi.useFakeTimers();
    try {
      const unsubscribeSpy = vi.fn();
      let authListener: ((event: string, session: { access_token: string } | null) => void) | null =
        null;

      const mockSupabase = {
        auth: {
          getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
          onAuthStateChange: vi.fn((cb) => {
            authListener = cb;
            return { data: { subscription: { unsubscribe: unsubscribeSpy } } };
          }),
        },
      };

      vi.spyOn(supabaseClientModule, 'getSupabaseBrowserClient').mockReturnValue(
        mockSupabase as unknown as ReturnType<typeof supabaseClientModule.getSupabaseBrowserClient>,
      );
      const getUserSpy = vi.spyOn(api, 'getCurrentUser');

      const { unmount } = render(<AuthCallbackPage />);

      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(mockSupabase.auth.onAuthStateChange).toHaveBeenCalledTimes(1);

      unmount();

      expect(unsubscribeSpy).toHaveBeenCalledTimes(1);

      // Late auth event and elapsed 5000ms timer after unmount must not trigger profile sync or navigation
      await act(async () => {
        authListener?.('SIGNED_IN', { access_token: 'late-jwt' });
        await vi.advanceTimersByTimeAsync(5000);
      });

      expect(getUserSpy).not.toHaveBeenCalled();
      expect(mockReplace).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('clears the 5000ms fallback timeout when SIGNED_IN arrives and completes redirect', async () => {
    vi.useFakeTimers();
    try {
      const unsubscribeSpy = vi.fn();
      let authListener: ((event: string, session: { access_token: string } | null) => Promise<void>) | null =
        null;

      const mockSupabase = {
        auth: {
          getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
          onAuthStateChange: vi.fn((cb) => {
            authListener = cb;
            return { data: { subscription: { unsubscribe: unsubscribeSpy } } };
          }),
        },
      };

      vi.spyOn(supabaseClientModule, 'getSupabaseBrowserClient').mockReturnValue(
        mockSupabase as unknown as ReturnType<typeof supabaseClientModule.getSupabaseBrowserClient>,
      );
      vi.spyOn(api, 'getCurrentUser').mockResolvedValue({
        id: 'adm-timeout-clear',
        email: 'admin@craftsure.ai',
        role: 'store_admin',
        displayName: 'Store Admin',
        avatarUrl: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const { unmount } = render(<AuthCallbackPage />);

      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(mockSupabase.auth.onAuthStateChange).toHaveBeenCalledTimes(1);

      await act(async () => {
        await authListener?.('SIGNED_IN', { access_token: 'delayed-oauth-jwt' });
      });

      expect(unsubscribeSpy).toHaveBeenCalledTimes(1);
      expect(mockReplace).toHaveBeenCalledWith('/store/dashboard');

      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });

      expect(
        screen.queryByText(/session could not be verified or has expired/i),
      ).not.toBeInTheDocument();
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows timeout fallback error and does not redirect when no auth event arrives within 5000ms', async () => {
    vi.useFakeTimers();
    try {
      const unsubscribeSpy = vi.fn();
      const mockSupabase = {
        auth: {
          getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
          onAuthStateChange: vi.fn().mockReturnValue({
            data: { subscription: { unsubscribe: unsubscribeSpy } },
          }),
        },
      };

      vi.spyOn(supabaseClientModule, 'getSupabaseBrowserClient').mockReturnValue(
        mockSupabase as unknown as ReturnType<typeof supabaseClientModule.getSupabaseBrowserClient>,
      );

      const { unmount } = render(<AuthCallbackPage />);

      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });

      expect(unsubscribeSpy).toHaveBeenCalledTimes(1);
      expect(
        screen.getByText(/your authentication session could not be verified or has expired/i),
      ).toBeInTheDocument();
      expect(mockReplace).not.toHaveBeenCalled();
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });
});
