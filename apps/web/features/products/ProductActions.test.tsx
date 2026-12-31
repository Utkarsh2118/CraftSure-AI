import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { ProductActions } from './ProductActions';
import * as AuthContextModule from '@/lib/auth/AuthContext';
import { useCartStore } from '@/lib/store/cart';
import { BUYER_SIGN_IN_MESSAGE, NON_BUYER_CART_MESSAGE } from '@/lib/auth/useBuyerCartGuard';
import type { Product } from '@craftsure/shared-types';

const mockPush = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
  }),
  usePathname: () => '/products/10000000-0000-4000-8000-000000000001',
}));

const sampleProduct: Product = {
  id: '10000000-0000-4000-8000-000000000001',
  artisanId: 'artisan-1',
  artisanShopName: 'CraftSure Reference Catalogue',
  title: 'Live DB Banarasi Silk Saree',
  description: 'Woven silk saree from PostgreSQL',
  category: 'textiles_handloom',
  craftType: 'banarasi_silk',
  techniques: ['Kadwa Weaving'],
  originDistrict: 'Varanasi',
  isGiCraftItem: false,
  priceInPaise: 1850000,
  stockCount: 5,
  images: [],
  status: 'active',
  tags: ['banarasi'],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

describe('ProductActions (apps/web/features/products/ProductActions)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockPush.mockReset();
    act(() => {
      useCartStore.getState().syncBuyerSession(null, null);
      useCartStore.setState({ items: [] });
    });
  });

  afterEach(() => {
    cleanup();
    act(() => {
      useCartStore.getState().syncBuyerSession(null, null);
      useCartStore.setState({ items: [] });
    });
  });

  it('adds the selected quantity exactly once on single click for an authenticated buyer', async () => {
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

    const user = userEvent.setup();
    render(<ProductActions product={sampleProduct} />);

    await user.click(screen.getByRole('button', { name: 'Increase quantity' }));
    const addButton = screen.getByRole('button', {
      name: `Add 2 of ${sampleProduct.title} to cart`,
    });
    await user.click(addButton);

    const items = useCartStore.getState().items;
    expect(items).toHaveLength(1);
    expect(items[0]?.product.id).toBe(sampleProduct.id);
    expect(items[0]?.quantity).toBe(2);
    expect(addButton).toHaveTextContent(/added!/i);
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

    const user = userEvent.setup();
    render(<ProductActions product={sampleProduct} />);

    const addButton = screen.getByRole('button', {
      name: `Add 1 of ${sampleProduct.title} to cart`,
    });
    await user.click(addButton);

    expect(useCartStore.getState().items).toHaveLength(0);
    expect(mockPush).toHaveBeenCalledWith(
      expect.stringContaining('/auth/sign-in?returnUrl=%2Fproducts%2F'),
    );
    expect(screen.getByRole('alert')).toHaveTextContent(BUYER_SIGN_IN_MESSAGE);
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

    const user = userEvent.setup();
    render(<ProductActions product={sampleProduct} />);

    const addButton = screen.getByRole('button', {
      name: `Add 1 of ${sampleProduct.title} to cart`,
    });
    await user.click(addButton);

    expect(useCartStore.getState().items).toHaveLength(0);
    expect(mockPush).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(NON_BUYER_CART_MESSAGE);
  });

  it('uses defined brand design tokens instead of undefined --color-primary tokens', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const css = fs.readFileSync(
      path.resolve(process.cwd(), 'features/products/ProductActions.module.css'),
      'utf8',
    );
    const tsx = fs.readFileSync(
      path.resolve(process.cwd(), 'features/products/ProductActions.tsx'),
      'utf8',
    );

    expect(css).toContain('var(--color-brand)');
    expect(css).toContain('var(--color-brand-dark)');
    expect(css).not.toContain('--color-primary');
    expect(tsx).toContain('var(--color-brand)');
    expect(tsx).not.toContain('--color-primary');
  });
});
