'use client';

import { useEffect, useState, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, AlertTriangle, CheckCircle2, Truck, Package } from 'lucide-react';
import { Header } from '@/components/layout/Header/Header';
import { Badge } from '@/components/ui/Badge/Badge';
import { api } from '@/lib/api/client';
import { useAuth } from '@/lib/auth/AuthContext';
import { formatPaise } from '@/lib/utils/currency';
import { formatDate } from '@/lib/utils/date';
import type { Order } from '@craftsure/shared-types';

const TRACKING_STEPS = ['pending', 'confirmed', 'shipped', 'delivered'] as const;

export default function BuyerOrderDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const orderId = typeof params?.id === 'string' ? decodeURIComponent(params.id) : '';
  const { user, token, isLoading: authLoading } = useAuth();

  const [order, setOrder] = useState<Order | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);

  const loadOrder = useCallback(async (activeToken: string) => {
    if (!orderId) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const fetched = await api.getOrderById(orderId, activeToken);
      setOrder(fetched);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to load order details.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    if (authLoading) return;
    if (!user || !token) {
      router.replace(`/auth/sign-in?returnUrl=${encodeURIComponent(`/orders/${orderId}`)}`);
      return;
    }

    let active = true;
    void (async () => {
      if (!orderId) {
        if (active) setIsLoading(false);
        return;
      }
      try {
        const fetched = await api.getOrderById(orderId, token);
        if (!active) return;
        setOrder(fetched);
        setErrorMessage(null);
      } catch (err) {
        if (!active) return;
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to load order details.',
        );
      } finally {
        if (active) setIsLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [authLoading, user, token, orderId, router]);

  const handleCancelOrder = async () => {
    if (!order || !token) return;
    setIsCancelling(true);
    setActionMessage(null);
    try {
      const updated = await api.cancelOrder(order.id, token);
      setOrder(updated);
      setActionMessage('Order cancelled and reserved inventory restored.');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to cancel this order.',
      );
    } finally {
      setIsCancelling(false);
    }
  };

  if (authLoading || (!user && isLoading)) {
    return (
      <>
        <Header />
        <main id="main-content" className="container" style={{ padding: '4rem 0', textAlign: 'center' }}>
          <p style={{ color: 'var(--color-text-secondary)' }}>Loading order details...</p>
        </main>
      </>
    );
  }

  if (!user) {
    return null;
  }

  const currentStepIndex = order
    ? TRACKING_STEPS.indexOf(order.status as (typeof TRACKING_STEPS)[number])
    : -1;
  const canCancel =
    order &&
    (order.status === 'pending' || order.status === 'confirmed') &&
    order.paymentStatus !== 'paid';

  return (
    <>
      <Header />
      <main id="main-content" className="container" style={{ padding: '2.5rem 0 4rem', maxWidth: 920 }}>
        <div style={{ marginBottom: '1.5rem' }}>
          <Link
            href="/orders"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              color: 'var(--color-primary)',
              textDecoration: 'none',
              fontWeight: 600,
            }}
          >
            <ArrowLeft size={16} /> Back to My Orders
          </Link>
        </div>

        {isLoading ? (
          <p style={{ color: 'var(--color-text-secondary)' }}>Loading order details...</p>
        ) : errorMessage ? (
          <div
            role="alert"
            style={{
              padding: 20,
              borderRadius: 12,
              background: '#fef2f2',
              border: '1px solid #fecaca',
              color: '#b91c1c',
              display: 'grid',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <AlertTriangle size={18} />
              <span>{errorMessage}</span>
            </div>
            <div>
              <button
                type="button"
                onClick={() => token && void loadOrder(token)}
                style={{
                  padding: '8px 16px',
                  borderRadius: 8,
                  border: '1px solid #b91c1c',
                  background: '#fff',
                  color: '#b91c1c',
                  cursor: 'pointer',
                  fontWeight: 600,
                }}
              >
                Retry
              </button>
            </div>
          </div>
        ) : !order ? (
          <div style={{ padding: '3rem 0', textAlign: 'center' }}>
            <h1>Order Not Found</h1>
            <p style={{ color: 'var(--color-text-secondary)' }}>
              This order could not be found or you do not have permission to view it.
            </p>
            <Link href="/orders">Return to My Orders</Link>
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 20 }}>
            <header
              style={{
                padding: 20,
                borderRadius: 12,
                border: '1px solid var(--color-border-light, #e5e7eb)',
                background: '#fff',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: 16,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <h1 style={{ fontSize: '1.6rem', margin: '0 0 6px' }}>Order {order.id}</h1>
                <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--color-text-secondary)' }}>
                  Placed on {formatDate(order.createdAt)} &bull; Method:{' '}
                  {(order.paymentMethod ?? 'razorpay').toUpperCase()}
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <Badge variant={order.status === 'cancelled' ? 'status' : 'gi'}>
                  Status: {order.status}
                </Badge>
                <Badge variant="category">Payment: {order.paymentStatus}</Badge>
              </div>
            </header>

            {actionMessage && (
              <div
                role="status"
                style={{
                  padding: '12px 16px',
                  borderRadius: 10,
                  background: '#ecfdf5',
                  color: '#065f46',
                  border: '1px solid #a7f3d0',
                }}
              >
                {actionMessage}
              </div>
            )}

            {/* Tracking Timeline */}
            <section
              aria-label="Order Tracking"
              style={{
                padding: 20,
                borderRadius: 12,
                border: '1px solid var(--color-border-light, #e5e7eb)',
                background: '#fff',
              }}
            >
              <h2 style={{ fontSize: '1.1rem', margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: 8 }}>
                <Truck size={18} /> Order Tracking
              </h2>
              {order.status === 'cancelled' || order.status === 'refunded' ? (
                <p style={{ margin: 0, color: '#b91c1c', fontWeight: 600 }}>
                  This order is {order.status}.
                </p>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(110px, 1fr))', gap: 10 }}>
                  {TRACKING_STEPS.map((step, idx) => {
                    const reached = currentStepIndex >= idx;
                    return (
                      <div
                        key={step}
                        style={{
                          padding: 10,
                          borderRadius: 8,
                          border: reached ? '1px solid var(--color-primary)' : '1px solid #e5e7eb',
                          background: reached ? '#faf5ef' : '#f9fafb',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          fontSize: '0.88rem',
                          fontWeight: reached ? 600 : 400,
                        }}
                      >
                        <CheckCircle2
                          size={15}
                          style={{ color: reached ? 'var(--color-primary)' : '#9ca3af' }}
                        />
                        <span style={{ textTransform: 'capitalize' }}>{step}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Line Items */}
            <section
              aria-label="Order Items"
              style={{
                padding: 20,
                borderRadius: 12,
                border: '1px solid var(--color-border-light, #e5e7eb)',
                background: '#fff',
              }}
            >
              <h2 style={{ fontSize: '1.1rem', margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: 8 }}>
                <Package size={18} /> Items ({order.lineItems.length})
              </h2>
              <div style={{ display: 'grid', gap: 12 }}>
                {order.lineItems.map((item, idx) => (
                  <div
                    key={`${item.productId}-${idx}`}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 12,
                      paddingBottom: 10,
                      borderBottom: '1px solid #f1f5f9',
                    }}
                  >
                    <div>
                      <strong>{item.snapshotTitle}</strong>
                      <p style={{ margin: '4px 0 0', fontSize: '0.88rem', color: 'var(--color-text-secondary)' }}>
                        Qty: {item.quantity} &times; {formatPaise(item.snapshotPriceInPaise)}
                      </p>
                    </div>
                    <strong>{formatPaise(item.snapshotPriceInPaise * item.quantity)}</strong>
                  </div>
                ))}
              </div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  marginTop: 14,
                  fontSize: '1.05rem',
                }}
              >
                <strong>Total</strong>
                <strong>{formatPaise(order.totalInPaise)}</strong>
              </div>
            </section>

            {/* Shipping Address & Actions */}
            <section
              aria-label="Shipping Address"
              style={{
                padding: 20,
                borderRadius: 12,
                border: '1px solid var(--color-border-light, #e5e7eb)',
                background: '#fff',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: 16,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <h2 style={{ fontSize: '1.1rem', margin: '0 0 8px' }}>Shipping Address</h2>
                <p style={{ margin: 0, lineHeight: 1.55, color: 'var(--color-text-secondary)' }}>
                  {order.shippingAddress.line1}
                  {order.shippingAddress.line2 ? `, ${order.shippingAddress.line2}` : ''}
                  <br />
                  {order.shippingAddress.city}, {order.shippingAddress.state} &ndash;{' '}
                  {order.shippingAddress.pincode}
                  <br />
                  {order.shippingAddress.country}
                </p>
              </div>

              {canCancel && (
                <button
                  type="button"
                  disabled={isCancelling}
                  onClick={() => void handleCancelOrder()}
                  style={{
                    padding: '10px 16px',
                    borderRadius: 8,
                    border: '1px solid #b91c1c',
                    background: '#fff',
                    color: '#b91c1c',
                    cursor: isCancelling ? 'not-allowed' : 'pointer',
                    fontWeight: 600,
                  }}
                >
                  {isCancelling ? 'Cancelling...' : 'Cancel Order'}
                </button>
              )}
            </section>
          </div>
        )}
      </main>
    </>
  );
}
