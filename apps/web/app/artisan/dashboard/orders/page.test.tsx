import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import type { User } from '@supabase/supabase-js';
import ArtisanOrdersPage from './page';
import * as AuthContextModule from '@/lib/auth/AuthContext';
import { api, ApiClientError } from '@/lib/api/client';

describe('ArtisanOrdersPage (apps/web/app/artisan/dashboard/orders/page)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: { id: 'u-art', email: 'artisan@craftsure.ai' } as unknown as User,
      session: null,
      profile: {
        id: 'u-art',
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
  });

  it('renders artisan orders, expands own line items, disables multi-artisan shipping, and ships eligible COD orders', async () => {
    const getOrdersSpy = vi.spyOn(api, 'getArtisanOrders').mockResolvedValue({
      items: [
        {
          id: 'CS-UP-2026-COD1',
          status: 'confirmed',
          paymentMethod: 'cod',
          paymentStatus: 'pending',
          shippingDestination: {
            recipientName: 'Ananya Sharma',
            city: 'Prayagraj',
            state: 'Uttar Pradesh',
            pincode: '211001',
            country: 'India',
          },
          lineItems: [
            {
              productId: 'prod-1',
              quantity: 2,
              snapshotPriceInPaise: 150000,
              snapshotTitle: 'Chikankari Kurta',
              snapshotImageUrl: null,
            },
          ],
          artisanSubtotalInPaise: 300000,
          isMultiArtisanOrder: false,
          createdAt: '2026-12-10T10:00:00.000Z',
          updatedAt: '2026-12-10T10:00:00.000Z',
        },
        {
          id: 'CS-UP-2026-MULTI',
          status: 'confirmed',
          paymentMethod: 'razorpay',
          paymentStatus: 'paid',
          shippingDestination: {
            recipientName: 'Ravi Verma',
            city: 'Lucknow',
            state: 'Uttar Pradesh',
            pincode: '226001',
            country: 'India',
          },
          lineItems: [
            {
              productId: 'prod-2',
              quantity: 1,
              snapshotPriceInPaise: 200000,
              snapshotTitle: 'Zardozi Stole',
              snapshotImageUrl: null,
            },
          ],
          artisanSubtotalInPaise: 200000,
          isMultiArtisanOrder: true,
          createdAt: '2026-12-11T10:00:00.000Z',
          updatedAt: '2026-12-11T10:00:00.000Z',
        },
      ],
      total: 2,
      page: 1,
      pageSize: 10,
      hasNextPage: false,
    });

    const shipSpy = vi.spyOn(api, 'updateArtisanOrderStatus').mockResolvedValue({
      id: 'CS-UP-2026-COD1',
      status: 'shipped',
      updatedAt: '2026-12-12T10:00:00.000Z',
    });

    render(<ArtisanOrdersPage />);

    expect(await screen.findByText('CS-UP-2026-COD1')).toBeInTheDocument();
    expect(screen.getByText(/multi-artisan order:/i)).toBeInTheDocument();

    const shipButtons = screen.getAllByRole('button', { name: /mark as shipped/i });
    expect(shipButtons[0]).not.toBeDisabled();
    expect(shipButtons[1]).toBeDisabled();

    // Expand order details
    const viewButtons = screen.getAllByRole('button', { name: /view items/i });
    fireEvent.click(viewButtons[0]!);
    expect(await screen.findByText('Chikankari Kurta')).toBeInTheDocument();

    // Ship single-artisan COD order
    fireEvent.click(shipButtons[0]!);
    await waitFor(() => {
      expect(shipSpy).toHaveBeenCalledWith('CS-UP-2026-COD1', { status: 'shipped' }, 'jwt-artisan');
    });
    expect(await screen.findByText(/marked as shipped/i)).toBeInTheDocument();
    expect(getOrdersSpy).toHaveBeenCalledTimes(2);
  });

  it('surfaces 409 conflict errors cleanly when shipping fails', async () => {
    vi.spyOn(api, 'getArtisanOrders').mockResolvedValue({
      items: [
        {
          id: 'CS-UP-2026-ERR',
          status: 'confirmed',
          paymentMethod: 'cod',
          paymentStatus: 'pending',
          shippingDestination: {
            recipientName: 'Buyer',
            city: 'Agra',
            state: 'Uttar Pradesh',
            pincode: '282001',
            country: 'India',
          },
          lineItems: [],
          artisanSubtotalInPaise: 100000,
          isMultiArtisanOrder: false,
          createdAt: '2026-12-10T10:00:00.000Z',
          updatedAt: '2026-12-10T10:00:00.000Z',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 10,
      hasNextPage: false,
    });

    vi.spyOn(api, 'updateArtisanOrderStatus').mockRejectedValue(
      new ApiClientError(
        409,
        'Conflict',
        'MULTI_ARTISAN_ORDER_REQUIRES_ITEM_FULFILMENT',
      ),
    );

    render(<ArtisanOrdersPage />);

    fireEvent.click(await screen.findByRole('button', { name: /mark as shipped/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/multiple artisans/i);
  });
});
