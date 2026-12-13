export const CART_TARGET_SELECTOR = '[data-cart-target="header-cart"]';
export const ADDED_FEEDBACK_DURATION_MS = 1500;
export const FLYING_ANIMATION_DURATION_MS = 600;

let activeFlightCount = 0;
const flightListeners = new Set<() => void>();

function notifyFlightListeners(): void {
  flightListeners.forEach((listener) => listener());
}

/**
 * Subscribes to active flying-cart animation count changes.
 */
export function subscribeToCartFlights(listener: () => void): () => void {
  flightListeners.add(listener);
  return () => {
    flightListeners.delete(listener);
  };
}

/**
 * Returns the number of currently in-flight cart thumbnail animations.
 */
export function getActiveCartFlightCount(): number {
  return activeFlightCount;
}

export interface CartFlightHandle {
  readonly commit: (cleanupAnimation: () => void) => void;
  readonly complete: () => void;
  readonly cancel: () => void;
}

/**
 * Prepares presentation suppression before `attemptAddToCart()` runs so Header
 * never flashes the updated cart count before a valid thumbnail flight begins.
 */
export function prepareCartFlight(): CartFlightHandle {
  let settled = false;
  let committedCleanup: (() => void) | null = null;

  activeFlightCount += 1;
  notifyFlightListeners();

  const settle = () => {
    if (settled) return;
    settled = true;
    activeFlightCount = Math.max(0, activeFlightCount - 1);
    notifyFlightListeners();
  };

  return {
    commit: (cleanupAnimation: () => void) => {
      if (settled) {
        cleanupAnimation();
        return;
      }
      committedCleanup = cleanupAnimation;
    },
    complete: () => {
      settle();
    },
    cancel: () => {
      if (settled) return;
      const cleanup = committedCleanup;
      committedCleanup = null;
      if (cleanup) {
        cleanup();
      }
      settle();
    },
  };
}

/**
 * Returns true when the user prefers reduced motion.
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Resolves the product thumbnail strictly within the clicked product card or
 * product detail container. Never falls back to an unrelated global image.
 */
export function findProductThumbnail(
  sourceButton: HTMLElement | null | undefined,
  productId?: string,
): HTMLImageElement | null {
  if (!sourceButton) {
    return null;
  }

  const scope = sourceButton.closest<HTMLElement>(
    '[data-product-card="true"], [data-product-detail="true"]',
  );
  if (!scope) {
    return null;
  }

  if (productId && scope.dataset.productId && scope.dataset.productId !== productId) {
    return null;
  }

  return scope.querySelector<HTMLImageElement>('img[data-product-thumbnail="true"]');
}

/**
 * Animates a floating clone of `sourceImage` toward the header cart icon.
 * Returns a cleanup function if the animation started, or `null` if skipped.
 */
export function animateProductToCart(
  sourceImage: HTMLImageElement | null | undefined,
  onFinish?: () => void,
  targetElement?: HTMLElement | null,
): (() => void) | null {
  if (typeof document === 'undefined' || !sourceImage) {
    return null;
  }

  if (prefersReducedMotion()) {
    return null;
  }

  const target = targetElement ?? document.querySelector<HTMLElement>(CART_TARGET_SELECTOR);
  if (!target) {
    return null;
  }

  const sourceRect = sourceImage.getBoundingClientRect();
  const targetRect = target.getBoundingClientRect();

  if (
    sourceRect.width <= 0 ||
    sourceRect.height <= 0 ||
    targetRect.width <= 0 ||
    targetRect.height <= 0
  ) {
    return null;
  }

  const imageSrc = sourceImage.currentSrc || sourceImage.src || sourceImage.getAttribute('src');
  if (!imageSrc) {
    return null;
  }

  const clone = document.createElement('img');
  if (typeof clone.animate !== 'function') {
    return null;
  }

  clone.src = imageSrc;
  clone.alt = '';
  clone.setAttribute('aria-hidden', 'true');
  clone.setAttribute('data-flying-clone', 'true');

  Object.assign(clone.style, {
    position: 'fixed',
    top: `${sourceRect.top}px`,
    left: `${sourceRect.left}px`,
    width: `${sourceRect.width}px`,
    height: `${sourceRect.height}px`,
    margin: '0',
    padding: '0',
    pointerEvents: 'none',
    zIndex: '9999',
    objectFit: 'cover',
    borderRadius: '8px',
    boxShadow: '0 8px 24px rgba(28, 24, 20, 0.18)',
    willChange: 'transform, opacity',
  });

  document.body.appendChild(clone);

  const deltaX =
    targetRect.left + targetRect.width / 2 - (sourceRect.left + sourceRect.width / 2);
  const deltaY =
    targetRect.top + targetRect.height / 2 - (sourceRect.top + sourceRect.height / 2);

  let cleanedUp = false;
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  let animation: Animation | null = null;

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;

    if (fallbackTimer !== null) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    if (animation) {
      animation.onfinish = null;
      animation.oncancel = null;
      try {
        animation.cancel();
      } catch {
        // Ignore if animation is already finished or unsupported
      }
      animation = null;
    }
    if (clone.parentNode) {
      clone.parentNode.removeChild(clone);
    }
  };

  const finishFlight = () => {
    cleanup();
    onFinish?.();
  };

  try {
    animation = clone.animate(
      [
        {
          transform: 'translate3d(0, 0, 0) scale(1)',
          opacity: 0.95,
        },
        {
          transform: `translate3d(${deltaX * 0.55}px, ${deltaY * 0.55 - 24}px, 0) scale(0.62)`,
          opacity: 0.85,
          offset: 0.5,
        },
        {
          transform: `translate3d(${deltaX}px, ${deltaY}px, 0) scale(0.18)`,
          opacity: 0.15,
        },
      ],
      {
        duration: FLYING_ANIMATION_DURATION_MS,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'forwards',
      },
    );

    animation.onfinish = finishFlight;
    animation.oncancel = finishFlight;
    fallbackTimer = setTimeout(finishFlight, FLYING_ANIMATION_DURATION_MS + 100);
  } catch {
    cleanup();
    return null;
  }

  return cleanup;
}
