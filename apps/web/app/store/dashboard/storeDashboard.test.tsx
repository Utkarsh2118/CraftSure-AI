import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { api, type StoreMembershipSummary, type StoreOrderSummary } from '@/lib/api/client';
import { StoreStudioProvider } from '@/components/dashboard/StoreShell';
import StoreOverviewPage from './page';
import StoreInventoryPage from './inventory/page';
import StoreOrdersPage from './orders/page';
import StoreMembersPage from './members/page';
import StoreSettingsPage from './settings/page';

vi.mock('next/navigation', () => ({
  usePathname: () => '/store/dashboard',
  useRouter: () => ({ replace: vi.fn() }),
}));

vi.mock('@/lib/auth/AuthContext', () => ({
  useAuth: () => ({
    token: 'jwt-store-token',
    user: { id: 'user-1', email: 'owner@store.in' },
    profile: { id: 'user-1', email: 'owner@store.in', role: 'buyer', displayName: 'Store Owner' },
    isLoading: false,
    profileError: null,
    refreshProfile: vi.fn(),
    signOut: vi.fn(),
  }),
}));

const OWNER_STORE: StoreMembershipSummary = {
  storeId: '11111111-1111-4111-8111-111111111111',
  slug: 'kashi-silks',
  name: 'Kashi Silks Collective',
  description: 'Heritage silk store',
  locationCity: 'Varanasi',
  locationState: 'Uttar Pradesh',
  status: 'approved',
  memberRole: 'owner',
  memberStatus: 'active',
  acceptedAt: '2026-01-01T00:00:00.000Z',
};

const STAFF_STORE: StoreMembershipSummary = {
  ...OWNER_STORE,
  memberRole: 'staff',
};

function renderWithStore(store: StoreMembershipSummary, ui: React.ReactNode) {
  return render(
    <StoreStudioProvider
      stores={[store]}
      activeStore={store}
      setActiveStoreId={vi.fn()}
      refreshStores={vi.fn().mockResolvedValue(undefined)}
    >
      {ui}
    </StoreStudioProvider>,
  );
}

describe('Store Admin Dashboard Modules', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('Overview displays real API counts without fabricated analytics', async () => {
    vi.spyOn(api, 'getStoreProducts').mockResolvedValueOnce([]);
    vi.spyOn(api, 'getStoreListings').mockResolvedValueOnce([
      {
        id: 'list-1',
        storeId: OWNER_STORE.storeId,
        productId: 'prod-1',
        authorizationId: null,
        listingStatus: 'active',
        storePriceInPaise: 150000,
        stockCount: 8,
        sku: null,
        isFeatured: false,
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
    vi.spyOn(api, 'getStoreOrders').mockResolvedValueOnce([]);

    renderWithStore(OWNER_STORE, <StoreOverviewPage />);

    await waitFor(() => {
      expect(screen.getByText('Kashi Silks Collective')).toBeInTheDocument();
    });
    expect(screen.getByText('8')).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent(
      /advanced settlement and traffic charts are deferred/i,
    );
  });

  it('Inventory generates idempotency key and blocks negative resulting stock', async () => {
    vi.spyOn(api, 'getStoreListings').mockResolvedValue([
      {
        id: 'list-1',
        storeId: OWNER_STORE.storeId,
        productId: 'prod-1',
        authorizationId: null,
        listingStatus: 'active',
        storePriceInPaise: 150000,
        stockCount: 3,
        sku: null,
        isFeatured: false,
        productTitle: 'Banarasi Stole',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
    const adjustSpy = vi.spyOn(api, 'adjustStoreInventory').mockResolvedValueOnce({
      listing: {
        id: 'list-1',
        storeId: OWNER_STORE.storeId,
        productId: 'prod-1',
        authorizationId: null,
        listingStatus: 'active',
        storePriceInPaise: 150000,
        stockCount: 8,
        sku: null,
        isFeatured: false,
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      ledger: {
        id: 'led-1',
        delta: 5,
        previousStock: 3,
        newStock: 8,
        reason: 'restock',
        idempotencyKey: 'inv-12345678',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    });

    renderWithStore(OWNER_STORE, <StoreInventoryPage />);

    await waitFor(() => {
      expect(screen.getByText('Adjust Listing Stock')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Quantity Delta (+/-)'), { target: { value: '-10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply Stock Adjustment' }));
    expect(await screen.findByText(/resulting stock cannot become negative/i)).toBeInTheDocument();
    expect(adjustSpy).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Quantity Delta (+/-)'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply Stock Adjustment' }));
    await waitFor(() => expect(adjustSpy).toHaveBeenCalledTimes(1));
    expect(adjustSpy.mock.calls[0]![2].idempotencyKey).toMatch(/^inv-/);
  });

  it('Orders separates Paid Online Revenue from COD Order Value and triggers fulfillment', async () => {
    const orders: StoreOrderSummary[] = [
      {
        id: 'CS-UP-2026-0001',
        orderStatus: 'confirmed',
        paymentMethod: 'upi',
        paymentStatus: 'paid',
        shippingDestination: {
          recipientName: 'Ananya',
          city: 'Lucknow',
          state: 'Uttar Pradesh',
          pincode: '226001',
          country: 'India',
        },
        storeSubtotalInPaise: 200000,
        isMultiStoreOrder: false,
        lineItems: [
          {
            id: 'item-1',
            productId: 'prod-1',
            storeProductId: 'list-1',
            quantity: 1,
            snapshotPriceInPaise: 200000,
            snapshotLineSubtotalInPaise: 200000,
            snapshotTitle: 'Chikankari Kurta',
            snapshotImageUrl: null,
            snapshotOwnerType: 'store',
            fulfillmentStatus: 'confirmed',
          },
        ],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'CS-UP-2026-0002',
        orderStatus: 'confirmed',
        paymentMethod: 'cod',
        paymentStatus: 'pending',
        shippingDestination: {
          recipientName: 'Rohan',
          city: 'Varanasi',
          state: 'Uttar Pradesh',
          pincode: '221001',
          country: 'India',
        },
        storeSubtotalInPaise: 150000,
        isMultiStoreOrder: true,
        lineItems: [
          {
            id: 'item-2',
            productId: 'prod-2',
            storeProductId: 'list-2',
            quantity: 1,
            snapshotPriceInPaise: 150000,
            snapshotLineSubtotalInPaise: 150000,
            snapshotTitle: 'Silk Stole',
            snapshotImageUrl: null,
            snapshotOwnerType: 'artisan',
            fulfillmentStatus: 'confirmed',
          },
        ],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    vi.spyOn(api, 'getStoreOrders').mockResolvedValue(orders);
    const fulfillSpy = vi.spyOn(api, 'fulfillStoreOrder').mockResolvedValueOnce([]);

    renderWithStore(OWNER_STORE, <StoreOrdersPage />);

    await waitFor(() => {
      expect(screen.getByText('Paid Online Revenue')).toBeInTheDocument();
    });
    expect(screen.getByText('₹2,000')).toBeInTheDocument();
    expect(screen.getByText('₹1,500')).toBeInTheDocument();
    expect(screen.getByText(/Multi-store order/i)).toBeInTheDocument();

    const shipButtons = screen.getAllByRole('button', { name: 'Mark Store Items Shipped' });
    fireEvent.click(shipButtons[0]!);
    await waitFor(() =>
      expect(fulfillSpy).toHaveBeenCalledWith(OWNER_STORE.storeId, 'CS-UP-2026-0001', 'jwt-store-token'),
    );
  });

  it('Members and Settings restrict access for staff role', () => {
    const { unmount } = renderWithStore(STAFF_STORE, <StoreMembersPage />);
    expect(screen.getByText('Member Directory Restricted')).toBeInTheDocument();
    unmount();

    renderWithStore(STAFF_STORE, <StoreSettingsPage />);
    expect(screen.getByText('Settings Restricted')).toBeInTheDocument();
  });
});
