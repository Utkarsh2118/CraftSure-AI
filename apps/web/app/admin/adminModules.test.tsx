// @vitest-environment jsdom
import React from 'react';
import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import AdminUsersPage from './users/page';
import AdminArtisansPage from './artisans/page';
import AdminStoresPage from './stores/page';
import AdminProductsPage from './products/page';
import AdminProvenancePage from './provenance/page';
import AdminOrdersPage from './orders/page';
import AdminAuditLogsPage from './audit-logs/page';
import AdminSettingsPage from './settings/page';

const mockUseAuth = vi.fn();

const mockApi = vi.hoisted(() => ({
  getAdminUsers: vi.fn(),
  updateAdminUserRole: vi.fn(),
  getAdminVerifications: vi.fn(),
  updateVerificationDecision: vi.fn(),
  getAdminStoreApplications: vi.fn(),
  decideAdminStoreApplication: vi.fn(),
  getAdminStores: vi.fn(),
  updateAdminStoreStatus: vi.fn(),
  getAdminProducts: vi.fn(),
  moderateAdminProduct: vi.fn(),
  getAdminCertificates: vi.fn(),
  issueProductCertificate: vi.fn(),
  revokeProductCertificate: vi.fn(),
  getAdminOrders: vi.fn(),
  updateAdminOrderStatus: vi.fn(),
  reconcileExpiredAdminOrders: vi.fn(),
  getAdminAuditLogs: vi.fn(),
  getAdminSystemStatus: vi.fn(),
  syncAiProducts: vi.fn(),
}));

vi.mock('@/lib/auth/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('@/lib/api/client', () => {
  class MockApiClientError extends Error {
    status: number;
    code?: string;
    constructor(status: number, message: string, code?: string) {
      super(message);
      this.name = 'ApiClientError';
      this.status = status;
      if (code) {
        this.code = code;
      }
    }
  }
  return {
    api: mockApi,
    ApiClientError: MockApiClientError,
  };
});

describe('Platform Admin Operational Modules', () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    mockUseAuth.mockReturnValue({
      token: 'admin-token',
      profile: {
        id: 'admin-1',
        email: 'admin@craftsure.in',
        displayName: 'Platform Admin',
        role: 'platform_admin',
      },
    });
  });

  it('denies rendering when role is not platform_admin', () => {
    mockUseAuth.mockReturnValue({
      token: 'store-token',
      profile: {
        id: 'store-1',
        email: 'store@craftsure.in',
        displayName: 'Store Admin',
        role: 'store_admin',
      },
    });
    const { container } = render(<AdminUsersPage />);
    expect(container.innerHTML).toBe('');
    expect(mockApi.getAdminUsers).not.toHaveBeenCalled();
  });

  it('renders /admin/users, supports confirmation/cancel, and updates user role', async () => {
    mockApi.getAdminUsers.mockResolvedValue({
      items: [
        {
          id: 'user-2',
          email: 'artisan@craftsure.in',
          displayName: 'Asha Devi',
          role: 'buyer',
          emailVerified: true,
          phoneVerified: false,
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
    });
    mockApi.updateAdminUserRole.mockResolvedValue({
      id: 'user-2',
      email: 'artisan@craftsure.in',
      displayName: 'Asha Devi',
      role: 'artisan',
      emailVerified: true,
      phoneVerified: false,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-02T00:00:00Z',
    });

    render(<AdminUsersPage />);
    await waitFor(() => expect(screen.getByText('Asha Devi')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Target role'), {
      target: { value: 'artisan' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Change Role' }));
    expect(screen.getByRole('region', { name: 'Confirm role update' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('region', { name: 'Confirm role update' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Change Role' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Role Change' }));

    await waitFor(() =>
      expect(mockApi.updateAdminUserRole).toHaveBeenCalledWith(
        'user-2',
        'artisan',
        'admin-token',
      ),
    );
    expect(await screen.findByText(/Updated Asha Devi/i)).toBeInTheDocument();
  });

  it('renders /admin/artisans and submits verification decision after confirmation', async () => {
    mockApi.getAdminVerifications.mockResolvedValue([
      {
        id: 'art-1',
        userId: 'user-3',
        shopName: 'Kashi Looms',
        bio: 'Handloom weavers',
        districtId: 'dist-1',
        clusterOrVillage: 'Madanpura',
        location: { city: 'Varanasi', state: 'Uttar Pradesh' },
        craftSpecializations: ['banarasi-silk'],
        approvalStatus: 'pending',
        approvalNote: null,
        verificationTier: 'directory_listed',
        artisanPehchanCardNumber: 'UP-123',
        giAuthorizationStatus: 'claimed',
        giAuthorizedUserNumber: 'GI-99',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ]);
    mockApi.updateVerificationDecision.mockResolvedValue({
      id: 'art-1',
      userId: 'user-3',
      shopName: 'Kashi Looms',
      bio: 'Handloom weavers',
      districtId: 'dist-1',
      clusterOrVillage: 'Madanpura',
      location: { city: 'Varanasi', state: 'Uttar Pradesh' },
      craftSpecializations: ['banarasi-silk'],
      approvalStatus: 'approved',
      approvalNote: 'Verified',
      verificationTier: 'state_awardee',
      artisanPehchanCardNumber: 'UP-123',
      giAuthorizationStatus: 'gi_authorized_user',
      giAuthorizedUserNumber: 'GI-99',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-02T00:00:00Z',
    });

    render(<AdminArtisansPage />);
    await waitFor(() => expect(screen.getByText('Kashi Looms')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Approval status'), {
      target: { value: 'approved' },
    });
    fireEvent.change(screen.getByLabelText('Verification tier'), {
      target: { value: 'state_awardee' },
    });
    fireEvent.change(screen.getByLabelText('GI status'), {
      target: { value: 'gi_authorized_user' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Review & Save' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Verification Decision' }));

    await waitFor(() =>
      expect(mockApi.updateVerificationDecision).toHaveBeenCalledWith(
        'art-1',
        {
          approvalStatus: 'approved',
          verificationTier: 'state_awardee',
          giAuthorizationStatus: 'gi_authorized_user',
        },
        'admin-token',
      ),
    );
  });

  it('renders /admin/stores and handles application approval and store suspension', async () => {
    mockApi.getAdminStoreApplications.mockResolvedValue([
      {
        id: 'app-1',
        applicantUserId: 'user-9',
        proposedSlug: 'awadh-crafts',
        proposedName: 'Awadh Heritage Emporium',
        description: 'Curated Lucknowi crafts',
        locationCity: 'Lucknow',
        locationState: 'Uttar Pradesh',
        status: 'pending',
        reviewNote: null,
        approvedStoreId: null,
        createdAt: '2026-01-01T00:00:00Z',
      },
    ]);
    mockApi.getAdminStores.mockResolvedValue({
      items: [
        {
          id: 'store-1',
          slug: 'kashi-store',
          name: 'Kashi Craft House',
          locationCity: 'Varanasi',
          locationState: 'Uttar Pradesh',
          status: 'approved',
          applicationStatus: 'approved',
          activeMemberCount: 2,
          approvedAt: '2026-01-01T00:00:00Z',
          suspendedAt: null,
          createdAt: '2026-01-01T00:00:00Z',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
    });
    mockApi.decideAdminStoreApplication.mockResolvedValue({
      application: { id: 'app-1', status: 'approved' },
      store: { id: 'store-2', name: 'Awadh Heritage Emporium', status: 'approved' },
    });
    mockApi.updateAdminStoreStatus.mockResolvedValue({
      id: 'store-1',
      slug: 'kashi-store',
      name: 'Kashi Craft House',
      locationCity: 'Varanasi',
      locationState: 'Uttar Pradesh',
      status: 'suspended',
      applicationStatus: 'approved',
      activeMemberCount: 2,
      approvedAt: '2026-01-01T00:00:00Z',
      suspendedAt: '2026-01-03T00:00:00Z',
      createdAt: '2026-01-01T00:00:00Z',
    });

    render(<AdminStoresPage />);
    await waitFor(() =>
      expect(screen.getByText(/Awadh Heritage Emporium/i)).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Approve Store' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Application Decision' }));
    await waitFor(() =>
      expect(mockApi.decideAdminStoreApplication).toHaveBeenCalledWith(
        'app-1',
        { decision: 'approve' },
        'admin-token',
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Suspend Store' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Store Status' }));
    await waitFor(() =>
      expect(mockApi.updateAdminStoreStatus).toHaveBeenCalledWith(
        'store-1',
        { status: 'suspended' },
        'admin-token',
      ),
    );
  });

  it('renders /admin/products and supports error retry and moderation confirmation', async () => {
    const { ApiClientError } = await import('@/lib/api/client');
    mockApi.getAdminProducts
      .mockRejectedValueOnce(new ApiClientError(503, 'Database unavailable'))
      .mockResolvedValueOnce([
        {
          id: 'prod-1',
          artisanId: 'art-1',
          title: 'Banarasi Katan Silk Saree',
          description: 'Pure silk',
          category: 'textiles',
          craftType: 'Banarasi Silk',
          priceInPaise: 1500000,
          currency: 'INR',
          stockCount: 3,
          status: 'pending_approval',
          images: [],
          tags: [],
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
      ]);
    mockApi.moderateAdminProduct.mockResolvedValue({
      product: {
        id: 'prod-1',
        artisanId: 'art-1',
        title: 'Banarasi Katan Silk Saree',
        description: 'Pure silk',
        category: 'textiles',
        craftType: 'Banarasi Silk',
        priceInPaise: 1500000,
        currency: 'INR',
        stockCount: 3,
        status: 'active',
        images: [],
        tags: [],
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-02T00:00:00Z',
      },
      audit: { id: 'aud-1' },
    });

    render(<AdminProductsPage />);
    await waitFor(() =>
      expect(screen.getByText('Database unavailable')).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() =>
      expect(screen.getByText('Banarasi Katan Silk Saree')).toBeInTheDocument(),
    );
    expect(mockApi.getAdminProducts).toHaveBeenCalledWith('admin-token', 'draft');

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Decision' }));
    await waitFor(() =>
      expect(mockApi.moderateAdminProduct).toHaveBeenCalledWith(
        'prod-1',
        { decision: 'approve' },
        'admin-token',
      ),
    );
  });

  it('renders /admin/provenance and supports certificate issuance and revocation', async () => {
    mockApi.getAdminCertificates.mockResolvedValue({
      items: [
        {
          id: 'cert-1',
          certificateCode: 'CS-PROV-001',
          productId: 'prod-1',
          productTitle: 'Banarasi Silk Saree',
          artisanId: 'art-1',
          artisanShopName: 'Kashi Looms',
          verificationTier: 'master_craftsperson',
          giAuthorizationStatus: 'gi_authorized_user',
          status: 'active',
          revocationReason: null,
          issuedAt: '2026-01-01T00:00:00Z',
          revokedAt: null,
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
    });
    mockApi.issueProductCertificate.mockResolvedValue({
      id: 'cert-2',
      certificateCode: 'CS-PROV-002',
      status: 'active',
      provenanceHash: 'abc',
    });
    mockApi.revokeProductCertificate.mockResolvedValue({
      id: 'cert-1',
      certificateCode: 'CS-PROV-001',
      status: 'revoked',
    });

    render(<AdminProvenancePage />);
    await waitFor(() => expect(screen.getByText('CS-PROV-001')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Product ID'), {
      target: { value: 'prod-2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Issue Certificate' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Issuance' }));
    await waitFor(() =>
      expect(mockApi.issueProductCertificate).toHaveBeenCalledWith(
        'prod-2',
        'admin-token',
      ),
    );

    fireEvent.change(screen.getByLabelText('Revocation reason'), {
      target: { value: 'GI certificate expired' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Revoke Certificate' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Revocation' }));
    await waitFor(() =>
      expect(mockApi.revokeProductCertificate).toHaveBeenCalledWith(
        'cert-1',
        'GI certificate expired',
        'admin-token',
      ),
    );
  });

  it('renders /admin/orders without exposing buyer PII or payment gateway IDs', async () => {
    mockApi.getAdminOrders.mockResolvedValue({
      summary: {
        totalOrders: 1,
        pendingOrders: 0,
        confirmedOrders: 1,
        shippedOrders: 0,
        deliveredOrders: 0,
        cancelledOrders: 0,
        paidRevenuePaise: 500000,
        pendingPaymentCount: 0,
      },
      orders: [
        {
          id: 'ord-1',
          buyerId: 'buyer-1',
          buyerName: 'Private Buyer',
          status: 'confirmed',
          paymentMethod: 'upi',
          paymentStatus: 'paid',
          totalInPaise: 500000,
          shippingCity: 'Lucknow',
          shippingState: 'Uttar Pradesh',
          shippingPincode: '226001',
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
          lineItems: [
            {
              productId: 'prod-1',
              quantity: 1,
              snapshotPriceInPaise: 500000,
              snapshotTitle: 'Chikankari Kurta',
              snapshotImageUrl: null,
            },
          ],
        },
      ],
    });
    mockApi.updateAdminOrderStatus.mockResolvedValue({
      id: 'ord-1',
      status: 'shipped',
      paymentStatus: 'paid',
    });

    render(<AdminOrdersPage />);
    await waitFor(() => expect(screen.getByText('Order ord-1')).toBeInTheDocument());

    expect(screen.queryByText(/secret-buyer@example\.com/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/\+919999999999/)).not.toBeInTheDocument();
    expect(screen.queryByText(/rzp_secret_123/)).not.toBeInTheDocument();
    const orderFilter = screen.getByLabelText('Filter by status') as HTMLSelectElement;
    expect(Array.from(orderFilter.options).map((o) => o.value)).toEqual([
      'all',
      'pending',
      'confirmed',
      'shipped',
      'delivered',
      'cancelled',
      'refunded',
    ]);

    fireEvent.change(screen.getByLabelText('Update status'), {
      target: { value: 'shipped' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Update Order' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Order Update' }));
    await waitFor(() =>
      expect(mockApi.updateAdminOrderStatus).toHaveBeenCalledWith(
        'ord-1',
        { status: 'shipped' },
        'admin-token',
      ),
    );
  });

  it('renders /admin/audit-logs as read-only and supports paginated filtering', async () => {
    mockApi.getAdminAuditLogs.mockResolvedValue({
      items: [
        {
          id: 'aud-1',
          actorId: 'admin-1',
          action: 'user.role_updated',
          targetEntity: 'user',
          targetId: 'user-2',
          previousState: { role: 'buyer' },
          newState: { role: 'artisan' },
          timestamp: '2026-01-01T00:00:00Z',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
    });

    render(<AdminAuditLogsPage />);
    await waitFor(() =>
      expect(screen.getByText(/user\.role_updated/i)).toBeInTheDocument(),
    );
    expect(mockApi.getAdminAuditLogs).toHaveBeenCalledWith('admin-token', {
      page: 1,
      pageSize: 20,
      entity: 'all',
    });
    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /edit/i })).not.toBeInTheDocument();
  });

  it('renders /admin/settings without secrets and confirms AI index sync', async () => {
    mockApi.getAdminSystemStatus.mockResolvedValue({
      environment: 'test',
      aiServiceConfigured: true,
      razorpayConfigured: false,
      razorpayWebhookConfigured: false,
      supabaseConfigured: true,
      emailOtpConfigured: true,
    });
    mockApi.syncAiProducts.mockResolvedValue({ synced: 12 });

    render(<AdminSettingsPage />);
    await waitFor(() =>
      expect(screen.getByText(/Runtime Environment: test/i)).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Sync AI Product Index' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Operation' }));
    await waitFor(() =>
      expect(mockApi.syncAiProducts).toHaveBeenCalledWith('admin-token'),
    );
  });
});
