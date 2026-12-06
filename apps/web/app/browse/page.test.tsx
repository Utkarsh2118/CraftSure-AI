import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import BrowsePage from './page';
import { api } from '@/lib/api/client';
import type { Product } from '@craftsure/shared-types';

vi.mock('next/navigation', () => ({
  useSearchParams: () => ({
    get: () => null,
  }),
}));

vi.mock('@/components/layout/Header/Header', () => ({
  Header: () => <header data-testid="mock-header" />,
}));

const sampleProduct: Product = {
  id: '10000000-0000-4000-8000-000000000001',
  artisanId: '',
  artisanShopName: 'CraftSure Reference Catalogue',
  title: 'Live DB Banarasi Silk Saree',
  description: 'Woven silk saree from PostgreSQL',
  category: 'textiles_handloom',
  craftType: 'banarasi_silk',
  techniques: ['Kadwa Weaving'],
  originDistrict: 'Varanasi',
  isGiCraftItem: false,
  priceInPaise: 1850000,
  stockCount: 3,
  images: [],
  status: 'active',
  tags: ['banarasi'],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

describe('BrowsePage Live API Integration (apps/web/app/browse/page)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(api, 'getDistricts').mockResolvedValue([]);
  });

  it('renders loading state and then live products from API', async () => {
    vi.spyOn(api, 'getProducts').mockResolvedValueOnce([sampleProduct]);

    render(<BrowsePage />);
    expect(screen.getByText(/loading live catalogue/i)).toBeInTheDocument();

    expect(
      await screen.findByRole('heading', { name: 'Live DB Banarasi Silk Saree' }),
    ).toBeInTheDocument();
  });

  it('renders empty state when API returns no matching products', async () => {
    vi.spyOn(api, 'getProducts').mockResolvedValueOnce([]);

    render(<BrowsePage />);

    expect(
      await screen.findByText(/no handcrafted products match your current filters/i),
    ).toBeInTheDocument();
  });

  it('renders error alert and retry button when API fails', async () => {
    vi.spyOn(api, 'getProducts').mockRejectedValueOnce(new Error('API unreachable'));

    render(<BrowsePage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('API unreachable');
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
  });
});
