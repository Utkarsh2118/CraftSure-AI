import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/seo/metadata';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/browse', '/districts', '/crafts', '/search', '/about', '/products/'],
        disallow: [
          '/admin',
          '/artisan',
          '/store',
          '/orders',
          '/checkout',
          '/cart',
          '/saved',
          '/auth',
          '/signup',
          '/forgot-password',
          '/provenance/',
        ],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
