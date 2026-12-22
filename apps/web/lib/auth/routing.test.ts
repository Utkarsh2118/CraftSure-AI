import { describe, it, expect } from 'vitest';
import { sanitizeReturnUrl, resolvePostAuthRoute } from './routing';

describe('Role-Based Auth Routing (apps/web/lib/auth/routing)', () => {
  describe('sanitizeReturnUrl', () => {
    it('accepts safe internal relative paths with query strings and hashes', () => {
      expect(sanitizeReturnUrl('/browse')).toBe('/browse');
      expect(sanitizeReturnUrl('/checkout?step=shipping#top')).toBe('/checkout?step=shipping#top');
      expect(sanitizeReturnUrl('/admin')).toBe('/admin');
      expect(sanitizeReturnUrl('/artisan/dashboard')).toBe('/artisan/dashboard');
    });

    it('rejects unsafe external, protocol-relative, backslash, encoded, and auth-loop URLs', () => {
      const unsafeInputs = [
        null,
        undefined,
        '',
        '   ',
        'https://evil.example/phish',
        'http://evil.example',
        '//evil.example/steal',
        '/\\evil.example',
        '/%2f%2fevil.example',
        '/\\localhost\\share',
        'javascript:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        '/auth/sign-in',
        '/auth/callback?code=123',
        '/signup',
        '/forgot-password',
        'browse',
      ];

      for (const input of unsafeInputs) {
        expect(sanitizeReturnUrl(input)).toBeNull();
      }
    });
  });

  describe('resolvePostAuthRoute', () => {
    it('routes all four roles to their authoritative default destinations', () => {
      expect(resolvePostAuthRoute({ role: 'buyer', artisanStatus: null })).toBe('/browse');
      expect(resolvePostAuthRoute({ role: 'artisan', artisanStatus: 'approved' })).toBe(
        '/artisan/dashboard',
      );
      expect(resolvePostAuthRoute({ role: 'store_admin', artisanStatus: null })).toBe(
        '/store/dashboard',
      );
      expect(resolvePostAuthRoute({ role: 'platform_admin', artisanStatus: null })).toBe('/admin');
    });

    it('routes pending, rejected, and suspended artisan applicants to /artisan/apply', () => {
      expect(resolvePostAuthRoute({ role: 'buyer', artisanStatus: 'pending' })).toBe(
        '/artisan/apply',
      );
      expect(resolvePostAuthRoute({ role: 'buyer', artisanStatus: 'rejected' })).toBe(
        '/artisan/apply',
      );
      expect(resolvePostAuthRoute({ role: 'buyer', artisanStatus: 'suspended' })).toBe(
        '/artisan/apply',
      );
      expect(resolvePostAuthRoute({ role: 'artisan', artisanStatus: 'pending' })).toBe(
        '/artisan/apply',
      );
    });

    it('prevents a buyer or artisan from using returnUrl to land on /admin or /artisan/dashboard', () => {
      expect(
        resolvePostAuthRoute({ role: 'buyer', artisanStatus: null, returnUrl: '/admin' }),
      ).toBe('/browse');
      expect(
        resolvePostAuthRoute({
          role: 'buyer',
          artisanStatus: null,
          returnUrl: '/artisan/dashboard',
        }),
      ).toBe('/browse');
      expect(
        resolvePostAuthRoute({
          role: 'artisan',
          artisanStatus: 'approved',
          returnUrl: '/admin',
        }),
      ).toBe('/artisan/dashboard');
    });

    it('honors legitimate checkout returnUrl for authenticated buyers and rejects unsafe URLs', () => {
      expect(
        resolvePostAuthRoute({ role: 'buyer', artisanStatus: null, returnUrl: '/checkout' }),
      ).toBe('/checkout');
      expect(
        resolvePostAuthRoute({
          role: 'buyer',
          artisanStatus: null,
          returnUrl: '//evil.com/checkout',
        }),
      ).toBe('/browse');
      expect(
        resolvePostAuthRoute({
          role: 'platform_admin',
          artisanStatus: null,
          returnUrl: 'https://evil.com',
        }),
      ).toBe('/admin');
    });
  });
});
