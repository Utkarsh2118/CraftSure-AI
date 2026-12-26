import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import type { User } from '@supabase/supabase-js';
import SavedItemsPage from './page';
import * as AuthContextModule from '@/lib/auth/AuthContext';
import { useCartStore } from '@/lib/store/cart';
import { PRODUCTS } from '@/lib/data/catalogue';

const mockPush = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => '/saved',
}));

vi.mock('@/components/layout/Header/Header', () => ({
  Header: () => <header data-testid="mock-header" />,
}));

describe('SavedItemsPage Regression (apps/web/app/saved/page)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockPush.mockReset();
    useCartStore.setState({ items: [], wishlistIds: [], authorizedBuyerId: null });
  });

  it('renders empty state when wishlist is empty', () => {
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

    render(<SavedItemsPage />);
    expect(screen.getByText(/haven't saved any items yet/i)).toBeInTheDocument();
  });

  it('renders saved items, allows removal, and blocks non-buyer Add to Cart via useBuyerCartGuard', () => {
    const firstProduct = PRODUCTS[0]!;
    useCartStore.setState({ wishlistIds: [firstProduct.id] });

    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: { id: 'u-art', email: 'art@craftsure.ai' } as unknown as User,
      session: null,
      profile: {
        id: 'u-art',
        email: 'art@craftsure.ai',
        role: 'artisan',
        displayName: 'Artisan',
      },
      artisanProfile: null,
      token: 'jwt-art',
      isLoading: false,
      profileError: null,
      isAuthenticated: true,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });

    render(<SavedItemsPage />);
    expect(screen.getByText(firstProduct.title)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: new RegExp(`add ${firstProduct.title} to cart`, 'i') }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/only verified buyer accounts/i);
    expect(useCartStore.getState().items).toHaveLength(0);

    fireEvent.click(
      screen.getByRole('button', { name: new RegExp(`remove ${firstProduct.title}`, 'i') }),
    );
    expect(useCartStore.getState().wishlistIds).toHaveLength(0);
  });
});
