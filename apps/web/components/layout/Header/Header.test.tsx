
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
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

  it('renders public navigation links and hides Admin and Artisan Studio for unauthenticated visitors', () => {
    render(<Header />);

    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByLabelText(/CraftSure AI — Go to homepage/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse' })).toHaveAttribute('href', '/browse');
    expect(screen.getByRole('link', { name: 'Districts' })).toHaveAttribute('href', '/districts');
    expect(screen.getByRole('link', { name: 'Crafts' })).toHaveAttribute('href', '/crafts');
    expect(screen.getByRole('link', { name: 'Sell with Us' })).toHaveAttribute(
      'href',
      '/artisan/apply',
    );
    expect(screen.getByRole('link', { name: 'About' })).toHaveAttribute('href', '/about');
    expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Artisan Studio' })).not.toBeInTheDocument();
  });

  it('hides Admin and shows Sell with Us for authenticated buyers', () => {
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: null,
      session: null,
      profile: {
        id: 'buyer-1',
        email: 'buyer@craftsure.ai',
        role: 'buyer',
        displayName: 'Asha Devi',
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

    render(<Header />);

    expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Artisan Studio' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sell with Us' })).toHaveAttribute(
      'href',
      '/artisan/apply',
    );
    expect(screen.getByRole('link', { name: 'My Orders' })).toHaveAttribute('href', '/orders');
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

  it('shows Artisan Studio and hides Sell with Us and Admin for approved artisans', () => {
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

    expect(screen.getByRole('link', { name: 'Artisan Studio' })).toHaveAttribute(
      'href',
      '/artisan/dashboard',
    );
    expect(screen.queryByRole('link', { name: 'Sell with Us' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
    expect(screen.getByText('Ramzan')).toBeInTheDocument();

    expect(screen.getByRole('link', { name: 'My Orders' })).toHaveAttribute(
      'href',
      '/orders',
    );
  });

  it('hides Artisan Studio and Admin and shows Sell with Us for pending and rejected artisans', () => {
    for (const approvalStatus of ['pending', 'rejected'] as const) {
      vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
        user: null,
        session: null,
        profile: {
          id: `art-${approvalStatus}`,
          email: 'applicant@craftsure.ai',
          role: 'artisan',
          displayName: 'Meera Kumari',
        },
        artisanProfile: {
          approvalStatus,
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

      const { unmount } = render(<Header />);

      expect(screen.queryByRole('link', { name: 'Artisan Studio' })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Sell with Us' })).toHaveAttribute(
        'href',
        '/artisan/apply',
      );

      unmount();
    }
  });

  it('hides Admin inside the opened mobile menu for buyers and artisans', () => {
    const cases = [
      { role: 'buyer' as const, artisanProfile: null },
      {
        role: 'artisan' as const,
        artisanProfile: { approvalStatus: 'approved' } as ArtisanProfile,
      },
    ];

    for (const { role, artisanProfile } of cases) {
      vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
        user: null,
        session: null,
        profile: {
          id: `user-${role}`,
          email: `${role}@craftsure.ai`,
          role,
          displayName: 'Test User',
        },
        artisanProfile,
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

      fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
      const mobileNav = screen.getByRole('navigation', { name: 'Mobile navigation' });
      expect(within(mobileNav).queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();

      unmount();
    }
  });

  it('shows Admin for platform_admin and Store Studio for store_admin while hiding Sell with Us and Artisan Studio', () => {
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

      if (role === 'platform_admin') {
        expect(screen.getByRole('link', { name: 'Admin' })).toHaveAttribute('href', '/admin');
        expect(screen.queryByRole('link', { name: 'Store Studio' })).not.toBeInTheDocument();
      } else {
        expect(screen.getByRole('link', { name: 'Store Studio' })).toHaveAttribute(
          'href',
          '/store/dashboard',
        );
        expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
      }
      expect(screen.queryByRole('link', { name: 'Sell with Us' })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Artisan Studio' })).not.toBeInTheDocument();
      expect(screen.getByText('Curator')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
      const mobileNav = screen.getByRole('navigation', { name: 'Mobile navigation' });
      if (role === 'platform_admin') {
        expect(within(mobileNav).getByRole('link', { name: 'Admin' })).toHaveAttribute(
          'href',
          '/admin',
        );
      } else {
        expect(within(mobileNav).queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
      }

      unmount();
    }
  });

  it('closes the mobile navigation menu when Escape is pressed', () => {
    render(<Header />);

    const menuButton = screen.getByRole('button', { name: 'Open menu' });
    expect(menuButton).toHaveAttribute('aria-expanded', 'false');
    expect(menuButton).toHaveAttribute('aria-controls', 'mobile-nav');

    fireEvent.click(menuButton);
    expect(screen.getByRole('navigation', { name: 'Mobile navigation' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close menu' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('navigation', { name: 'Mobile navigation' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open menu' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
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

