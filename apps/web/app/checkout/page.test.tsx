import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, act, cleanup, fireEvent } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import userEvent from '@testing-library/user-event';
import React from 'react';
import CheckoutPage from './page';
import * as AuthContextModule from '@/lib/auth/AuthContext';
import { useCartStore } from '@/lib/store/cart';
import { api, ApiClientError } from '@/lib/api/client';
import { PRODUCTS } from '@/lib/data/catalogue';
import { BUYER_SIGN_IN_MESSAGE, NON_BUYER_CART_MESSAGE } from '@/lib/auth/useBuyerCartGuard';

vi.mock('@/components/layout/Header/Header', () => ({
  Header: () => <header data-testid="mock-header" />,
}));

function mockBuyerAuth(overrides?: Partial<AuthContextModule.AuthProfile>, token = 'jwt-buyer-secret') {
  const refreshProfile = vi.fn().mockResolvedValue(null);
  vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
    user: null,
    session: null,
    profile: {
      id: 'u-buyer-1',
      email: 'buyer@craftsure.ai',
      emailVerified: true,
      emailVerifiedAt: '2026-12-10T09:00:00.000Z',
      role: 'buyer',
      displayName: 'Ananya Sharma',
      phone: '+919876543210',
      phoneVerified: false,
      phoneVerifiedAt: null,
      ...overrides,
    },
    artisanProfile: null,
    token,
    isLoading: false,
    profileError: null,
    isAuthenticated: true,
    syncSessionProfile: vi.fn(),
    refreshProfile,
    signInWithGoogle: vi.fn(),
    signOut: vi.fn(),
  });
  return { refreshProfile };
}

async function verifyCheckoutOtpInUi(user: ReturnType<typeof userEvent.setup>, token = 'jwt-buyer-secret') {
  const sendSpy = vi.spyOn(api, 'sendCheckoutOtp').mockResolvedValueOnce({
    challengeId: '00000000-0000-4000-8000-000000000088',
    maskedEmail: 'b***r@craftsure.ai',
    expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
  });
  const verifySpy = vi.spyOn(api, 'verifyCheckoutOtp').mockResolvedValueOnce({
    verified: true,
    checkoutOtpToken: 'checkout-otp-tok-1',
    expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
  });

  await user.click(screen.getByRole('button', { name: /send checkout otp/i }));
  expect(sendSpy).toHaveBeenCalledWith(token);

  const otpInput = await screen.findByLabelText(/6-digit checkout otp/i);
  await user.type(otpInput, '123456');
  await user.click(screen.getByRole('button', { name: /verify checkout otp/i }));
  expect(verifySpy).toHaveBeenCalledWith(
    { challengeId: '00000000-0000-4000-8000-000000000088', otp: '123456' },
    token,
  );
  await screen.findByText(/checkout otp verified/i);
  return { sendSpy, verifySpy };
}

describe('CheckoutPage Email OTP & Payment Security (apps/web/app/checkout/page)', () => {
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
    vi.useRealTimers();
    cleanup();
    vi.restoreAllMocks();
    act(() => {
      useCartStore.setState({ items: [] });
    });
  });

  it('blocks guest users, non-buyer roles, and empty cart from checking out', () => {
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

    const { unmount } = render(<CheckoutPage />);
    expect(screen.getByRole('alert')).toHaveTextContent(BUYER_SIGN_IN_MESSAGE);
    expect(screen.getByRole('link', { name: /sign in as buyer/i })).toHaveAttribute(
      'href',
      expect.stringContaining('/auth/sign-in?returnUrl=%2Fcheckout'),
    );
    expect(
      screen.queryByRole('button', { name: /pay with razorpay|place cash on delivery order/i }),
    ).not.toBeInTheDocument();
    unmount();

    mockBuyerAuth({ role: 'artisan' }, 'jwt-artisan');
    const { unmount: unmountArtisan } = render(<CheckoutPage />);
    expect(screen.getByRole('alert')).toHaveTextContent(NON_BUYER_CART_MESSAGE);
    expect(
      screen.queryByRole('button', { name: /pay with razorpay|place cash on delivery order/i }),
    ).not.toBeInTheDocument();
    unmountArtisan();

    mockBuyerAuth();
    act(() => {
      useCartStore.setState({ items: [] });
    });
    render(<CheckoutPage />);
    expect(screen.getByText(/your cart is empty/i)).toBeInTheDocument();
  });

  it('blocks checkout OTP and order placement when buyer account email is unverified, and displays verified email read-only when verified', async () => {
    mockBuyerAuth({ emailVerified: false }, 'jwt-unverified');

    const { rerender } = render(<CheckoutPage />);

    expect(screen.queryByRole('button', { name: /send checkout otp/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /pay with razorpay/i })).toBeDisabled();
    expect(
      screen.getByText(/your account email must be verified before you can receive a checkout otp/i),
    ).toBeInTheDocument();

    mockBuyerAuth({ emailVerified: true }, 'jwt-verified');
    rerender(<CheckoutPage />);

    const emailInput = screen.getByLabelText(/verified account email/i) as HTMLInputElement;
    expect(emailInput.value).toBe('buyer@craftsure.ai');
    expect(emailInput).toHaveAttribute('readonly');
    expect(emailInput).toBeDisabled();
    expect(screen.getByRole('button', { name: /send checkout otp/i })).toBeEnabled();
  });

  it('enforces 6-digit validation, 60s cooldown, server expiry, duplicate prevention, and 503/429/invalid errors on checkout OTP', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-10T10:00:00.000Z'));
    mockBuyerAuth();

    let resolveFirstSend!: (val: {
      challengeId: string;
      maskedEmail: string;
      expiresAt: string;
    }) => void;
    const sendSpy = vi.spyOn(api, 'sendCheckoutOtp').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirstSend = resolve;
        }),
    );

    render(<CheckoutPage />);

    const sendBtn = screen.getByRole('button', { name: /send checkout otp/i });
    fireEvent.click(sendBtn);
    fireEvent.click(sendBtn);
    expect(sendSpy).toHaveBeenCalledTimes(1);
    expect(sendSpy).toHaveBeenCalledWith('jwt-buyer-secret');

    await act(async () => {
      resolveFirstSend({
        challengeId: 'chal-chk-1',
        maskedEmail: 'b***r@craftsure.ai',
        expiresAt: '2026-12-10T10:02:00.000Z',
      });
    });

    expect(screen.getByText('b***r@craftsure.ai')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /resend checkout otp in 60s/i })).toBeDisabled();
    const verifyBtn = screen.getByRole('button', { name: /verify checkout otp/i });
    expect(verifyBtn).toBeDisabled();

    // Invalid OTP
    vi.spyOn(api, 'verifyCheckoutOtp').mockRejectedValueOnce(
      new ApiClientError(400, 'Invalid or expired verification code.', 'OTP_INVALID'),
    );
    fireEvent.change(screen.getByLabelText(/6-digit checkout otp/i), {
      target: { value: '000000' },
    });
    expect(verifyBtn).toBeEnabled();
    await act(async () => {
      fireEvent.click(verifyBtn);
    });
    expect(screen.getByRole('alert')).toHaveTextContent(/invalid or expired verification code/i);

    // Advance 60s -> cooldown ends; advance past 2m -> challenge expires
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByRole('button', { name: /resend checkout otp/i })).toBeEnabled();

    await act(async () => {
      vi.advanceTimersByTime(61_000);
    });
    expect(screen.getByText(/checkout verification code has expired/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /verify checkout otp/i })).toBeDisabled();

    // 503 Email provider unconfigured & 429 rate limit
    vi.spyOn(api, 'sendCheckoutOtp').mockRejectedValueOnce(
      new ApiClientError(503, 'Email unavailable', 'EMAIL_PROVIDER_NOT_CONFIGURED'),
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /resend checkout otp/i }));
    });
    expect(
      screen.getByText(/email verification service is currently unavailable/i),
    ).toBeInTheDocument();

    vi.spyOn(api, 'sendCheckoutOtp').mockRejectedValueOnce(
      new ApiClientError(429, 'Too many verification code requests.', 'OTP_RATE_LIMITED'),
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /resend checkout otp/i }));
    });
    expect(screen.getByText(/too many verification code requests/i)).toBeInTheDocument();
  });

  it('passes OTP fields to COD createOrder, clears OTP state immediately, and clears cart only on success', async () => {
    const user = userEvent.setup();
    mockBuyerAuth({}, 'jwt-buyer-cod');

    const { unmount } = render(<CheckoutPage />);
    await verifyCheckoutOtpInUi(user, 'jwt-buyer-cod');
    await user.click(screen.getByLabelText(/cash on delivery/i));

    // 1. Failed COD order creation preserves cart and consumes/clears OTP so retry is blocked until fresh OTP
    const createOrderSpy = vi
      .spyOn(api, 'createOrder')
      .mockRejectedValueOnce(new ApiClientError(400, 'Insufficient stock', 'INSUFFICIENT_STOCK'));

    const codBtn = screen.getByRole('button', { name: /place cash on delivery order/i });
    await user.click(codBtn);

    expect(createOrderSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        buyerPhone: '+919876543210',
        paymentMethod: 'cod',
        checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000088',
        checkoutOtpToken: 'checkout-otp-tok-1',
      }),
      'jwt-buyer-cod',
    );
    expect(await screen.findByText(/insufficient stock/i)).toBeInTheDocument();
    expect(useCartStore.getState().items).toHaveLength(1);
    expect(codBtn).toBeDisabled();
    unmount();

    // 2. Fresh checkout session with fresh OTP succeeds COD and clears cart
    render(<CheckoutPage />);
    await verifyCheckoutOtpInUi(user, 'jwt-buyer-cod');
    await user.click(screen.getByLabelText(/cash on delivery/i));

    createOrderSpy.mockResolvedValueOnce({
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

    await user.click(screen.getByRole('button', { name: /place cash on delivery order/i }));
    expect(await screen.findByText(/order confirmed!/i)).toBeInTheDocument();
    expect(useCartStore.getState().items).toHaveLength(0);
  });

  it('passes OTP fields to Razorpay createPaymentOrder, clears OTP on attempt, and preserves cart on script/dismiss/failed/verify failures', async () => {
    const user = userEvent.setup();
    mockBuyerAuth();

    // 1. Script load failure preserves cart and clears OTP
    const createPaymentSpy = vi.spyOn(api, 'createPaymentOrder').mockResolvedValue({
      orderId: 'CS-UP-2026-111111',
      razorpayOrderId: 'order_rzp_111',
      amountInPaise: 285000,
      currency: 'INR',
      keyId: 'rzp_test_key',
      buyerName: 'Ananya Sharma',
      buyerEmail: 'buyer@craftsure.ai',
      buyerPhone: '+919876543210',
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

    const { unmount } = render(<CheckoutPage />);
    await verifyCheckoutOtpInUi(user);
    const payBtn = screen.getByRole('button', { name: /pay with razorpay/i });
    await user.click(payBtn);

    expect(
      await screen.findByText(/unable to load razorpay payment checkout/i),
    ).toBeInTheDocument();
    expect(createPaymentSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        buyerPhone: '+919876543210',
        checkoutOtpChallengeId: '00000000-0000-4000-8000-000000000088',
        checkoutOtpToken: 'checkout-otp-tok-1',
      }),
      'jwt-buyer-secret',
    );
    expect(useCartStore.getState().items).toHaveLength(1);
    expect(payBtn).toBeDisabled();
    unmount();

    // 2. Modal dismissal, payment.failed, verifyPayment error preserve cart; verifyPayment success clears cart
    let capturedOptions: Record<string, unknown> = {};
    let failedHandler: ((res: unknown) => void) | undefined;
    window.Razorpay = class MockRazorpay {
      constructor(options: Record<string, unknown>) {
        capturedOptions = options;
      }
      open() {}
      on(event: string, handler: (res: unknown) => void) {
        if (event === 'payment.failed') {
          failedHandler = handler;
        }
      }
    };

    const { unmount: unmountRzp } = render(<CheckoutPage />);
    await verifyCheckoutOtpInUi(user);
    await user.click(screen.getByRole('button', { name: /pay with razorpay/i }));
    await waitFor(() => expect(capturedOptions.order_id).toBe('order_rzp_111'));

    // Dismissal
    act(() => {
      (capturedOptions.modal as { ondismiss: () => void }).ondismiss();
    });
    expect(await screen.findByText(/payment checkout was dismissed/i)).toBeInTheDocument();
    expect(useCartStore.getState().items).toHaveLength(1);
    expect(screen.getByRole('button', { name: /pay with razorpay/i })).toBeDisabled();
    unmountRzp();

    // payment.failed
    const { unmount: unmountFail } = render(<CheckoutPage />);
    await verifyCheckoutOtpInUi(user);
    await user.click(screen.getByRole('button', { name: /pay with razorpay/i }));
    await waitFor(() => expect(failedHandler).toBeDefined());
    act(() => {
      failedHandler?.({});
    });
    expect(await screen.findByText(/payment failed or was declined/i)).toBeInTheDocument();
    expect(useCartStore.getState().items).toHaveLength(1);
    unmountFail();

    // verifyPayment failure -> preserves cart, then verifyPayment success -> clears cart
    const { unmount: unmountVerifyFail } = render(<CheckoutPage />);
    await verifyCheckoutOtpInUi(user);
    const verifyPaySpy = vi
      .spyOn(api, 'verifyPayment')
      .mockRejectedValueOnce(new Error('Invalid payment signature'));
    await user.click(screen.getByRole('button', { name: /pay with razorpay/i }));
    await waitFor(() => expect(capturedOptions.handler).toBeDefined());
    await act(async () => {
      await (
        capturedOptions.handler as (res: {
          razorpay_payment_id: string;
          razorpay_order_id: string;
          razorpay_signature: string;
        }) => Promise<void>
      )({
        razorpay_payment_id: 'pay_1',
        razorpay_order_id: 'order_rzp_111',
        razorpay_signature: 'bad_sig',
      });
    });
    expect(await screen.findByText(/invalid payment signature/i)).toBeInTheDocument();
    expect(useCartStore.getState().items).toHaveLength(1);
    unmountVerifyFail();

    // verifyPayment success -> clears cart
    render(<CheckoutPage />);
    await verifyCheckoutOtpInUi(user);
    verifyPaySpy.mockResolvedValueOnce({
      success: true,
      orderId: 'CS-UP-2026-111111',
      status: 'confirmed',
      paymentStatus: 'paid',
    });
    await user.click(screen.getByRole('button', { name: /pay with razorpay/i }));
    await waitFor(() => expect(capturedOptions.handler).toBeDefined());
    await act(async () => {
      await (
        capturedOptions.handler as (res: {
          razorpay_payment_id: string;
          razorpay_order_id: string;
          razorpay_signature: string;
        }) => Promise<void>
      )({
        razorpay_payment_id: 'pay_ok',
        razorpay_order_id: 'order_rzp_111',
        razorpay_signature: 'good_sig',
      });
    });
    expect(verifyPaySpy).toHaveBeenLastCalledWith(
      {
        orderId: 'CS-UP-2026-111111',
        razorpayOrderId: 'order_rzp_111',
        razorpayPaymentId: 'pay_ok',
        razorpaySignature: 'good_sig',
      },
      'jwt-buyer-secret',
    );
    expect(await screen.findByText(/order confirmed!/i)).toBeInTheDocument();
    expect(useCartStore.getState().items).toHaveLength(0);
  });

  it('produces identical initial markup between SSR (isLoading=false) and client hydration (isLoading=true)', () => {
    const baseAuth = {
      user: null,
      session: null,
      profile: null,
      artisanProfile: null,
      token: null,
      profileError: null,
      isAuthenticated: false,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    };

    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValueOnce({
      ...baseAuth,
      isLoading: false,
    });
    const ssrHtml = renderToString(<CheckoutPage />);

    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValueOnce({
      ...baseAuth,
      isLoading: true,
    });
    const clientInitialHtml = renderToString(<CheckoutPage />);

    expect(ssrHtml).toBe(clientInitialHtml);
    expect(ssrHtml).toContain('Verifying your buyer session...');
  });
});
