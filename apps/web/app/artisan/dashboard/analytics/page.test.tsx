import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import type { User } from '@supabase/supabase-js';
import ArtisanAnalyticsPage from './page';
import * as AuthContextModule from '@/lib/auth/AuthContext';
import { api, type ArtisanOrderSummary } from '@/lib/api/client';

function makeOrder(
  id: string,
  overrides: Partial<ArtisanOrderSummary>,
): ArtisanOrderSummary {
  return {
    id,
    status: 'confirmed',
    paymentMethod: 'cod',
    paymentStatus: 'pending',
    shippingDestination: {
      recipientName: 'Buyer',
      city: 'Lucknow',
      state: 'Uttar Pradesh',
      pincode: '226001',
      country: 'India',
    },
    lineItems: [
      {
        productId: 'prod-1',
        quantity: 1,
        snapshotPriceInPaise: 400000,
        snapshotTitle: 'Low Stock Saree',
        snapshotImageUrl: null,
      },
    ],
    artisanSubtotalInPaise: 400000,
    isMultiArtisanOrder: false,
    createdAt: '2026-12-10T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
    ...overrides,
  };
}

describe('ArtisanAnalyticsPage (apps/web/app/artisan/dashboard/analytics/page)', () => {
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

  it('excludes pending/failed online, cancelled, and refunded orders while attributing multi-artisan paid & COD totals accurately', async () => {
    vi.spyOn(api, 'getMyProducts').mockResolvedValue([
      {
        id: 'prod-1',
        artisanId: 'p1',
        artisanShopName: 'Guild',
        title: 'Low Stock Saree',
        description: 'Pure silk.',
        category: 'textiles_handloom',
        craftType: 'banarasi-silk',
        techniques: [],
        priceInPaise: 400000,
        stockCount: 2,
        images: [],
        status: 'active',
        tags: [],
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
    ]);

    vi.spyOn(api, 'getArtisanOrders').mockResolvedValue({
      items: [
        // 1. Paid online shipped multi-artisan order (₹8,000)
        makeOrder('ORD-PAID-SHIPPED', {
          status: 'shipped',
          paymentMethod: 'razorpay',
          paymentStatus: 'paid',
          isMultiArtisanOrder: true,
          artisanSubtotalInPaise: 800000,
          lineItems: [
            {
              productId: 'prod-1',
              quantity: 2,
              snapshotPriceInPaise: 400000,
              snapshotTitle: 'Low Stock Saree',
              snapshotImageUrl: null,
            },
          ],
        }),
        // 2. Paid online delivered order (₹4,000)
        makeOrder('ORD-PAID-DELIVERED', {
          status: 'delivered',
          paymentMethod: 'razorpay',
          paymentStatus: 'paid',
          artisanSubtotalInPaise: 400000,
        }),
        // 3. Pending online order (MUST be excluded from revenue & units ordered)
        makeOrder('ORD-ONLINE-PENDING', {
          status: 'pending',
          paymentMethod: 'razorpay',
          paymentStatus: 'pending',
          artisanSubtotalInPaise: 1200000,
          lineItems: [
            {
              productId: 'prod-1',
              quantity: 3,
              snapshotPriceInPaise: 400000,
              snapshotTitle: 'Low Stock Saree',
              snapshotImageUrl: null,
            },
          ],
        }),
        // 4. Failed online payment (MUST be excluded from revenue & units ordered)
        makeOrder('ORD-ONLINE-FAILED', {
          status: 'confirmed',
          paymentMethod: 'razorpay',
          paymentStatus: 'failed',
          artisanSubtotalInPaise: 800000,
          lineItems: [
            {
              productId: 'prod-1',
              quantity: 2,
              snapshotPriceInPaise: 400000,
              snapshotTitle: 'Low Stock Saree',
              snapshotImageUrl: null,
            },
          ],
        }),
        // 5. Confirmed COD order (₹4,000 -> COD Order Value, NOT Paid Online Revenue)
        makeOrder('ORD-COD', {
          status: 'confirmed',
          paymentMethod: 'cod',
          paymentStatus: 'pending',
          artisanSubtotalInPaise: 400000,
        }),
        // 6. Cancelled order (excluded)
        makeOrder('ORD-CANCELLED', {
          status: 'cancelled',
          paymentMethod: 'cod',
          paymentStatus: 'pending',
          artisanSubtotalInPaise: 2000000,
          lineItems: [
            {
              productId: 'prod-1',
              quantity: 5,
              snapshotPriceInPaise: 400000,
              snapshotTitle: 'Low Stock Saree',
              snapshotImageUrl: null,
            },
          ],
        }),
        // 7. Refunded online order (excluded)
        makeOrder('ORD-REFUNDED', {
          status: 'refunded',
          paymentMethod: 'razorpay',
          paymentStatus: 'refunded',
          artisanSubtotalInPaise: 400000,
        }),
      ],
      total: 7,
      page: 1,
      pageSize: 50,
      hasNextPage: false,
    });

    render(<ArtisanAnalyticsPage />);

    // Paid Online Revenue = 800,000 + 400,000 = 1,200,000 paise = ₹12,000
    expect(await screen.findByText('₹12,000')).toBeInTheDocument();
    // COD Order Value = 400,000 paise = ₹4,000
    expect(screen.getByText('₹4,000')).toBeInTheDocument();
    // Gross Active Order Value = 1,200,000 + 400,000 = 1,600,000 paise = ₹16,000 (formatted without ₹ before IndianRupee icon)
    expect(screen.getByText('16,000')).toBeInTheDocument();
    // Units Ordered by Product = 2 (shipped paid) + 1 (delivered paid) + 1 (confirmed COD) = 4 ordered
    expect(screen.getByText(/units ordered by product/i)).toBeInTheDocument();
    expect(screen.getByText('4 ordered')).toBeInTheDocument();
    expect(screen.getByText('2 remaining')).toBeInTheDocument();
  });

  it('caps fetching at 250 orders, shows authoritative total count, and renders partial-data disclosure', async () => {
    vi.spyOn(api, 'getMyProducts').mockResolvedValue([]);
    const getOrdersSpy = vi.spyOn(api, 'getArtisanOrders').mockImplementation(async (_t, params) => {
      const page = params?.page ?? 1;
      const items = Array.from({ length: 50 }, (_, idx) =>
        makeOrder(`ORD-P${page}-${idx}`, {
          status: 'delivered',
          paymentMethod: 'razorpay',
          paymentStatus: 'paid',
          artisanSubtotalInPaise: 100000,
        }),
      );
      return {
        items,
        total: 320,
        page,
        pageSize: 50,
        hasNextPage: true,
      };
    });

    render(<ArtisanAnalyticsPage />);

    // Authoritative total count displayed (320), not 250
    expect(await screen.findByText('320')).toBeInTheDocument();
    expect(getOrdersSpy).toHaveBeenCalledTimes(5);
    expect(
      screen.getByText(/showing analytics from the most recent 250 orders \(out of 320 total\)/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/fetched 250 most recent/i)).toBeInTheDocument();
  });
});
