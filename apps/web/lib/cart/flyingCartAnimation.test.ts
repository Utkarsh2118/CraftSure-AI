import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  animateProductToCart,
  findProductThumbnail,
  FLYING_ANIMATION_DURATION_MS,
  getActiveCartFlightCount,
  prepareCartFlight,
} from './flyingCartAnimation';

describe('findProductThumbnail', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('resolves the thumbnail strictly within the clicked product card', () => {
    document.body.innerHTML = `
      <article data-product-card="true" data-product-id="p-1">
        <img src="/a.jpg" data-product-thumbnail="true" />
        <button id="btn-1">Add</button>
      </article>
      <article data-product-card="true" data-product-id="p-2">
        <img src="/b.jpg" data-product-thumbnail="true" />
        <button id="btn-2">Add</button>
      </article>
    `;

    const thumb = findProductThumbnail(document.getElementById('btn-2'), 'p-2');
    expect(thumb?.getAttribute('src')).toBe('/b.jpg');
  });

  it('never falls back to an unrelated global thumbnail when card image is missing', () => {
    document.body.innerHTML = `
      <article data-product-card="true" data-product-id="p-1">
        <img src="/a.jpg" data-product-thumbnail="true" />
      </article>
      <article data-product-card="true" data-product-id="p-2">
        <button id="btn-2">Add</button>
      </article>
    `;

    expect(findProductThumbnail(document.getElementById('btn-2'), 'p-2')).toBeNull();
    expect(findProductThumbnail(null, 'p-1')).toBeNull();
  });

  it('resolves the thumbnail inside a product detail container', () => {
    document.body.innerHTML = `
      <div data-product-detail="true" data-product-id="p-detail">
        <div><img src="/detail.jpg" data-product-thumbnail="true" /></div>
        <div><button id="detail-btn">Add</button></div>
      </div>
    `;

    const thumb = findProductThumbnail(document.getElementById('detail-btn'), 'p-detail');
    expect(thumb?.getAttribute('src')).toBe('/detail.jpg');
  });
});

describe('prepareCartFlight state machine', () => {
  it('increments on prepare and settles idempotently on complete or cancel', () => {
    expect(getActiveCartFlightCount()).toBe(0);

    const f1 = prepareCartFlight();
    const f2 = prepareCartFlight();
    expect(getActiveCartFlightCount()).toBe(2);

    f1.complete();
    f1.complete(); // idempotent
    expect(getActiveCartFlightCount()).toBe(1);

    const cleanupSpy = vi.fn();
    f2.commit(cleanupSpy);
    f2.cancel();
    f2.cancel(); // idempotent
    expect(cleanupSpy).toHaveBeenCalledTimes(1);
    expect(getActiveCartFlightCount()).toBe(0);
  });
});

describe('animateProductToCart', () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    document.body.innerHTML = '';
    vi.useFakeTimers();
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    window.matchMedia = originalMatchMedia;
    document.body.innerHTML = '';
  });

  it('creates a floating clone, animates to target, invokes onFinish, and removes clone', () => {
    const img = document.createElement('img');
    img.src = 'https://example.com/craft.jpg';
    img.getBoundingClientRect = () =>
      ({ top: 100, left: 50, width: 120, height: 90, right: 170, bottom: 190 }) as DOMRect;

    const target = document.createElement('a');
    target.setAttribute('data-cart-target', 'header-cart');
    target.getBoundingClientRect = () =>
      ({ top: 12, left: 900, width: 40, height: 40, right: 940, bottom: 52 }) as DOMRect;

    document.body.appendChild(img);
    document.body.appendChild(target);

    let capturedAnim: { onfinish: (() => void) | null; oncancel: (() => void) | null; cancel: ReturnType<typeof vi.fn> } | null =
      null;
    Object.defineProperty(HTMLImageElement.prototype, 'animate', {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation(() => {
        capturedAnim = { onfinish: null, oncancel: null, cancel: vi.fn() };
        return capturedAnim;
      }),
    });

    const onFinish = vi.fn();
    const cleanup = animateProductToCart(img, onFinish);
    expect(cleanup).not.toBeNull();

    const clone = document.querySelector<HTMLImageElement>('[data-flying-clone="true"]');
    expect(clone).not.toBeNull();
    expect(clone?.style.pointerEvents).toBe('none');
    expect(clone?.style.position).toBe('fixed');

    const animateCalls = (HTMLImageElement.prototype.animate as ReturnType<typeof vi.fn>).mock.calls;
    expect(animateCalls[0]?.[1]?.duration).toBe(FLYING_ANIMATION_DURATION_MS);

    capturedAnim!.onfinish?.();
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-flying-clone="true"]')).toBeNull();
  });

  it('returns null when elements are missing, zero-sized, WAAPI unavailable, or reduced-motion is active', () => {
    expect(animateProductToCart(null)).toBeNull();

    const img = document.createElement('img');
    img.src = 'https://example.com/craft.jpg';
    img.getBoundingClientRect = () =>
      ({ top: 0, left: 0, width: 0, height: 0, right: 0, bottom: 0 }) as DOMRect;

    const target = document.createElement('a');
    target.setAttribute('data-cart-target', 'header-cart');
    target.getBoundingClientRect = () =>
      ({ top: 10, left: 10, width: 40, height: 40, right: 50, bottom: 50 }) as DOMRect;

    document.body.appendChild(img);
    document.body.appendChild(target);

    // Zero-size source rect
    expect(animateProductToCart(img)).toBeNull();

    // Valid rect, but Element.animate unavailable
    img.getBoundingClientRect = () =>
      ({ top: 100, left: 50, width: 120, height: 90, right: 170, bottom: 190 }) as DOMRect;
    Object.defineProperty(HTMLImageElement.prototype, 'animate', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    expect(animateProductToCart(img)).toBeNull();

    // Reduced motion
    Object.defineProperty(HTMLImageElement.prototype, 'animate', {
      configurable: true,
      writable: true,
      value: vi.fn(),
    });
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    expect(animateProductToCart(img)).toBeNull();
  });
});
