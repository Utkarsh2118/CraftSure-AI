import { describe, it, expect } from 'vitest';
import nextConfig, { buildSecurityHeaders } from './next.config';

describe('Next.js Security Headers Configuration (apps/web/next.config.ts)', () => {
  it('configures security headers on all routes without blocking OAuth, Supabase, or Razorpay', async () => {
    expect(typeof nextConfig.headers).toBe('function');
    const rules = await nextConfig.headers!();
    expect(rules).toHaveLength(1);
    expect(rules[0]?.source).toBe('/:path*');

    const headerMap = new Map(rules[0]!.headers.map((h) => [h.key, h.value]));
    expect(headerMap.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headerMap.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(headerMap.get('X-Frame-Options')).toBe('SAMEORIGIN');
    expect(headerMap.get('Permissions-Policy')).toBe(
      'camera=(self), microphone=(), geolocation=(), payment=(self "https://checkout.razorpay.com")',
    );
    expect(headerMap.has('Content-Security-Policy')).toBe(false);
  });

  it('enables HSTS only in production builds', () => {
    const devHeaders = new Map(buildSecurityHeaders(false).map((h) => [h.key, h.value]));
    expect(devHeaders.has('Strict-Transport-Security')).toBe(false);

    const prodHeaders = new Map(buildSecurityHeaders(true).map((h) => [h.key, h.value]));
    expect(prodHeaders.get('Strict-Transport-Security')).toBe(
      'max-age=31536000; includeSubDomains',
    );
  });
});
