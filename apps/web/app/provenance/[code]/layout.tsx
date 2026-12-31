import type { Metadata } from 'next';
import { buildPublicMetadata } from '@/lib/seo/metadata';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  return buildPublicMetadata({
    title: 'Craft Provenance Verification',
    description:
      'Verify the public authenticity and artisan provenance record of a CraftSure AI handicraft.',
    canonicalPath: `/provenance/${encodeURIComponent(code)}`,
    noIndex: true,
  });
}

export default function ProvenanceVerificationLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
