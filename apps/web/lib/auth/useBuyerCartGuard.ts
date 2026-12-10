'use client';

import { useState, useCallback } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import type { Product } from '@craftsure/shared-types';
import { useAuth } from './AuthContext';
import { sanitizeReturnUrl } from './routing';
import { useCartStore } from '../store/cart';

export const BUYER_SIGN_IN_MESSAGE = 'Please sign in as a buyer to add products to your cart.';
export const NON_BUYER_CART_MESSAGE =
  'Only verified buyer accounts can add products to the cart. Artisan and admin accounts cannot shop.';

export function useBuyerCartGuard() {
  const router = useRouter();
  const pathname = usePathname();
  const { isAuthenticated, isLoading, profile, token } = useAuth();
  const [cartNotice, setCartNotice] = useState<string | null>(null);

  const clearCartNotice = useCallback(() => {
    setCartNotice(null);
  }, []);

  const attemptAddToCart = useCallback(
    (product: Product, quantity = 1): boolean => {
      if (isLoading) {
        return false;
      }

      if (!isAuthenticated || !token || !profile) {
        const search = typeof window !== 'undefined' ? window.location.search : '';
        const safeReturn = sanitizeReturnUrl(`${pathname || '/browse'}${search}`) ?? '/browse';
        setCartNotice(BUYER_SIGN_IN_MESSAGE);
        router.push(
          `/auth/sign-in?returnUrl=${encodeURIComponent(safeReturn)}&message=${encodeURIComponent(BUYER_SIGN_IN_MESSAGE)}`,
        );
        return false;
      }

      if (profile.role !== 'buyer') {
        useCartStore.getState().syncBuyerSession(null, null);
        setCartNotice(NON_BUYER_CART_MESSAGE);
        return false;
      }

      const cartState = useCartStore.getState();
      cartState.syncBuyerSession(profile.id, profile.role);
      const added = cartState.addItem(product, quantity);
      if (added) {
        setCartNotice(null);
      }
      return added;
    },
    [isAuthenticated, isLoading, pathname, profile, router, token],
  );

  return {
    attemptAddToCart,
    cartNotice,
    clearCartNotice,
    isBuyer: Boolean(isAuthenticated && token && profile?.role === 'buyer'),
  };
}
