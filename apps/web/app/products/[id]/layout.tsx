import type { Metadata } from 'next';
import type { Product } from '@craftsure/shared-types';
import { buildPublicMetadata, fetchPublicApiJson } from '@/lib/seo/metadata';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const product = await fetchPublicApiJson<Product>(`/products/${encodeURIComponent(id)}`);

  const title = product?.title ?? 'Handcrafted Uttar Pradesh Product';
  const description = product?.description
    ? product.description.slice(0, 155)
    : 'Explore authentic handcrafted products from Uttar Pradesh artisan clusters on CraftSure AI.';

  return buildPublicMetadata({
    title,
    description,
    canonicalPath: `/products/${encodeURIComponent(id)}`,
    imageUrl: product?.images?.[0]?.url ?? null,
  });
}

export default function ProductDetailLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
