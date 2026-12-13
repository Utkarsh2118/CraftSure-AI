'use client';

import { useState } from 'react';
import { ShoppingBag, Heart, Check } from 'lucide-react';
import { useCartStore } from '@/lib/store/cart';
import { useBuyerCartGuard } from '@/lib/auth/useBuyerCartGuard';
import { useAddToCartFeedback } from '@/lib/cart/useAddToCartFeedback';
import type { Product } from '@craftsure/shared-types';
import styles from './ProductActions.module.css';

export interface ProductActionsProps {
  product: Product;
}

export function ProductActions({ product }: ProductActionsProps) {
  const [quantity, setQuantity] = useState(1);

  const toggleWishlist = useCartStore((state) => state.toggleWishlist);
  const isWishlisted = useCartStore((state) => state.isWishlisted(product.id));
  const { attemptAddToCart, cartNotice } = useBuyerCartGuard();
  const { executeAddWithFeedback, isProductAdded } = useAddToCartFeedback();
  const isAdded = isProductAdded(product.id);

  const handleAddToCart = (buttonElement: HTMLElement | null) => {
    executeAddWithFeedback(product.id, () => attemptAddToCart(product, quantity), buttonElement);
  };

  return (
    <div>
      <div className={styles.actions}>
      <div className={styles.quantitySelector} aria-label="Select quantity">
        <button
          type="button"
          className={styles.quantityBtn}
          onClick={() => setQuantity((q) => Math.max(1, q - 1))}
          aria-label="Decrease quantity"
        >
          -
        </button>
        <span className={styles.quantityValue} aria-live="polite">
          {quantity}
        </span>
        <button
          type="button"
          className={styles.quantityBtn}
          onClick={() => setQuantity((q) => Math.min(product.stockCount, q + 1))}
          aria-label="Increase quantity"
        >
          +
        </button>
      </div>

      <button
        type="button"
        className={`${styles.addToCartBtn} ${isAdded ? styles.addToCartBtnAdded : ''}`}
        onClick={(e) => handleAddToCart(e.currentTarget)}
        aria-label={`Add ${quantity} of ${product.title} to cart`}
      >
        {isAdded ? (
          <>
            <Check size={18} aria-hidden="true" />
            Added!
          </>
        ) : (
          <>
            <ShoppingBag size={18} aria-hidden="true" />
            Add to Cart
          </>
        )}
      </button>

      <button
        type="button"
        className={styles.wishlistBtn}
        onClick={() => toggleWishlist(product.id)}
        aria-label={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
        style={{ color: isWishlisted ? 'var(--color-primary)' : undefined }}
      >
        <Heart size={20} fill={isWishlisted ? 'currentColor' : 'none'} aria-hidden="true" />
      </button>
    </div>
    {cartNotice && (
      <p
        role="alert"
        style={{
          marginTop: '0.75rem',
          color: '#991b1b',
          fontSize: '0.9rem',
          fontWeight: 500,
        }}
      >
        {cartNotice}
      </p>
    )}
    </div>
  );
}
