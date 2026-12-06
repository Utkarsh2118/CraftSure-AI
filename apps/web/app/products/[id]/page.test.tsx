import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import ProductDetailPage from './page';
import { api } from '@/lib/api/client';
import type { Product } from '@craftsure/shared-types';

let mockParamId = '10000000-0000-4000-8000-000000000001';

vi.mock('next/navigation', () => ({
  useParams: () => ({ id: mockParamId }),
}));

vi.mock('@/components/layout/Header/Header', () => ({
  Header: () => <header data-testid="mock-header" />,
}));

vi.mock('./ProductActions', () => ({
  ProductActions: () => <div data-testid="product-actions" />,
}));

const sampleProduct: Product = {
  id: '10000000-0000-4000-8000-000000000001',
  artisanId: '',
  artisanShopName: 'CraftSure Reference Catalogue',
  title: 'Live DB Brass Urn',
  description: 'Hand-engraved brass urn',
  category: 'metal_glass',
  craftType: 'moradabad_brassware',
  techniques: ['Naqqaashi'],
  materials: ['Solid Brass'],
  originCluster: 'Prince Road',
  originDistrict: 'Moradabad',
  isGiCraftItem: false,
  attributionText: 'Reference Catalogue Entry (Unverified Artisan)',
  priceInPaise: 345000,
  stockCount: 12,
  images: [],
  status: 'active',
  tags: ['brass'],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

describe('ProductDetailPage Live API Integration (apps/web/app/products/[id]/page)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockParamId = '10000000-0000-4000-8000-000000000001';
  });

  it('renders product details fetched from API', async () => {
    vi.spyOn(api, 'getProduct').mockResolvedValueOnce(sampleProduct);

    render(<ProductDetailPage />);
    expect(screen.getByText(/loading product details/i)).toBeInTheDocument();

    expect(await screen.findByRole('heading', { name: 'Live DB Brass Urn' })).toBeInTheDocument();
  });

  it('renders not-found state when API returns null (404)', async () => {
    vi.spyOn(api, 'getProduct').mockResolvedValueOnce(null);

    render(<ProductDetailPage />);

    expect(await screen.findByRole('heading', { name: /product not found/i })).toBeInTheDocument();
  });

  it('renders error alert when API fails', async () => {
    vi.spyOn(api, 'getProduct').mockRejectedValueOnce(new Error('Server timeout'));

    render(<ProductDetailPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Server timeout');
  });
});
