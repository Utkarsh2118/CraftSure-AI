import type { Metadata } from 'next';
import type { CraftDefinition } from '@craftsure/shared-types';
import { buildPublicMetadata, fetchPublicApiJson, formatSlugTitle } from '@/lib/seo/metadata';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const craft = await fetchPublicApiJson<CraftDefinition>(`/crafts/${encodeURIComponent(slug)}`);

  const name = craft?.name ?? formatSlugTitle(slug);
  const title = `${name} — Craft Tradition & Techniques`;
  const description = craft?.description
    ? craft.description.slice(0, 155)
    : `Explore ${name} techniques, authentic materials, and GI craft heritage on CraftSure AI.`;

  return buildPublicMetadata({
    title,
    description,
    canonicalPath: `/crafts/${encodeURIComponent(slug)}`,
  });
}

export default function CraftDetailLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
