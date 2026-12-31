import type { MetadataRoute } from 'next';
import type { CraftDefinition, District, Product } from '@craftsure/shared-types';
import { SITE_URL, fetchPublicApiJson } from '@/lib/seo/metadata';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const staticEntries: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/`, lastModified: now, changeFrequency: 'weekly', priority: 1.0 },
    { url: `${SITE_URL}/browse`, lastModified: now, changeFrequency: 'daily', priority: 0.9 },
    { url: `${SITE_URL}/districts`, lastModified: now, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${SITE_URL}/crafts`, lastModified: now, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${SITE_URL}/search`, lastModified: now, changeFrequency: 'weekly', priority: 0.7 },
    { url: `${SITE_URL}/about`, lastModified: now, changeFrequency: 'monthly', priority: 0.5 },
  ];

  const [districtsRes, craftsRes, productsRes] = await Promise.all([
    fetchPublicApiJson<{ items?: District[] }>('/districts?pageSize=50'),
    fetchPublicApiJson<{ items?: CraftDefinition[] }>('/crafts?pageSize=50'),
    fetchPublicApiJson<{ items?: Product[] }>('/products?pageSize=50'),
  ]);

  const districtEntries: MetadataRoute.Sitemap = (districtsRes?.items ?? []).map((d) => ({
    url: `${SITE_URL}/districts/${encodeURIComponent(d.slug)}`,
    lastModified: now,
    changeFrequency: 'weekly',
    priority: 0.7,
  }));

  const craftEntries: MetadataRoute.Sitemap = (craftsRes?.items ?? []).map((c) => ({
    url: `${SITE_URL}/crafts/${encodeURIComponent(c.slug)}`,
    lastModified: now,
    changeFrequency: 'weekly',
    priority: 0.7,
  }));

  const productEntries: MetadataRoute.Sitemap = (productsRes?.items ?? []).map((p) => ({
    url: `${SITE_URL}/products/${encodeURIComponent(p.id)}`,
    lastModified: p.updatedAt ? new Date(p.updatedAt) : now,
    changeFrequency: 'daily',
    priority: 0.8,
  }));

  return [...staticEntries, ...districtEntries, ...craftEntries, ...productEntries];
}
