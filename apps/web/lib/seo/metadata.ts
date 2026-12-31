import type { Metadata } from 'next';

export const SITE_URL = (
  process.env['NEXT_PUBLIC_SITE_URL']?.trim() || 'https://craft-sure-ai.vercel.app'
).replace(/\/+$/, '');

export const API_URL = (
  process.env['NEXT_PUBLIC_API_URL']?.trim() || 'http://localhost:4000/api'
).replace(/\/+$/, '');

export async function fetchPublicApiJson<T>(path: string): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(`${API_URL}${path}`, {
      signal: controller.signal,
      next: { revalidate: 300 },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { ok?: boolean; data?: T };
    return json?.ok && json.data ? json.data : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function formatSlugTitle(slug: string): string {
  return decodeURIComponent(slug)
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function buildPublicMetadata(opts: {
  title: string;
  description: string;
  canonicalPath: string;
  imageUrl?: string | null;
  noIndex?: boolean;
}): Metadata {
  const canonical = `${SITE_URL}${opts.canonicalPath}`;
  const ogImages =
    opts.imageUrl && /^https?:\/\//i.test(opts.imageUrl)
      ? [{ url: opts.imageUrl }]
      : opts.imageUrl && opts.imageUrl.startsWith('/')
        ? [{ url: `${SITE_URL}${opts.imageUrl}` }]
        : undefined;

  return {
    title: opts.title,
    description: opts.description,
    alternates: { canonical },
    ...(opts.noIndex ? { robots: { index: false, follow: false } } : {}),
    openGraph: {
      type: 'website',
      locale: 'en_IN',
      siteName: 'CraftSure AI',
      url: canonical,
      title: opts.title,
      description: opts.description,
      ...(ogImages ? { images: ogImages } : {}),
    },
  };
}
