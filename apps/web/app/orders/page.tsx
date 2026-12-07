'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Package, ArrowRight, AlertTriangle } from 'lucide-react';
import { Header } from '@/components/layout/Header/Header';
import { Badge } from '@/components/ui/Badge/Badge';
import { api } from '@/lib/api/client';
import { useAuth } from '@/lib/auth/AuthContext';
import { formatPaise } from '@/lib/utils/currency';
import { formatDate } from '@/lib/utils/date';
import type { Order } from '@craftsure/shared-types';

export default function BuyerOrdersPage() {
  const router = useRouter();
  const { user, token, isLoading: authLoading } = useAuth();

  const [orders, setOrders] = useState<Order[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadOrders = useCallback(async (activeToken: string) => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const data = await api.getMyOrders(activeToken);
      setOrders(data);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to load your order history.',
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!user || !token) {
      router.replace('/auth/sign-in?returnUrl=/orders');
      return;
    }

    let active = true;
    void (async () => {
      try {
        const data = await api.getMyOrders(token);
        if (!active) return;
        setOrders(data);
        setErrorMessage(null);
      } catch (err) {
        if (!active) return;
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to load your order history.',
        );
      } finally {
        if (active) setIsLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [authLoading, user, token, router]);

  if (authLoading || (!user && isLoading)) {
    return (
      <>
        <Header />
        <main id="main-content" className="container" style={{ padding: '4rem 0', textAlign: 'center' }}>
          <p style={{ color: 'var(--color-text-secondary)' }}>Loading your orders...</p>
        </main>
      </>
    );
  }

  if (!user) {
    return null;
  }

  return (
    <>
      <Header />
      <main id="main-content" className="container" style={{ padding: '2.5rem 0 4rem', maxWidth: 920 }}>
        <header style={{ marginBottom: '2rem' }}>
          <h1 style={{ fontSize: '1.85rem', marginBottom: 6 }}>My Orders</h1>
          <p style={{ color: 'var(--color-text-secondary)', margin: 0 }}>
            Track your handcrafted orders, payment confirmations, and delivery status.
          </p>
        </header>

        {isLoading ? (
          <p style={{ color: 'var(--color-text-secondary)' }}>Loading order history...</p>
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
                onClick={() => token && void loadOrders(token)}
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
        ) : orders.length === 0 ? (
          <div
            style={{
              padding: '3rem 1.5rem',
              textAlign: 'center',
              borderRadius: 12,
              border: '1px solid var(--color-border-light, #e5e7eb)',
            }}
          >
            <Package size={36} style={{ color: 'var(--color-text-secondary)', marginBottom: 12 }} />
            <h2 style={{ fontSize: '1.2rem', marginBottom: 8 }}>No Orders Yet</h2>
            <p style={{ color: 'var(--color-text-secondary)', marginBottom: 18 }}>
              You have not placed any orders yet. Explore authentic Uttar Pradesh crafts to begin.
            </p>
            <Link
              href="/browse"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '10px 18px',
                borderRadius: 8,
                background: 'var(--color-primary)',
                color: '#fff',
                textDecoration: 'none',
                fontWeight: 600,
              }}
            >
              Browse Marketplace <ArrowRight size={16} />
            </Link>
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 14 }}>
            {orders.map((order) => (
              <article
                key={order.id}
                style={{
                  padding: 18,
                  borderRadius: 12,
                  border: '1px solid var(--color-border-light, #e5e7eb)',
                  background: '#fff',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 16,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'grid', gap: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong>Order {order.id}</strong>
                    <Badge variant={order.status === 'cancelled' ? 'status' : 'gi'}>
                      {order.status}
                    </Badge>
                    <Badge variant="category">Payment: {order.paymentStatus}</Badge>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--color-text-secondary)' }}>
                    Placed on {formatDate(order.createdAt)} &bull; {order.lineItems.length} item(s) &bull;{' '}
                    <strong>{formatPaise(order.totalInPaise)}</strong>
                  </p>
                </div>

                <Link
                  href={`/orders/${encodeURIComponent(order.id)}`}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontWeight: 600,
                    color: 'var(--color-primary)',
                    textDecoration: 'none',
                  }}
                >
                  View Order Details <ArrowRight size={15} />
                </Link>
              </article>
            ))}
          </div>
        )}
      </main>
    </>
  );
}
