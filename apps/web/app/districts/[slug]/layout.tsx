import type { Metadata } from 'next';
import type { District } from '@craftsure/shared-types';
import { buildPublicMetadata, fetchPublicApiJson, formatSlugTitle } from '@/lib/seo/metadata';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const district = await fetchPublicApiJson<District>(`/districts/${encodeURIComponent(slug)}`);

  const name = district?.name ?? formatSlugTitle(slug);
  const title = `${name} Handicrafts & ODOP Heritage`;
  const description = district?.overview
    ? district.overview.slice(0, 155)
    : `Discover traditional ODOP handicrafts, artisan clusters, and heritage techniques from ${name}, Uttar Pradesh.`;

  return buildPublicMetadata({
    title,
    description,
    canonicalPath: `/districts/${encodeURIComponent(slug)}`,
    imageUrl: district?.heroImageUrl ?? null,
  });
}

export default function DistrictDetailLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
