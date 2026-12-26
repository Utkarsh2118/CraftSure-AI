import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import type { ArtisanProfile } from '@craftsure/shared-types';
import { ArtisanShell } from './ArtisanShell';
import * as AuthContextModule from '@/lib/auth/AuthContext';

const mockReplace = vi.fn();

vi.mock('next/navigation', () => ({
  usePathname: () => '/artisan/dashboard',
  useRouter: () => ({
    push: vi.fn(),
    replace: mockReplace,
    prefetch: vi.fn(),
  }),
}));

const sampleProfile: ArtisanProfile = {
  id: 'art-1',
  userId: 'u-1',
  shopName: 'Awadh Heritage Crafts',
  bio: 'Chikankari masters',
  districtId: 'dist-lucknow',
  location: { city: 'Lucknow', state: 'Uttar Pradesh' },
  craftSpecializations: ['lucknow-chikankari'],
  approvalStatus: 'approved',
  approvalNote: null,
  verificationTier: 'master_craftsperson',
  giAuthorizationStatus: 'gi_authorized_user',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

describe('ArtisanShell', () => {
  const signOutMock = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    vi.restoreAllMocks();
    mockReplace.mockReset();
    signOutMock.mockClear();
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: null,
      session: null,
      profile: null,
      artisanProfile: null,
      token: null,
      isLoading: false,
      profileError: null,
      isAuthenticated: true,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: signOutMock,
    });
  });

  it('renders active Overview link with aria-current="page" and enabled artisan routes', () => {
    render(
      <ArtisanShell artisanProfile={sampleProfile}>
        <div>Studio Content</div>
      </ArtisanShell>,
    );

    const overviewLink = screen.getByRole('link', { name: /overview/i });
    expect(overviewLink).toHaveAttribute('aria-current', 'page');

    expect(screen.getByRole('link', { name: /products/i })).toHaveAttribute(
      'href',
      '/artisan/dashboard/products',
    );
    expect(screen.getByRole('link', { name: /orders/i })).toHaveAttribute(
      'href',
      '/artisan/dashboard/orders',
    );
    expect(screen.getByRole('link', { name: /profile/i })).toHaveAttribute(
      'href',
      '/artisan/dashboard/profile',
    );
    expect(screen.getByRole('link', { name: /verification/i })).toHaveAttribute(
      'href',
      '/artisan/dashboard/verification',
    );
    expect(screen.getByRole('link', { name: /analytics/i })).toHaveAttribute(
      'href',
      '/artisan/dashboard/analytics',
    );
    expect(screen.getByRole('link', { name: /settings/i })).toHaveAttribute(
      'href',
      '/artisan/dashboard/settings',
    );
    expect(screen.getByText('Studio Content')).toBeInTheDocument();
  });

  it('supports opening mobile drawer, trapping Tab focus, closing via Escape, and signing out', async () => {
    render(
      <ArtisanShell artisanProfile={sampleProfile}>
        <div>Studio Content</div>
      </ArtisanShell>,
    );

    const menuBtn = screen.getByRole('button', { name: /open artisan studio navigation/i });
    fireEvent.click(menuBtn);
    expect(menuBtn).toHaveAttribute('aria-expanded', 'true');

    const closeBtn = screen.getByRole('button', { name: /close artisan studio navigation/i });
    expect(document.activeElement).toBe(closeBtn);

    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
    const signOutBtn = screen.getByRole('button', { name: /sign out/i });
    expect(document.activeElement).toBe(signOutBtn);

    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(menuBtn).toHaveAttribute('aria-expanded', 'false');
    });

    fireEvent.click(signOutBtn);
    await waitFor(() => {
      expect(signOutMock).toHaveBeenCalledTimes(1);
      expect(mockReplace).toHaveBeenCalledWith('/auth/sign-in');
    });
  });
});
