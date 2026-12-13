'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ADDED_FEEDBACK_DURATION_MS,
  animateProductToCart,
  findProductThumbnail,
  prepareCartFlight,
} from './flyingCartAnimation';

/**
 * Coordinates the Prepare / Commit / Cancel Add-to-Cart feedback flow:
 * 1. Prepares flight suppression before `attemptCartAction()` runs.
 * 2. Cancels immediately if `attemptCartAction()` returns false or throws.
 * 3. Shows `Added!` for 1.5s and commits the flying thumbnail animation,
 *    or settles immediately when the animation is skipped.
 */
export function useAddToCartFeedback() {
  const [addedProductIds, setAddedProductIds] = useState<Record<string, boolean>>({});
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const activeFlightsRef = useRef<Set<() => void>>(new Set());

  useEffect(() => {
    const timers = timersRef.current;
    const flights = activeFlightsRef.current;

    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();

      flights.forEach((cancelFlight) => cancelFlight());
      flights.clear();
    };
  }, []);

  const executeAddWithFeedback = useCallback(
    (
      productId: string,
      attemptCartAction: () => boolean,
      sourceButton?: HTMLElement | null,
    ): boolean => {
      const flight = prepareCartFlight();
      let succeeded = false;

      try {
        succeeded = attemptCartAction();
      } catch (error) {
        flight.cancel();
        throw error;
      }

      if (!succeeded) {
        flight.cancel();
        return false;
      }

      const existingTimer = timersRef.current.get(productId);
      if (existingTimer) {
        clearTimeout(existingTimer);
      }

      setAddedProductIds((prev) => ({ ...prev, [productId]: true }));

      const timer = setTimeout(() => {
        timersRef.current.delete(productId);
        setAddedProductIds((prev) => {
          if (!prev[productId]) return prev;
          const next = { ...prev };
          delete next[productId];
          return next;
        });
      }, ADDED_FEEDBACK_DURATION_MS);

      timersRef.current.set(productId, timer);

      const cancelToken = () => {
        activeFlightsRef.current.delete(cancelToken);
        flight.cancel();
      };

      const thumbnail = findProductThumbnail(sourceButton, productId);
      const cleanupAnimation = animateProductToCart(thumbnail, () => {
        activeFlightsRef.current.delete(cancelToken);
        flight.complete();
      });

      if (!cleanupAnimation) {
        flight.cancel();
      } else {
        flight.commit(cleanupAnimation);
        activeFlightsRef.current.add(cancelToken);
      }

      return true;
    },
    [],
  );

  const isProductAdded = useCallback(
    (productId: string) => Boolean(addedProductIds[productId]),
    [addedProductIds],
  );

  return {
    executeAddWithFeedback,
    isProductAdded,
  };
}
