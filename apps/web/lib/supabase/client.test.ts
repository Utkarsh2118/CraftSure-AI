import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { User, Session, AuthError } from '@supabase/supabase-js';
import {
  signUpWithPassword,
  signInWithPassword,
  resetPasswordForEmail,
  updateUserPassword,
  getSupabaseBrowserClient,
} from './client';

describe('Supabase Client Auth Helpers (apps/web/lib/supabase/client)', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.restoreAllMocks();
    process.env['NEXT_PUBLIC_SUPABASE_URL'] = 'https://mock-supabase.supabase.co';
    process.env['NEXT_PUBLIC_SUPABASE_ANON_KEY'] = 'mock-anon-key-xyz';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  describe('signUpWithPassword', () => {
    it('returns error when Supabase configuration is missing or client is null', async () => {
      const origWindow = globalThis.window;
      // @ts-expect-error simulating SSR/missing client
      delete globalThis.window;

      try {
        const res = await signUpWithPassword('test@example.com', 'ValidPass123!', 'Test User');

        expect(res.error).not.toBeNull();
        expect(res.error?.message).toContain('requires Supabase configuration');
        expect(res.data.user).toBeNull();
        expect(res.data.session).toBeNull();
      } finally {
        globalThis.window = origWindow;
      }
    });

    it('successfully signs up user with active session and trimmed name in metadata', async () => {
      const mockUser = { id: 'usr-123', email: 'patron@craftsure.ai' };
      const mockSession = { access_token: 'valid-jwt-token', user: mockUser };

      const mockSignUp = vi.fn().mockResolvedValue({
        data: { user: mockUser, session: mockSession },
        error: null,
      });

      const client = getSupabaseBrowserClient();
      if (client) {
        vi.spyOn(client.auth, 'signUp').mockImplementation(mockSignUp);
      }

      const result = await signUpWithPassword(
        '  patron@craftsure.ai  ',
        'SecurePassword123!',
        '  Master Artisan Patron  ',
      );

      expect(mockSignUp).toHaveBeenCalledWith({
        email: 'patron@craftsure.ai',
        password: 'SecurePassword123!',
        options: expect.objectContaining({
          data: {
            full_name: 'Master Artisan Patron',
          },
        }),
      });

      // CRITICAL SECURITY ASSERTION: User metadata must NOT contain privileged roles
      const callArgs = mockSignUp.mock.calls[0]?.[0];
      expect(callArgs?.options?.data).not.toHaveProperty('role');
      expect(result.error).toBeNull();
      expect(result.data.user?.id).toBe('usr-123');
      expect(result.data.session?.access_token).toBe('valid-jwt-token');
    });

    it('successfully handles email confirmation mode when session is null', async () => {
      const mockUser = { id: 'usr-unconfirmed', email: 'unconfirmed@example.com' };

      const mockSignUp = vi.fn().mockResolvedValue({
        data: { user: mockUser, session: null },
        error: null,
      });

      const client = getSupabaseBrowserClient();
      if (client) {
        vi.spyOn(client.auth, 'signUp').mockImplementation(mockSignUp);
      }

      const result = await signUpWithPassword('unconfirmed@example.com', 'SecurePassword123!');

      expect(result.error).toBeNull();
      expect(result.data.user?.id).toBe('usr-unconfirmed');
      expect(result.data.session).toBeNull();
    });

    it('handles duplicate email error from Supabase', async () => {
      const mockSignUp = vi.fn().mockResolvedValue({
        data: { user: null, session: null },
        error: { message: 'User already registered', status: 400 },
      });

      const client = getSupabaseBrowserClient();
      if (client) {
        vi.spyOn(client.auth, 'signUp').mockImplementation(mockSignUp);
      }

      const result = await signUpWithPassword('existing@example.com', 'SecurePassword123!');

      expect(result.error).not.toBeNull();
      expect(result.error?.message).toContain('User already registered');
      expect(result.data.user).toBeNull();
      expect(result.data.session).toBeNull();
    });

    it('handles weak password error from Supabase', async () => {
      const mockSignUp = vi.fn().mockResolvedValue({
        data: { user: null, session: null },
        error: { message: 'Password should be at least 6 characters', status: 422 },
      });

      const client = getSupabaseBrowserClient();
      if (client) {
        vi.spyOn(client.auth, 'signUp').mockImplementation(mockSignUp);
      }

      const result = await signUpWithPassword('new@example.com', 'short');

      expect(result.error).not.toBeNull();
      expect(result.error?.message).toContain('Password should be at least');
    });

    it('handles network failure during signup gracefully', async () => {
      const mockSignUp = vi.fn().mockRejectedValue(new Error('Failed to fetch'));

      const client = getSupabaseBrowserClient();
      if (client) {
        vi.spyOn(client.auth, 'signUp').mockImplementation(mockSignUp);
      }

      const result = await signUpWithPassword('network@example.com', 'SecurePassword123!');

      expect(result.error).not.toBeNull();
      expect(result.error?.message).toContain('Failed to fetch');
      expect(result.data.session).toBeNull();
    });
  });

  describe('signInWithPassword and password recovery helpers', () => {
    it('signs in with valid credentials', async () => {
      const mockUser = { id: 'usr-signin', email: 'buyer@craftsure.ai' };
      const mockSession = { access_token: 'jwt-123', user: mockUser };

      const client = getSupabaseBrowserClient();
      if (client) {
        vi.spyOn(client.auth, 'signInWithPassword').mockResolvedValue({
          data: {
            user: mockUser as unknown as User,
            session: mockSession as unknown as Session,
          },
          error: null,
        });
      }

      const result = await signInWithPassword('buyer@craftsure.ai', 'Secret123!');
      expect(result.error).toBeNull();
      expect(result.data.user?.email).toBe('buyer@craftsure.ai');
    });

    it('handles sign in failure for invalid credentials', async () => {
      const client = getSupabaseBrowserClient();
      if (client) {
        vi.spyOn(client.auth, 'signInWithPassword').mockResolvedValue({
          data: { user: null, session: null },
          error: { message: 'Invalid login credentials', status: 400 } as unknown as AuthError,
        });
      }

      const result = await signInWithPassword('wrong@craftsure.ai', 'WrongPass!');
      expect(result.error).not.toBeNull();
      expect(result.error?.message).toContain('Invalid login credentials');
    });

    it('initiates password recovery with reset redirectTo', async () => {
      const client = getSupabaseBrowserClient();
      const mockReset = vi.fn().mockResolvedValue({ data: {}, error: null });
      if (client) {
        vi.spyOn(client.auth, 'resetPasswordForEmail').mockImplementation(mockReset);
      }

      const result = await resetPasswordForEmail('reset@craftsure.ai');
      expect(result.error).toBeNull();
      expect(mockReset).toHaveBeenCalledWith('reset@craftsure.ai', {
        redirectTo: expect.stringContaining('/auth/callback?returnUrl=/auth/reset-password'),
      });
    });

    it('updates user password when active session exists', async () => {
      const client = getSupabaseBrowserClient();
      const mockUpdate = vi.fn().mockResolvedValue({ data: { user: {} }, error: null });
      if (client) {
        vi.spyOn(client.auth, 'updateUser').mockImplementation(mockUpdate);
      }

      const result = await updateUserPassword('NewBrandSecurePassword123!');
      expect(result.error).toBeNull();
      expect(mockUpdate).toHaveBeenCalledWith({ password: 'NewBrandSecurePassword123!' });
    });
  });
});
