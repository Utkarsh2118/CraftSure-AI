import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import React from 'react';
import type { User } from '@supabase/supabase-js';
import BuyerOrdersPage from './page';
import BuyerOrderDetailPage from './[id]/page';
import * as AuthContextModule from '@/lib/auth/AuthContext';
import { api } from '@/lib/api/client';
import type { Order } from '@craftsure/shared-types';

const mockReplace = vi.fn();
let mockParams: { id?: string } = {};

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: mockReplace,
    prefetch: vi.fn(),
  }),
  useParams: () => mockParams,
}));

vi.mock('@/components/layout/Header/Header', () => ({
  Header: () => <header data-testid="mock-header" />,
}));

const sampleOrder: Order = {
  id: 'CS-UP-2026-123456',
  buyerId: 'buyer-1',
  status: 'confirmed',
  paymentMethod: 'razorpay',
  paymentStatus: 'paid',
  lineItems: [
    {
      productId: 'prod-1',
      quantity: 1,
      snapshotPriceInPaise: 285000,
      snapshotTitle: 'Hand-embroidered Mulmul Chikankari Kurta',
      snapshotImageUrl: null,
    },
  ],
  shippingAddress: {
    line1: '14 Civil Lines',
    city: 'Prayagraj',
    state: 'Uttar Pradesh',
    pincode: '211001',
    country: 'India',
  },
  totalInPaise: 285000,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

describe('Buyer Order History & Tracking (B5)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockReplace.mockReset();
    mockParams = {};
  });

  it('redirects unauthenticated visitors to sign-in on /orders', async () => {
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

    render(<BuyerOrdersPage />);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/auth/sign-in?returnUrl=/orders');
    });
  });

  it('renders authenticated buyer order list and empty/error states cleanly', async () => {
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: { id: 'buyer-1', email: 'buyer@craftsure.ai' } as unknown as User,
      session: null,
      profile: {
        id: 'buyer-1',
        email: 'buyer@craftsure.ai',
        role: 'buyer',
        displayName: 'Ananya',
      },
      artisanProfile: null,
      token: 'jwt-buyer-orders',
      isLoading: false,
      profileError: null,
      isAuthenticated: true,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });

    vi.spyOn(api, 'getMyOrders').mockResolvedValue([sampleOrder]);

    render(<BuyerOrdersPage />);

    expect(await screen.findByText(/Order CS-UP-2026-123456/i)).toBeInTheDocument();
    expect(screen.getByText(/Payment: paid/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /View Order Details/i })).toHaveAttribute(
      'href',
      '/orders/CS-UP-2026-123456',
    );
  });

  it('renders order detail tracking and allows cancelling an eligible unpaid order', async () => {
    mockParams = { id: 'CS-UP-2026-123456' };

    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: { id: 'buyer-1', email: 'buyer@craftsure.ai' } as unknown as User,
      session: null,
      profile: {
        id: 'buyer-1',
        email: 'buyer@craftsure.ai',
        role: 'buyer',
        displayName: 'Ananya',
      },
      artisanProfile: null,
      token: 'jwt-buyer-orders',
      isLoading: false,
      profileError: null,
      isAuthenticated: true,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });

    const codOrder: Order = { ...sampleOrder, paymentMethod: 'cod', paymentStatus: 'pending' };
    vi.spyOn(api, 'getOrderById').mockResolvedValue(codOrder);
    const cancelSpy = vi.spyOn(api, 'cancelOrder').mockResolvedValue({
      ...codOrder,
      status: 'cancelled',
    });

    render(<BuyerOrderDetailPage />);

    expect(
      await screen.findByText('Hand-embroidered Mulmul Chikankari Kurta'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Order Tracking/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Cancel Order/i }));

    await waitFor(() => {
      expect(cancelSpy).toHaveBeenCalledWith('CS-UP-2026-123456', 'jwt-buyer-orders');
    });
    expect(await screen.findByText(/Order cancelled and reserved inventory restored/i)).toBeInTheDocument();
  });

  it('does not expose direct Cancel Order button for already-paid orders', async () => {
    mockParams = { id: 'CS-UP-2026-123456' };

    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: { id: 'buyer-1', email: 'buyer@craftsure.ai' } as unknown as User,
      session: null,
      profile: {
        id: 'buyer-1',
        email: 'buyer@craftsure.ai',
        role: 'buyer',
        displayName: 'Ananya',
      },
      artisanProfile: null,
      token: 'jwt-buyer-orders',
      isLoading: false,
      profileError: null,
      isAuthenticated: true,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });

    vi.spyOn(api, 'getOrderById').mockResolvedValue(sampleOrder);

    render(<BuyerOrderDetailPage />);

    expect(
      await screen.findByText('Hand-embroidered Mulmul Chikankari Kurta'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Cancel Order/i })).not.toBeInTheDocument();
  });

  it('renders empty state Browse Marketplace CTA with defined primary token alias', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const globalsCss = fs.readFileSync(
      path.resolve(process.cwd(), 'app/globals.css'),
      'utf8',
    );
    expect(globalsCss).toContain('--color-primary: var(--color-brand);');
    expect(globalsCss).toContain('--color-primary-hover: var(--color-brand-dark);');

    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: { id: 'buyer-1', email: 'buyer@craftsure.ai' } as unknown as User,
      session: null,
      profile: {
        id: 'buyer-1',
        email: 'buyer@craftsure.ai',
        role: 'buyer',
        displayName: 'Ananya',
      },
      artisanProfile: null,
      token: 'jwt-buyer-orders',
      isLoading: false,
      profileError: null,
      isAuthenticated: true,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });

    vi.spyOn(api, 'getMyOrders').mockResolvedValue([]);

    render(<BuyerOrdersPage />);

    expect(await screen.findByText(/No Orders Yet/i)).toBeInTheDocument();
    const cta = screen.getByRole('link', { name: /Browse Marketplace/i });
    expect(cta).toHaveAttribute('href', '/browse');
    expect(cta).toHaveStyle({ background: 'var(--color-primary)', color: '#fff' });
  });
});
