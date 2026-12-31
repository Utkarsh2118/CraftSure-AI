import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import BrowsePage from './page';
import { api } from '@/lib/api/client';
import * as AuthContextModule from '@/lib/auth/AuthContext';
import { useCartStore } from '@/lib/store/cart';
import { BUYER_SIGN_IN_MESSAGE, NON_BUYER_CART_MESSAGE } from '@/lib/auth/useBuyerCartGuard';
import type { Product } from '@craftsure/shared-types';

const mockPush = vi.fn();

vi.mock('next/navigation', () => ({
  useSearchParams: () => ({
    get: () => null,
  }),
  useRouter: () => ({
    push: mockPush,
  }),
  usePathname: () => '/browse',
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
    mockPush.mockReset();
    act(() => {
      useCartStore.getState().syncBuyerSession(null, null);
      useCartStore.setState({ items: [] });
    });
    vi.spyOn(api, 'getDistricts').mockResolvedValue([]);
  });

  afterEach(() => {
    cleanup();
    act(() => {
      useCartStore.getState().syncBuyerSession(null, null);
      useCartStore.setState({ items: [] });
    });
  });

  it('renders loading state and then live products from API', async () => {
    vi.spyOn(api, 'getProductsPage').mockResolvedValueOnce({
      items: [sampleProduct],
      total: 1,
      page: 1,
      pageSize: 24,
      hasNextPage: false,
    });

    render(<BrowsePage />);
    expect(screen.getByText(/loading live catalogue/i)).toBeInTheDocument();

    expect(
      await screen.findByRole('heading', { name: 'Live DB Banarasi Silk Saree' }),
    ).toBeInTheDocument();
  });

  it('renders empty state when API returns no matching products', async () => {
    vi.spyOn(api, 'getProductsPage').mockResolvedValueOnce({
      items: [],
      total: 0,
      page: 1,
      pageSize: 24,
      hasNextPage: false,
    });

    render(<BrowsePage />);

    expect(
      await screen.findByText(/no handcrafted products match your current filters/i),
    ).toBeInTheDocument();
  });

  it('renders error alert and retry button when API fails, then recovers on genuine retry', async () => {
    const getProductsSpy = vi
      .spyOn(api, 'getProductsPage')
      .mockRejectedValueOnce(new Error('API unreachable'))
      .mockResolvedValueOnce({
        items: [sampleProduct],
        total: 1,
        page: 1,
        pageSize: 24,
        hasNextPage: false,
      });

    const user = userEvent.setup();
    render(<BrowsePage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('API unreachable');
    const retryBtn = screen.getByRole('button', { name: /retry/i });
    expect(retryBtn).toBeInTheDocument();

    await user.click(retryBtn);

    expect(
      await screen.findByRole('heading', { name: 'Live DB Banarasi Silk Saree' }),
    ).toBeInTheDocument();
    expect(getProductsSpy).toHaveBeenCalledTimes(2);
  });

  it('adds exactly 1 item once for an authenticated buyer on single click', async () => {
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: null,
      session: null,
      profile: {
        id: 'u-buyer-1',
        email: 'buyer@craftsure.ai',
        role: 'buyer',
        displayName: 'Ananya Sharma',
      },
      artisanProfile: null,
      token: 'jwt-buyer',
      isLoading: false,
      profileError: null,
      isAuthenticated: true,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });
    vi.spyOn(api, 'getProductsPage').mockResolvedValueOnce({
      items: [sampleProduct],
      total: 1,
      page: 1,
      pageSize: 24,
      hasNextPage: false,
    });

    const user = userEvent.setup();
    render(<BrowsePage />);

    const addButton = await screen.findByRole('button', {
      name: `Add ${sampleProduct.title} to cart`,
    });
    await user.click(addButton);

    const items = useCartStore.getState().items;
    expect(items).toHaveLength(1);
    expect(items[0]?.product.id).toBe(sampleProduct.id);
    expect(items[0]?.quantity).toBe(1);
    expect(addButton).toHaveTextContent(/added/i);
  });

  it('redirects guest users to sign-in and adds nothing on click', async () => {
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: null,
      session: null,
      profile: null,
      artisanProfile: null,
      token: null,
      isLoading: false,
      profileError: null,
      isAuthenticated: false,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });
    vi.spyOn(api, 'getProductsPage').mockResolvedValueOnce({
      items: [sampleProduct],
      total: 1,
      page: 1,
      pageSize: 24,
      hasNextPage: false,
    });

    const user = userEvent.setup();
    render(<BrowsePage />);

    const addButton = await screen.findByRole('button', {
      name: `Add ${sampleProduct.title} to cart`,
    });
    await user.click(addButton);

    expect(useCartStore.getState().items).toHaveLength(0);
    expect(mockPush).toHaveBeenCalledWith(
      expect.stringContaining('/auth/sign-in?returnUrl=%2Fbrowse'),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(BUYER_SIGN_IN_MESSAGE);
  });

  it('blocks non-buyer roles from adding items to cart', async () => {
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: null,
      session: null,
      profile: {
        id: 'u-artisan-1',
        email: 'artisan@craftsure.ai',
        role: 'artisan',
        displayName: 'Master Weaver',
      },
      artisanProfile: null,
      token: 'jwt-artisan',
      isLoading: false,
      profileError: null,
      isAuthenticated: true,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });
    vi.spyOn(api, 'getProductsPage').mockResolvedValueOnce({
      items: [sampleProduct],
      total: 1,
      page: 1,
      pageSize: 24,
      hasNextPage: false,
    });

    const user = userEvent.setup();
    render(<BrowsePage />);

    const addButton = await screen.findByRole('button', {
      name: `Add ${sampleProduct.title} to cart`,
    });
    await user.click(addButton);

    expect(useCartStore.getState().items).toHaveLength(0);
    expect(mockPush).not.toHaveBeenCalled();
    expect(await screen.findByRole('alert')).toHaveTextContent(NON_BUYER_CART_MESSAGE);
  });

  it('supports pagination controls and 300ms debounced search with URL sync', async () => {
    const pageSpy = vi
      .spyOn(api, 'getProductsPage')
      .mockResolvedValueOnce({
        items: [sampleProduct],
        total: 30,
        page: 1,
        pageSize: 24,
        hasNextPage: true,
      })
      .mockResolvedValue({
        items: [sampleProduct],
        total: 30,
        page: 2,
        pageSize: 24,
        hasNextPage: false,
      });

    const user = userEvent.setup();
    render(<BrowsePage />);

    expect(
      await screen.findByRole('heading', { name: 'Live DB Banarasi Silk Saree' }),
    ).toBeInTheDocument();

    const nextBtn = screen.getByRole('button', { name: 'Next' });
    await user.click(nextBtn);

    expect(pageSpy).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, pageSize: 24 }));
    expect(window.location.search).toContain('page=2');

    const searchInput = screen.getByPlaceholderText(/search crafts, materials/i);
    await user.type(searchInput, 'brass');
    await new Promise((r) => setTimeout(r, 350));

    expect(pageSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ q: 'brass', page: 1 }),
    );
    expect(window.location.search).toContain('q=brass');
  });
});
