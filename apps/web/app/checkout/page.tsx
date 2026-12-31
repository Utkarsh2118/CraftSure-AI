'use client';

import { useState, useEffect, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ShieldCheck, CheckCircle2, ArrowRight, AlertCircle } from 'lucide-react';
import { Header } from '@/components/layout/Header/Header';
import { Button, ErrorMessage, Input } from '@/components/ui';
import { useCartStore } from '@/lib/store/cart';
import { useAuth } from '@/lib/auth/AuthContext';
import { BUYER_SIGN_IN_MESSAGE, NON_BUYER_CART_MESSAGE } from '@/lib/auth/useBuyerCartGuard';
import { formatPaise } from '@/lib/utils/currency';
import { api, ApiClientError } from '@/lib/api/client';
import styles from './page.module.css';

const CHECKOUT_RESEND_COOLDOWN_SECONDS = 60;

function mapCheckoutOtpError(err: unknown): { message: string; code?: string } {
  if (err instanceof ApiClientError) {
    if (err.code === 'EMAIL_PROVIDER_NOT_CONFIGURED' || err.status === 503) {
      return {
        code: err.code,
        message: 'Email verification service is currently unavailable. Please try again later.',
      };
    }
    return { code: err.code, message: err.message };
  }
  if (err instanceof Error && err.message) {
    return { message: err.message };
  }
  return { message: 'Unable to complete checkout verification. Please try again.' };
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, handler: (res: unknown) => void) => void;
    };
  }
}

function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') {
      resolve(false);
      return;
    }
    if (window.Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export default function CheckoutPage() {
  const { token, isAuthenticated, isLoading, profile } = useAuth();
  const hasMounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const items = useCartStore((state) => state.items);
  const subtotalPaise = useCartStore((state) => state.subtotalPaise());
  const deliveryPaise = useCartStore((state) => state.deliveryPaise());
  const grandTotalPaise = useCartStore((state) => state.grandTotalPaise());
  const clearCart = useCartStore((state) => state.clearCart);

  // Form State
  const [fullName, setFullName] = useState(profile?.displayName || 'Ananya Sharma');
  const [phone, setPhone] = useState(profile?.phone || '9876543210');
  const [addressLine, setAddressLine] = useState('14, Civil Lines, Near High Court');
  const [city, setCity] = useState('Prayagraj');
  const [state, setState] = useState('Uttar Pradesh');
  const [pincode, setPincode] = useState('211001');
  const [paymentMethod, setPaymentMethod] = useState<'razorpay' | 'cod'>('razorpay');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Dedicated Checkout OTP State (React memory only — never persisted)
  const [checkoutChallenge, setCheckoutChallenge] = useState<{
    challengeId: string;
    maskedEmail: string;
    expiresAt: string;
  } | null>(null);
  const [checkoutOtpInput, setCheckoutOtpInput] = useState('');
  const [checkoutCooldownSeconds, setCheckoutCooldownSeconds] = useState(0);
  const [checkoutNowMs, setCheckoutNowMs] = useState(() => Date.now());
  const [isSendingCheckoutOtp, setIsSendingCheckoutOtp] = useState(false);
  const [isVerifyingCheckoutOtp, setIsVerifyingCheckoutOtp] = useState(false);
  const [checkoutOtpError, setCheckoutOtpError] = useState<string | null>(null);
  const [verifiedCheckoutOtp, setVerifiedCheckoutOtp] = useState<{
    challengeId: string;
    checkoutOtpToken: string;
    expiresAt: string;
    verifiedForEmail: string;
  } | null>(null);

  // Confirmation state
  const [confirmedOrder, setConfirmedOrder] = useState<{
    orderId: string;
    paymentId?: string;
    paymentMethod: string;
    totalPaid: number;
    itemCount: number;
    shippingAddress: string;
  } | null>(null);

  const hasVerifiedEmail = Boolean(profile?.emailVerified && profile?.email);

  useEffect(() => {
    if (checkoutCooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setCheckoutCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [checkoutCooldownSeconds]);

  useEffect(() => {
    if (!checkoutChallenge && !verifiedCheckoutOtp) return;
    const timer = setInterval(() => {
      setCheckoutNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [checkoutChallenge, verifiedCheckoutOtp]);

  const challengeExpirySecondsLeft = checkoutChallenge
    ? (() => {
        const diffMs = Date.parse(checkoutChallenge.expiresAt) - checkoutNowMs;
        return Number.isNaN(diffMs) ? 0 : Math.max(0, Math.ceil(diffMs / 1000));
      })()
    : null;
  const isChallengeExpired = challengeExpirySecondsLeft !== null && challengeExpirySecondsLeft <= 0;

  const isVerifiedCheckoutOtpActive = Boolean(
    verifiedCheckoutOtp &&
      hasVerifiedEmail &&
      verifiedCheckoutOtp.verifiedForEmail === profile?.email.trim().toLowerCase() &&
      Date.parse(verifiedCheckoutOtp.expiresAt) > checkoutNowMs,
  );

  const handleSendCheckoutOtp = async () => {
    if (
      !token ||
      !hasVerifiedEmail ||
      isSendingCheckoutOtp ||
      isVerifyingCheckoutOtp ||
      checkoutCooldownSeconds > 0 ||
      isSubmitting
    ) {
      return;
    }

    setCheckoutOtpError(null);
    setVerifiedCheckoutOtp(null);
    setIsSendingCheckoutOtp(true);

    try {
      const result = await api.sendCheckoutOtp(token);
      setCheckoutChallenge({
        challengeId: result.challengeId,
        maskedEmail: result.maskedEmail,
        expiresAt: result.expiresAt,
      });
      setCheckoutOtpInput('');
      setCheckoutNowMs(Date.now());
      setCheckoutCooldownSeconds(CHECKOUT_RESEND_COOLDOWN_SECONDS);
    } catch (err) {
      setCheckoutOtpError(mapCheckoutOtpError(err).message);
    } finally {
      setIsSendingCheckoutOtp(false);
    }
  };

  const handleVerifyCheckoutOtp = async () => {
    if (
      !token ||
      !profile?.email ||
      !checkoutChallenge ||
      checkoutOtpInput.length !== 6 ||
      isChallengeExpired ||
      isSendingCheckoutOtp ||
      isVerifyingCheckoutOtp ||
      isSubmitting
    ) {
      return;
    }

    setCheckoutOtpError(null);
    setIsVerifyingCheckoutOtp(true);

    try {
      const res = await api.verifyCheckoutOtp(
        {
          challengeId: checkoutChallenge.challengeId,
          otp: checkoutOtpInput,
        },
        token,
      );

      setVerifiedCheckoutOtp({
        challengeId: checkoutChallenge.challengeId,
        checkoutOtpToken: res.checkoutOtpToken,
        expiresAt: res.expiresAt,
        verifiedForEmail: profile.email.trim().toLowerCase(),
      });
      setCheckoutChallenge(null);
      setCheckoutOtpInput('');
      setCheckoutNowMs(Date.now());
    } catch (err) {
      const mapped = mapCheckoutOtpError(err);
      setCheckoutOtpError(mapped.message);
      if (mapped.code === 'OTP_EXPIRED' || mapped.code === 'OTP_MAX_ATTEMPTS') {
        setCheckoutChallenge(null);
        setCheckoutOtpInput('');
      }
    } finally {
      setIsVerifyingCheckoutOtp(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMessage(null);

    const cleanPincode = pincode.trim();
    if (!/^\d{6}$/.test(cleanPincode)) {
      setErrorMessage('Please enter a valid 6-digit Indian postal PIN code.');
      return;
    }

    if (items.length === 0) {
      setErrorMessage('Your cart is empty. Please add items before placing an order.');
      return;
    }

    if (!isAuthenticated || !token || !profile || profile.role !== 'buyer') {
      setErrorMessage(
        !isAuthenticated || !token ? BUYER_SIGN_IN_MESSAGE : NON_BUYER_CART_MESSAGE,
      );
      return;
    }

    if (!profile.emailVerified || !profile.email) {
      setErrorMessage('A verified account email is required before placing an order.');
      return;
    }

    const verifiedEmail = profile.email.trim().toLowerCase();
    const contactPhone = phone.trim() || profile.phone || '9876543210';

    if (
      !verifiedCheckoutOtp ||
      verifiedCheckoutOtp.verifiedForEmail !== verifiedEmail ||
      Date.parse(verifiedCheckoutOtp.expiresAt) <= Date.now()
    ) {
      setVerifiedCheckoutOtp(null);
      setErrorMessage('Please complete fresh checkout OTP verification before placing your order.');
      return;
    }

    const { challengeId: otpChallengeId, checkoutOtpToken } = verifiedCheckoutOtp;

    // Immediately clear consumed single-use checkout OTP credentials from memory
    setVerifiedCheckoutOtp(null);
    setIsSubmitting(true);

    if (paymentMethod === 'razorpay') {
      try {
        const paymentOrder = await api.createPaymentOrder(
          {
            buyerName: fullName.trim(),
            buyerEmail: verifiedEmail,
            buyerPhone: contactPhone,
            shippingAddress: {
              line1: addressLine.trim(),
              city: city.trim(),
              state: state.trim(),
              pincode: cleanPincode,
              country: 'India',
            },
            lineItems: items.map((item) => ({
              productId: item.product.id,
              quantity: item.quantity,
            })),
            paymentMethod: 'razorpay',
            checkoutOtpChallengeId: otpChallengeId,
            checkoutOtpToken,
          },
          token ?? undefined,
        );

        const scriptLoaded = await loadRazorpayScript();

        if (scriptLoaded && window.Razorpay) {
          const rzp = new window.Razorpay({
            key: paymentOrder.keyId,
            amount: paymentOrder.amountInPaise,
            currency: paymentOrder.currency,
            name: 'CraftSure AI',
            description: 'Authentic UP Handicrafts Order',
            order_id: paymentOrder.razorpayOrderId,
            prefill: {
              name: fullName.trim(),
              email: verifiedEmail,
              contact: contactPhone,
            },
            theme: {
              color: '#294b35',
            },
            modal: {
              ondismiss: () => {
                setIsSubmitting(false);
                setErrorMessage('Payment checkout was dismissed. Your cart items are preserved; verify a fresh OTP to retry.');
              },
            },
            handler: async (response: {
              razorpay_payment_id: string;
              razorpay_order_id: string;
              razorpay_signature: string;
            }) => {
              try {
                await api.verifyPayment(
                  {
                    orderId: paymentOrder.orderId,
                    razorpayOrderId: response.razorpay_order_id,
                    razorpayPaymentId: response.razorpay_payment_id,
                    razorpaySignature: response.razorpay_signature,
                  },
                  token ?? undefined,
                );

                setConfirmedOrder({
                  orderId: paymentOrder.orderId,
                  paymentId: response.razorpay_payment_id,
                  paymentMethod: 'Razorpay Online Payment (Verified)',
                  totalPaid: paymentOrder.amountInPaise,
                  itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
                  shippingAddress: `${addressLine}, ${city}, ${state} - ${cleanPincode}`,
                });
                clearCart();
              } catch (verifyErr) {
                setErrorMessage(
                  (verifyErr as Error).message ||
                    'Payment verification failed. Please contact support.',
                );
              } finally {
                setIsSubmitting(false);
              }
            },
          });

          rzp.on('payment.failed', () => {
            setIsSubmitting(false);
            setErrorMessage('Payment failed or was declined. Your cart items are preserved; verify a fresh OTP to try again.');
          });

          rzp.open();
          return;
        }

        setErrorMessage(
          'Unable to load Razorpay payment checkout. Please check your internet connection and try again.',
        );
        setIsSubmitting(false);
        return;
      } catch (err) {
        setErrorMessage(
          (err as Error).message || 'Failed to initiate payment. Please try again.',
        );
        setIsSubmitting(false);
        return;
      }
    }

    if (paymentMethod === 'cod') {
      try {
        const order = await api.createOrder(
          {
            buyerName: fullName.trim(),
            buyerEmail: verifiedEmail,
            buyerPhone: contactPhone,
            shippingAddress: {
              line1: addressLine.trim(),
              city: city.trim(),
              state: state.trim(),
              pincode: cleanPincode,
              country: 'India',
            },
            lineItems: items.map((item) => ({
              productId: item.product.id,
              quantity: item.quantity,
              snapshotPriceInPaise: item.product.priceInPaise,
              snapshotTitle: item.product.title,
              snapshotImageUrl: item.product.images[0]?.url ?? null,
            })),
            paymentMethod: 'cod',
            checkoutOtpChallengeId: otpChallengeId,
            checkoutOtpToken,
          },
          token ?? undefined,
        );

        setConfirmedOrder({
          orderId: order.id,
          paymentMethod: 'Cash on Delivery',
          totalPaid: order.totalInPaise,
          itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
          shippingAddress: `${addressLine}, ${city}, ${state} - ${cleanPincode}`,
        });
        clearCart();
      } catch (err) {
        setErrorMessage((err as Error).message || 'Failed to place order. Please review your details.');
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  return (
    <>
      <Header />
      <main className={styles.main} id="main-content">
        <div className="container">
          <header className={styles.header}>
            <h1 className={styles.title}>
              {confirmedOrder ? 'Order Confirmed!' : 'Artisan Marketplace Checkout'}
            </h1>
          </header>

          {confirmedOrder ? (
            <div className={styles.successBox}>
              <div className={styles.successIcon}>
                <CheckCircle2 size={36} aria-hidden="true" />
              </div>
              <h2 className={styles.successTitle}>Thank You for Supporting UP Artisans!</h2>
              <div className={styles.orderIdBadge}>Order Ref: {confirmedOrder.orderId}</div>

              <div className={styles.receiptCard}>
                <div>
                  <strong>Total Amount Paid:</strong> {formatPaise(confirmedOrder.totalPaid)}
                </div>
                <div>
                  <strong>Payment Method:</strong> {confirmedOrder.paymentMethod}
                </div>
                {confirmedOrder.paymentId && (
                  <div>
                    <strong>Razorpay Payment Ref:</strong> {confirmedOrder.paymentId}
                  </div>
                )}
                <div>
                  <strong>Items Ordered:</strong> {confirmedOrder.itemCount} handcrafted piece(s)
                </div>
                <div>
                  <strong>Delivery To:</strong> {confirmedOrder.shippingAddress}
                </div>
                <div>
                  <strong>Artisan Dispatch:</strong> 2–4 business days via UP Handloom Logistics
                </div>
              </div>

              <Link href="/browse" className={styles.continueBtn}>
                Explore More Crafts
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </div>
          ) : !hasMounted || isLoading ? (
            <div style={{ textAlign: 'center', padding: '4rem 1rem' }}>
              <p style={{ color: 'var(--color-text-secondary)' }}>
                Verifying your buyer session...
              </p>
            </div>
          ) : !isAuthenticated || !profile ? (
            <div role="alert" style={{ textAlign: 'center', padding: '4rem 1rem' }}>
              <p style={{ color: 'var(--color-text-secondary)', marginBottom: '1.5rem' }}>
                {BUYER_SIGN_IN_MESSAGE}
              </p>
              <Link
                href={`/auth/sign-in?returnUrl=%2Fcheckout&message=${encodeURIComponent(BUYER_SIGN_IN_MESSAGE)}`}
                className={styles.continueBtn}
              >
                Sign in as Buyer
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </div>
          ) : profile.role !== 'buyer' ? (
            <div role="alert" style={{ textAlign: 'center', padding: '4rem 1rem' }}>
              <p style={{ color: 'var(--color-text-secondary)', marginBottom: '1.5rem' }}>
                {NON_BUYER_CART_MESSAGE}
              </p>
              <Link href="/browse" className={styles.continueBtn}>
                Browse Catalogue
              </Link>
            </div>
          ) : items.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '4rem 1rem' }}>
              <p style={{ color: 'var(--color-text-secondary)', marginBottom: '1.5rem' }}>
                Your cart is empty. Please add items before checking out.
              </p>
              <Link href="/browse" className={styles.continueBtn}>
                Browse Catalogue
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className={styles.layout}>
              {/* Form columns */}
              <div>
                {errorMessage && (
                  <div
                    role="alert"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '12px 16px',
                      background: '#fef2f2',
                      border: '1px solid #fecaca',
                      borderRadius: 8,
                      color: '#b91c1c',
                      marginBottom: 16,
                    }}
                  >
                    <AlertCircle size={18} />
                    <span>{errorMessage}</span>
                  </div>
                )}
                <div className={styles.formSection}>
                  <h2 className={styles.sectionTitle}>1. Buyer Details</h2>
                  <div className={styles.formGrid}>
                    <div className={styles.inputGroup}>
                      <label htmlFor="full-name" className={styles.label}>
                        Full Name
                      </label>
                      <input
                        id="full-name"
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className={styles.input}
                      />
                    </div>
                    <div className={styles.inputGroup}>
                      <label htmlFor="phone" className={styles.label}>
                        Contact Mobile Number (Optional)
                      </label>
                      <input
                        id="phone"
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="9876543210"
                        className={styles.input}
                      />
                    </div>
                    <div className={styles.inputGroupFull}>
                      <label htmlFor="email" className={styles.label}>
                        Verified Account Email (for OTP, invoice & tracking)
                      </label>
                      {hasVerifiedEmail ? (
                        <input
                          id="email"
                          type="email"
                          value={profile.email}
                          readOnly
                          disabled
                          className={styles.input}
                        />
                      ) : (
                        <p
                          id="email"
                          style={{
                            margin: 0,
                            padding: '0.65rem 0.75rem',
                            borderRadius: '6px',
                            background: '#fef3c7',
                            color: '#92400e',
                            fontSize: '0.875rem',
                          }}
                        >
                          A verified account email is required before checkout.
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                <div className={styles.formSection}>
                  <h2 className={styles.sectionTitle}>2. Shipping Address</h2>
                  <div className={styles.formGrid}>
                    <div className={styles.inputGroupFull}>
                      <label htmlFor="address-line" className={styles.label}>
                        Street Address / Landmark
                      </label>
                      <input
                        id="address-line"
                        type="text"
                        required
                        value={addressLine}
                        onChange={(e) => setAddressLine(e.target.value)}
                        className={styles.input}
                      />
                    </div>
                    <div className={styles.inputGroup}>
                      <label htmlFor="city" className={styles.label}>
                        City / District
                      </label>
                      <input
                        id="city"
                        type="text"
                        required
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className={styles.input}
                      />
                    </div>
                    <div className={styles.inputGroup}>
                      <label htmlFor="state" className={styles.label}>
                        State
                      </label>
                      <input
                        id="state"
                        type="text"
                        required
                        value={state}
                        onChange={(e) => setState(e.target.value)}
                        className={styles.input}
                      />
                    </div>
                    <div className={styles.inputGroup}>
                      <label htmlFor="pincode" className={styles.label}>
                        PIN Code
                      </label>
                      <input
                        id="pincode"
                        type="text"
                        required
                        maxLength={6}
                        value={pincode}
                        onChange={(e) => setPincode(e.target.value)}
                        className={styles.input}
                      />
                    </div>
                  </div>
                </div>

                <div className={styles.formSection}>
                  <h2 className={styles.sectionTitle}>3. Payment Gateway</h2>
                  <div className={styles.radioGroup}>
                    <label
                      className={`${styles.radioLabel} ${paymentMethod === 'razorpay' ? styles.selectedRadio : ''}`}
                    >
                      <input
                        type="radio"
                        name="payment"
                        value="razorpay"
                        checked={paymentMethod === 'razorpay'}
                        onChange={() => setPaymentMethod('razorpay')}
                      />
                      <span>
                        <strong>Razorpay Secure Checkout</strong> (Instant UPI / QR, Cards, NetBanking, RuPay & Wallets)
                      </span>
                    </label>

                    <label
                      className={`${styles.radioLabel} ${paymentMethod === 'cod' ? styles.selectedRadio : ''}`}
                    >
                      <input
                        type="radio"
                        name="payment"
                        value="cod"
                        checked={paymentMethod === 'cod'}
                        onChange={() => setPaymentMethod('cod')}
                      />
                      <span>Cash on Delivery (Verified Domestic Addresses across Uttar Pradesh & India)</span>
                    </label>
                  </div>
                </div>

                <div className={styles.formSection}>
                  <h2 className={styles.sectionTitle}>4. Checkout Email Verification</h2>
                  {!hasVerifiedEmail ? (
                    <div role="alert" style={{ display: 'grid', gap: '0.75rem' }}>
                      <p style={{ margin: 0, fontSize: '0.9rem', color: '#92400e' }}>
                        Your account email must be verified before you can receive a checkout OTP and place an order.
                      </p>
                    </div>
                  ) : (
                    <div style={{ display: 'grid', gap: '0.85rem' }}>
                      <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--color-text-secondary)' }}>
                        For security, verify a fresh OTP sent to your registered email{' '}
                        <strong>{profile.email}</strong>.
                      </p>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => void handleSendCheckoutOtp()}
                          isLoading={isSendingCheckoutOtp}
                          disabled={
                            isSubmitting ||
                            isVerifyingCheckoutOtp ||
                            checkoutCooldownSeconds > 0
                          }
                        >
                          {checkoutCooldownSeconds > 0
                            ? `Resend Checkout OTP in ${checkoutCooldownSeconds}s`
                            : checkoutChallenge
                              ? 'Resend Checkout OTP'
                              : 'Send Checkout OTP'}
                        </Button>

                        {isVerifiedCheckoutOtpActive && (
                          <span
                            role="status"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.35rem',
                              color: '#166534',
                              fontSize: '0.875rem',
                              fontWeight: 600,
                            }}
                          >
                            <CheckCircle2 size={16} aria-hidden="true" />
                            Checkout OTP Verified
                          </span>
                        )}
                      </div>

                      {checkoutChallenge && !isVerifiedCheckoutOtpActive && (
                        <div
                          style={{
                            display: 'grid',
                            gap: '0.75rem',
                            padding: '0.85rem',
                            borderRadius: '8px',
                            border: '1px solid #d1d5db',
                            background: '#f9fafb',
                          }}
                        >
                          <p style={{ margin: 0, fontSize: '0.85rem', color: '#374151' }}>
                            Enter the 6-digit checkout OTP sent to{' '}
                            <strong>{checkoutChallenge.maskedEmail}</strong>.
                            {challengeExpirySecondsLeft !== null && !isChallengeExpired && (
                              <>
                                {' '}
                                Expires in {Math.floor(challengeExpirySecondsLeft / 60)}:
                                {(challengeExpirySecondsLeft % 60).toString().padStart(2, '0')}.
                              </>
                            )}
                          </p>

                          {isChallengeExpired && (
                            <ErrorMessage
                              display="inline"
                              message="Checkout verification code has expired. Please request a new code."
                            />
                          )}

                          <Input
                            id="checkout-otp-input"
                            type="text"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            maxLength={6}
                            label="6-Digit Checkout OTP"
                            placeholder="123456"
                            value={checkoutOtpInput}
                            onChange={(e) => {
                              setCheckoutOtpError(null);
                              setCheckoutOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6));
                            }}
                            disabled={isSubmitting || isVerifyingCheckoutOtp || isChallengeExpired}
                          />

                          <div>
                            <Button
                              type="button"
                              variant="primary"
                              size="sm"
                              onClick={() => void handleVerifyCheckoutOtp()}
                              isLoading={isVerifyingCheckoutOtp}
                              disabled={
                                isSubmitting ||
                                isSendingCheckoutOtp ||
                                isChallengeExpired ||
                                checkoutOtpInput.length !== 6
                              }
                            >
                              Verify Checkout OTP
                            </Button>
                          </div>
                        </div>
                      )}

                      {checkoutOtpError && <ErrorMessage display="block" message={checkoutOtpError} />}
                    </div>
                  )}
                </div>
              </div>

              {/* Sidebar Summary */}
              <div className={styles.summaryCard}>
                <h2 className={styles.summaryTitle}>Order Review</h2>

                <div style={{ marginBottom: 'var(--space-4)' }}>
                  {items.map(({ product, quantity }) => (
                    <div key={product.id} className={styles.orderItemRow}>
                      <span>
                        {quantity}x {product.title}
                      </span>
                      <span>{formatPaise(product.priceInPaise * quantity)}</span>
                    </div>
                  ))}
                </div>

                <div className={styles.summaryRow}>
                  <span>Subtotal</span>
                  <span>{formatPaise(subtotalPaise)}</span>
                </div>

                <div className={styles.summaryRow}>
                  <span>Delivery</span>
                  <span>{deliveryPaise === 0 ? 'FREE' : formatPaise(deliveryPaise)}</span>
                </div>

                <div className={styles.summaryTotal}>
                  <span>Grand Total</span>
                  <span>{formatPaise(grandTotalPaise)}</span>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting || !hasVerifiedEmail || !isVerifiedCheckoutOtpActive}
                  className={styles.placeOrderBtn}
                >
                  {isSubmitting
                    ? 'Processing Order...'
                    : paymentMethod === 'razorpay'
                      ? `Pay with Razorpay (${formatPaise(grandTotalPaise)})`
                      : `Place Cash on Delivery Order (${formatPaise(grandTotalPaise)})`}
                </button>

                <p className={styles.disclaimer}>
                  <ShieldCheck size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                  Secure Checkout: Prices calculated in integer paise. Supported by official Razorpay Gateway.
                </p>
              </div>
            </form>
          )}
        </div>
      </main>
    </>
  );
}
