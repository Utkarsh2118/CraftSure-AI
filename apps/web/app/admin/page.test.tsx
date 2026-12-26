import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import type { User } from '@supabase/supabase-js';
import PlatformAdminOverviewPage from './page';
import * as AuthContextModule from '@/lib/auth/AuthContext';
import { api, type AdminOverviewResponse } from '@/lib/api/client';

const SAMPLE_OVERVIEW: AdminOverviewResponse = {
  users: { total: 25, byRole: { buyer: 18, artisan: 4, store_admin: 2, platform_admin: 1 } },
  stores: { total: 4, approved: 3, suspended: 1, pending: 0 },
  storeApplications: { pending: 2 },
  artisans: { pendingVerification: 3 },
  products: { pendingModeration: 5, active: 14 },
  orders: { total: 9, confirmed: 4, shipped: 2, delivered: 2, cancelled: 1 },
};

function mockPlatformAdminAuth() {
  vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
    user: { id: 'pa-1', email: 'admin@craftsure.ai' } as unknown as User,
    session: null,
    profile: {
      id: 'pa-1',
      email: 'admin@craftsure.ai',
      role: 'platform_admin',
      displayName: 'Platform Admin',
    },
    artisanProfile: null,
    token: 'jwt-pa',
    isLoading: false,
    profileError: null,
    isAuthenticated: true,
    syncSessionProfile: vi.fn(),
    refreshProfile: vi.fn(),
    signInWithGoogle: vi.fn(),
    signOut: vi.fn(),
  });
}

describe('PlatformAdminOverviewPage (apps/web/app/admin/page)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders nothing for non-platform_admin roles', () => {
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: { id: 'sa-1', email: 'store@craftsure.ai' } as unknown as User,
      session: null,
      profile: {
        id: 'sa-1',
        email: 'store@craftsure.ai',
        role: 'store_admin',
        displayName: 'Store Admin',
      },
      artisanProfile: null,
      token: 'jwt-sa',
      isLoading: false,
      profileError: null,
      isAuthenticated: true,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });

    const { container } = render(<PlatformAdminOverviewPage />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders real API overview aggregates and handles empty state', async () => {
    mockPlatformAdminAuth();
    const overviewSpy = vi
      .spyOn(api, 'getAdminOverview')
      .mockResolvedValueOnce(SAMPLE_OVERVIEW)
      .mockResolvedValueOnce({
        users: { total: 0, byRole: { buyer: 0, artisan: 0, store_admin: 0, platform_admin: 0 } },
        stores: { total: 0, approved: 0, suspended: 0, pending: 0 },
        storeApplications: { pending: 0 },
        artisans: { pendingVerification: 0 },
        products: { pendingModeration: 0, active: 0 },
        orders: { total: 0, confirmed: 0, shipped: 0, delivered: 0, cancelled: 0 },
      });

    const { unmount } = render(<PlatformAdminOverviewPage />);

    await waitFor(() => {
      expect(screen.getByText('25')).toBeInTheDocument();
    });
    expect(screen.getByText('10')).toBeInTheDocument(); // 2 + 3 + 5 pending reviews
    expect(screen.getByText('9')).toBeInTheDocument(); // total orders
    unmount();

    render(<PlatformAdminOverviewPage />);
    await waitFor(() => {
      expect(screen.getByText('No Platform Activity Yet')).toBeInTheDocument();
    });
    expect(overviewSpy).toHaveBeenCalledTimes(2);
  });

  it('shows retryable error state when overview API fails', async () => {
    mockPlatformAdminAuth();
    vi.spyOn(api, 'getAdminOverview')
      .mockRejectedValueOnce(new Error('Overview service down'))
      .mockResolvedValueOnce(SAMPLE_OVERVIEW);

    render(<PlatformAdminOverviewPage />);

    await waitFor(() => {
      expect(screen.getByText('Overview service down')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /try again|retry/i }));
    await waitFor(() => {
      expect(screen.getByText('25')).toBeInTheDocument();
    });
  });

  it('requires explicit confirmation before running AI sync or order reconciliation', async () => {
    mockPlatformAdminAuth();
    vi.spyOn(api, 'getAdminOverview').mockResolvedValue(SAMPLE_OVERVIEW);
    const syncSpy = vi.spyOn(api, 'syncAiProducts').mockResolvedValueOnce({ indexedCount: 14 });
    const reconcileSpy = vi
      .spyOn(api, 'reconcileExpiredAdminOrders')
      .mockResolvedValueOnce({ releasedOrderIds: ['ORD-1', 'ORD-2'] });

    render(<PlatformAdminOverviewPage />);
    await waitFor(() => expect(screen.getByText('25')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Synchronize AI Product Index' }));
    expect(syncSpy).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm AI Sync' }));
    await waitFor(() =>
      expect(
        screen.getByText('AI product index synchronized (14 product(s) indexed).'),
      ).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Reconcile Expired Pending Orders' }));
    expect(reconcileSpy).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Reconciliation' }));
    await waitFor(() =>
      expect(
        screen.getByText('Expired order reconciliation completed (2 order(s) released).'),
      ).toBeInTheDocument(),
    );
  });
});
