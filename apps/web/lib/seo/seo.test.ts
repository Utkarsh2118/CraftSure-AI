import { describe, it, expect, vi, beforeEach } from 'vitest';
import robots from '@/app/robots';
import sitemap from '@/app/sitemap';
import { generateMetadata as generateProductMetadata } from '@/app/products/[id]/layout';
import { generateMetadata as generateDistrictMetadata } from '@/app/districts/[slug]/layout';
import { generateMetadata as generateCraftMetadata } from '@/app/crafts/[slug]/layout';
import { generateMetadata as generateProvenanceMetadata } from '@/app/provenance/[code]/layout';

describe('SEO robots, sitemap, and dynamic metadata', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('disallows protected and private routes in robots.txt', () => {
    const result = robots();
    const rule = Array.isArray(result.rules) ? result.rules[0] : result.rules;
    expect(rule?.disallow).toEqual(
      expect.arrayContaining(['/admin', '/artisan', '/store', '/orders', '/checkout', '/cart']),
    );
    expect(result.sitemap).toContain('/sitemap.xml');
  });

  it('generates sitemap with public routes and gracefully handles API responses', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, data: { items: [] } }),
    } as Response);

    const entries = await sitemap();
    const urls = entries.map((e) => e.url);
    expect(urls).toContain('https://craft-sure-ai.vercel.app/');
    expect(urls).toContain('https://craft-sure-ai.vercel.app/browse');
    expect(urls.some((u) => u.includes('/admin') || u.includes('/orders'))).toBe(false);
  });

  it('generates safe metadata with canonicals for product, district, craft, and provenance routes', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));

    const prodMeta = await generateProductMetadata({ params: Promise.resolve({ id: 'p-1' }) });
    expect(prodMeta.alternates?.canonical).toBe('https://craft-sure-ai.vercel.app/products/p-1');

    const distMeta = await generateDistrictMetadata({
      params: Promise.resolve({ slug: 'lucknow' }),
    });
    expect(distMeta.title).toContain('Lucknow');

    const craftMeta = await generateCraftMetadata({
      params: Promise.resolve({ slug: 'banarasi-silk' }),
    });
    expect(craftMeta.title).toContain('Banarasi Silk');

    const provMeta = await generateProvenanceMetadata({
      params: Promise.resolve({ code: 'CS-PROV-SECRET-99' }),
    });
    expect(JSON.stringify(provMeta.title)).not.toContain('CS-PROV-SECRET-99');
    expect(JSON.stringify(provMeta.description)).not.toContain('CS-PROV-SECRET-99');
    expect(provMeta.robots).toEqual({ index: false, follow: false });
  });
});
