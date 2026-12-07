import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Header } from './Header';
import * as AuthContextModule from '@/lib/auth/AuthContext';
import type { ArtisanProfile } from '@craftsure/shared-types';

describe('Header component', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders brand link and main navigation links for unauthenticated / buyer visitors', () => {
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
    expect(screen.queryByRole('link', { name: 'Admin Console' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Artisan Studio' })).not.toBeInTheDocument();
  });

  it('renders action links with accessible labels', () => {
    render(<Header />);
    expect(screen.getByLabelText('Search products')).toBeInTheDocument();
    expect(screen.getByLabelText('Saved items')).toBeInTheDocument();
    expect(screen.getByLabelText('Shopping cart')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/auth/sign-in');
  });

  it('shows Artisan Studio link and hides Sell with Us for approved artisans', () => {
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
    expect(screen.getByRole('link', { name: 'My Orders' })).toHaveAttribute('href', '/orders');
    expect(screen.queryByRole('link', { name: 'Sell with Us' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Admin Console' })).not.toBeInTheDocument();
  });

  it('shows Admin Console link and hides Sell with Us for store_admin and platform_admin', () => {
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
      expect(screen.getByRole('link', { name: 'Admin Console' })).toHaveAttribute('href', '/admin');
      expect(screen.queryByRole('link', { name: 'Sell with Us' })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Artisan Studio' })).not.toBeInTheDocument();
      unmount();
    }
  });
});
