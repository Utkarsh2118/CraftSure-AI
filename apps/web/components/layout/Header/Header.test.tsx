
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { Header } from './Header';
import * as AuthContextModule from '@/lib/auth/AuthContext';
import { useCartStore } from '@/lib/store/cart';
import { prepareCartFlight } from '@/lib/cart/flyingCartAnimation';
import { PRODUCTS } from '@/lib/data/catalogue';
import type { ArtisanProfile } from '@craftsure/shared-types';

describe('Header component', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    act(() => {
      useCartStore.getState().syncBuyerSession('buyer-1', 'buyer');
      useCartStore.setState({ items: [] });
    });
  });

  afterEach(() => {
    act(() => {
      useCartStore.getState().syncBuyerSession(null, null);
      useCartStore.setState({ items: [] });
    });
  });

  const expectAllNavigationLinks = () => {
    expect(screen.getByRole('link', { name: 'Browse' })).toHaveAttribute('href', '/browse');
    expect(screen.getByRole('link', { name: 'Districts' })).toHaveAttribute('href', '/districts');
    expect(screen.getByRole('link', { name: 'Crafts' })).toHaveAttribute('href', '/crafts');

    expect(screen.getByRole('link', { name: 'Artisan Studio' })).toHaveAttribute(
      'href',
      '/artisan/dashboard',
    );

    expect(screen.getByRole('link', { name: 'Sell with Us' })).toHaveAttribute(
      'href',
      '/artisan/apply',
    );

    expect(screen.getByRole('link', { name: 'About' })).toHaveAttribute('href', '/about');

    expect(screen.getByRole('link', { name: 'Admin Console' })).toHaveAttribute(
      'href',
      '/admin',
    );
  };

  it('renders brand and all navigation links for unauthenticated visitors', () => {
    render(<Header />);

    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByLabelText(/CraftSure AI — Go to homepage/i)).toBeInTheDocument();

    expectAllNavigationLinks();
  });

  it('renders action links with accessible labels', () => {
    render(<Header />);

    expect(screen.getByLabelText('Search products')).toBeInTheDocument();
    expect(screen.getByLabelText('Saved items')).toBeInTheDocument();
    const cartLink = screen.getByLabelText('Shopping cart');
    expect(cartLink).toBeInTheDocument();
    expect(cartLink).toHaveAttribute('data-cart-target', 'header-cart');
    expect(screen.queryByTestId('cart-badge')).not.toBeInTheDocument();

    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/auth/sign-in',
    );
  });

  it('shows all navigation links for approved artisans', () => {
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: null,
      session: null,
      profile: {
        id: 'art-1',
        email: 'weaver@craftsure.ai',
        role: 'artisan',
        displayName: 'Ramzan Ali',
      },
      artisanProfile: {
        approvalStatus: 'approved',
      } as ArtisanProfile,
      token: 'jwt',
      isLoading: false,
      profileError: null,
      isAuthenticated: true,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });

    render(<Header />);

    expectAllNavigationLinks();
    expect(screen.getByText('Ramzan')).toBeInTheDocument();

    expect(screen.getByRole('link', { name: 'My Orders' })).toHaveAttribute(
      'href',
      '/orders',
    );
  });

  it('shows all navigation links for store_admin and platform_admin', () => {
    for (const role of ['store_admin', 'platform_admin'] as const) {
      vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
        user: null,
        session: null,
        profile: {
          id: 'adm-1',
          email: 'admin@craftsure.ai',
          role,
          displayName: 'Curator Admin',
        },
        artisanProfile: null,
        token: 'jwt',
        isLoading: false,
        profileError: null,
        isAuthenticated: true,
        syncSessionProfile: vi.fn(),
        refreshProfile: vi.fn(),
        signInWithGoogle: vi.fn(),
        signOut: vi.fn(),
      });

      const { unmount } = render(<Header />);

      expectAllNavigationLinks();
      expect(screen.getByText('Curator')).toBeInTheDocument();

      unmount();
    }
  });

  it('displays total cart quantity, caps at 99+, and bounces only on increase', () => {
    render(<Header />);

    act(() => {
      useCartStore.getState().addItem(PRODUCTS[0]!, 2);
      useCartStore.getState().addItem(PRODUCTS[1]!, 3);
    });

    const badge = screen.getByTestId('cart-badge');
    expect(badge).toHaveTextContent('5');
    expect(badge.className).toMatch(/cartBadgeBounce/);

    // Decreasing quantity must not bounce
    act(() => {
      useCartStore.getState().updateQuantity(PRODUCTS[1]!.id, 1);
    });
    expect(screen.getByTestId('cart-badge')).toHaveTextContent('3');
    expect(screen.getByTestId('cart-badge').className).not.toMatch(/cartBadgeBounce/);

    // Exceeding 99 displays 99+ and bounces on increase
    act(() => {
      useCartStore.getState().addItem(PRODUCTS[0]!, 97);
    });
    expect(screen.getByTestId('cart-badge')).toHaveTextContent('99+');
    expect(screen.getByTestId('cart-badge').className).toMatch(/cartBadgeBounce/);

    // Clearing cart hides badge
    act(() => {
      useCartStore.getState().clearCart();
    });
    expect(screen.queryByTestId('cart-badge')).not.toBeInTheDocument();
  });

  it('holds badge update while a prepared flight is active and syncs on completion', () => {
    render(<Header />);

    let flight!: ReturnType<typeof prepareCartFlight>;
    act(() => {
      flight = prepareCartFlight();
      useCartStore.getState().addItem(PRODUCTS[0]!, 2);
    });

    // Store updated immediately, but Header holds badge until flight completes
    expect(useCartStore.getState().totalItems()).toBe(2);
    expect(screen.queryByTestId('cart-badge')).not.toBeInTheDocument();

    act(() => {
      flight.complete();
    });

    const badge = screen.getByTestId('cart-badge');
    expect(badge).toHaveTextContent('2');
    expect(badge.className).toMatch(/cartBadgeBounce/);
  });
});

