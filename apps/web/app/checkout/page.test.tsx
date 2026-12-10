import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, act, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import CheckoutPage from './page';
import * as AuthContextModule from '@/lib/auth/AuthContext';
import { useCartStore } from '@/lib/store/cart';
import { api } from '@/lib/api/client';
import { PRODUCTS } from '@/lib/data/catalogue';
import { BUYER_SIGN_IN_MESSAGE, NON_BUYER_CART_MESSAGE } from '@/lib/auth/useBuyerCartGuard';

vi.mock('@/components/layout/Header/Header', () => ({
  Header: () => <header data-testid="mock-header" />,
}));

describe('CheckoutPage Payment & Auth Security (apps/web/app/checkout/page)', () => {
  const originalCreateElement = document.createElement.bind(document);

  beforeEach(() => {
    vi.restoreAllMocks();
    delete window.Razorpay;
    useCartStore.setState({
      items: [
        {
          product: PRODUCTS[0]!,
          quantity: 1,
        },
      ],
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    act(() => {
      useCartStore.setState({ items: [] });
    });
  });

  it('never reports fake payment success when Razorpay checkout script fails to load', async () => {
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: null,
      session: null,
      profile: {
        id: 'u-buyer-1',
        email: 'buyer@craftsure.ai',
        role: 'buyer',
        displayName: 'Ananya Sharma',
      },
      artisanProfile: null,
      token: 'jwt-buyer-secret',
      isLoading: false,
      profileError: null,
      isAuthenticated: true,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });

    const createPaymentSpy = vi.spyOn(api, 'createPaymentOrder').mockResolvedValueOnce({
      orderId: 'CS-UP-2026-111111',
      razorpayOrderId: 'order_rzp_111',
      amountInPaise: 285000,
      currency: 'INR',
      keyId: 'rzp_test_key',
      buyerName: 'Ananya Sharma',
      buyerEmail: 'ananya.sharma@example.in',
      buyerPhone: '919876543210',
    });

    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = originalCreateElement(tagName);
      if (tagName.toLowerCase() === 'script') {
        setTimeout(() => {
          act(() => {
            el.onerror?.(new Event('error'));
          });
        }, 0);
      }
      return el;
    }) as typeof document.createElement);

    const user = userEvent.setup();
    render(<CheckoutPage />);

    await user.click(screen.getByRole('button', { name: /pay with razorpay/i }));

    expect(
      await screen.findByText(/unable to load razorpay payment checkout/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/order confirmed!/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/pay_test_offline_sandbox/i)).not.toBeInTheDocument();
    expect(createPaymentSpy).toHaveBeenCalledWith(expect.any(Object), 'jwt-buyer-secret');
    expect(useCartStore.getState().items).toHaveLength(1);
  });

  it('passes authenticated buyer JWT during COD order creation', async () => {
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: null,
      session: null,
      profile: {
        id: 'u-buyer-1',
        email: 'buyer@craftsure.ai',
        role: 'buyer',
        displayName: 'Ananya Sharma',
      },
      artisanProfile: null,
      token: 'jwt-buyer-cod',
      isLoading: false,
      profileError: null,
      isAuthenticated: true,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });

    const createOrderSpy = vi.spyOn(api, 'createOrder').mockResolvedValueOnce({
      id: 'CS-UP-2026-222222',
      buyerId: 'u-buyer-1',
      lineItems: [],
      status: 'confirmed',
      shippingAddress: {
        line1: '14, Civil Lines, Near High Court',
        city: 'Prayagraj',
        state: 'Uttar Pradesh',
        pincode: '211001',
        country: 'India',
      },
      totalInPaise: 285000,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const user = userEvent.setup();
    render(<CheckoutPage />);

    await user.click(screen.getByLabelText(/cash on delivery/i));
    await user.click(screen.getByRole('button', { name: /place cash on delivery order/i }));

    await waitFor(() => {
      expect(createOrderSpy).toHaveBeenCalledWith(expect.any(Object), 'jwt-buyer-cod');
    });
    expect(await screen.findByText(/order confirmed!/i)).toBeInTheDocument();
  });

  it('blocks guest users with a sign-in prompt and hides checkout submission', () => {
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

    render(<CheckoutPage />);
    expect(screen.getByRole('alert')).toHaveTextContent(BUYER_SIGN_IN_MESSAGE);
    expect(screen.getByRole('link', { name: /sign in as buyer/i })).toHaveAttribute(
      'href',
      expect.stringContaining('/auth/sign-in?returnUrl=%2Fcheckout'),
    );
    expect(
      screen.queryByRole('button', { name: /pay with razorpay|place cash on delivery order/i }),
    ).not.toBeInTheDocument();
  });

  it('blocks non-buyer roles (artisan) from checking out', () => {
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: null,
      session: null,
      profile: {
        id: 'u-art-1',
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

    render(<CheckoutPage />);
    expect(screen.getByRole('alert')).toHaveTextContent(NON_BUYER_CART_MESSAGE);
    expect(
      screen.queryByRole('button', { name: /pay with razorpay|place cash on delivery order/i }),
    ).not.toBeInTheDocument();
  });
});
