import type { NextConfig } from 'next';

export function buildSecurityHeaders(isProduction = process.env.NODE_ENV === 'production') {
  const headers = [
    {
      key: 'X-Content-Type-Options',
      value: 'nosniff',
    },
    {
      key: 'Referrer-Policy',
      value: 'strict-origin-when-cross-origin',
    },
    {
      key: 'X-Frame-Options',
      value: 'SAMEORIGIN',
    },
    {
      key: 'Permissions-Policy',
      value: 'camera=(self), microphone=(), geolocation=(), payment=(self "https://checkout.razorpay.com")',
    },
  ];

  if (isProduction) {
    headers.push({
      key: 'Strict-Transport-Security',
      value: 'max-age=31536000; includeSubDomains',
    });
  }

  return headers;
}

const nextConfig: NextConfig = {
  // Use App Router (default in Next.js 13+)
  // Strict mode for catching side-effect bugs early
  reactStrictMode: true,

  // Image domains — expand as needed when integrating Supabase Storage
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.supabase.co',
        pathname: '/storage/v1/object/public/**',
      },
    ],
  },

  async headers() {
    return [
      {
        source: '/:path*',
        headers: buildSecurityHeaders(),
      },
    ];
  },

  // Enforce correct casing in imports on case-insensitive file systems
  // (prevents issues when deploying to Linux)
  experimental: {},
};

export default nextConfig;
