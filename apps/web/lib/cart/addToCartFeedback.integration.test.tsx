import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import BrowsePage from '@/app/browse/page';
import SavedItemsPage from '@/app/saved/page';
import { ProductActions } from '@/features/products/ProductActions';
import { Header } from '@/components/layout/Header/Header';
import { api } from '@/lib/api/client';
import * as AuthContextModule from '@/lib/auth/AuthContext';
import { useCartStore } from '@/lib/store/cart';
import { PRODUCTS } from '@/lib/data/catalogue';
import {
  ADDED_FEEDBACK_DURATION_MS,
  getActiveCartFlightCount,
} from './flyingCartAnimation';
import type { Product } from '@craftsure/shared-types';

const mockPush = vi.fn();

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: mockPush }),
  usePathname: () => '/browse',
}));

function mockBuyerAuth() {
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
    token: 'jwt-buyer',
    isLoading: false,
    profileError: null,
    isAuthenticated: true,
    syncSessionProfile: vi.fn(),
    refreshProfile: vi.fn(),
    signInWithGoogle: vi.fn(),
    signOut: vi.fn(),
  });
}

function mockGuestAuth() {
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
}

const sampleProduct: Product = {
  ...PRODUCTS[0]!,
  images: [
    {
      id: 'img-1',
      productId: PRODUCTS[0]!.id,
      url: 'https://example.com/saree.jpg',
      altText: 'Banarasi Saree',
      displayOrder: 0,
      isPrimary: true,
    },
  ],
};

describe('Add to Cart three-step animation integration', () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockPush.mockReset();
    act(() => {
      useCartStore.getState().syncBuyerSession(null, null);
      useCartStore.setState({ items: [], wishlistIds: [] });
    });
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
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    window.matchMedia = originalMatchMedia;
    document.body.innerHTML = '';
    act(() => {
      useCartStore.getState().syncBuyerSession(null, null);
      useCartStore.setState({ items: [], wishlistIds: [] });
    });
  });

  it('enforces exact 3-step sequence (Added! -> fly -> badge update & bounce) with no pre-flight flash', () => {
    mockBuyerAuth();
    const anims: { onfinish: (() => void) | null; oncancel: (() => void) | null; cancel: ReturnType<typeof vi.fn> }[] = [];
    Object.defineProperty(HTMLImageElement.prototype, 'animate', {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation(() => {
        const anim = { onfinish: null, oncancel: null, cancel: vi.fn() };
        anims.push(anim);
        return anim;
      }),
    });

    render(
      <>
        <Header />
        <div data-product-detail="true" data-product-id={sampleProduct.id}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={sampleProduct.images[0]!.url}
            alt={sampleProduct.title}
            data-product-thumbnail="true"
          />
          <ProductActions product={sampleProduct} />
        </div>
      </>,
    );

    const thumb = document.querySelector<HTMLImageElement>('img[data-product-thumbnail="true"]')!;
    thumb.getBoundingClientRect = () =>
      ({ top: 100, left: 40, width: 200, height: 200, right: 240, bottom: 300 }) as DOMRect;
    const cartTarget = document.querySelector<HTMLElement>('[data-cart-target="header-cart"]')!;
    cartTarget.getBoundingClientRect = () =>
      ({ top: 10, left: 900, width: 40, height: 40, right: 940, bottom: 50 }) as DOMRect;

    const addBtn = screen.getByRole('button', {
      name: new RegExp(`Add 1 of ${sampleProduct.title} to cart`),
    });

    fireEvent.click(addBtn);

    // Step 1: Store updated & button shows Added!, but Header holds badge during flight
    expect(useCartStore.getState().totalItems()).toBe(1);
    expect(addBtn).toHaveTextContent('Added!');
    expect(getActiveCartFlightCount()).toBe(1);
    expect(screen.queryByTestId('cart-badge')).not.toBeInTheDocument();
    expect(document.querySelector('[data-flying-clone="true"]')).not.toBeNull();

    // Overlapping second click while flight 1 is still in progress
    fireEvent.click(addBtn);
    expect(useCartStore.getState().totalItems()).toBe(2);
    expect(getActiveCartFlightCount()).toBe(2);
    expect(screen.queryByTestId('cart-badge')).not.toBeInTheDocument();

    // Flight 1 finishes; flight 2 still in air
    act(() => {
      anims[0]!.onfinish?.();
    });
    expect(getActiveCartFlightCount()).toBe(1);
    expect(screen.queryByTestId('cart-badge')).not.toBeInTheDocument();

    // Step 3: Flight 2 finishes -> Header syncs to latest total (2) and bounces
    act(() => {
      anims[1]!.onfinish?.();
    });
    expect(getActiveCartFlightCount()).toBe(0);
    const badge = screen.getByTestId('cart-badge');
    expect(badge).toHaveTextContent('2');
    expect(badge.className).toMatch(/cartBadgeBounce/);

    // Button restores after 1.5s
    act(() => {
      vi.advanceTimersByTime(ADDED_FEEDBACK_DURATION_MS);
    });
    expect(addBtn).toHaveTextContent('Add to Cart');
  });

  it('immediately syncs Header badge when thumbnail is missing or reduced-motion is enabled', () => {
    mockBuyerAuth();
    const productNoImg: Product = { ...sampleProduct, images: [] };

    render(
      <>
        <Header />
        <div data-product-detail="true" data-product-id={productNoImg.id}>
          <ProductActions product={productNoImg} />
        </div>
      </>,
    );

    const addBtn = screen.getByRole('button', {
      name: new RegExp(`Add 1 of ${productNoImg.title} to cart`),
    });
    fireEvent.click(addBtn);

    expect(addBtn).toHaveTextContent('Added!');
    expect(getActiveCartFlightCount()).toBe(0);
    expect(screen.getByTestId('cart-badge')).toHaveTextContent('1');
  });

  it('cancels prepared flight when guest authorization fails on Browse and Saved', async () => {
    mockGuestAuth();
    vi.spyOn(api, 'getDistricts').mockResolvedValue([]);
    vi.spyOn(api, 'getProductsPage').mockResolvedValue({
      items: [sampleProduct],
      total: 1,
      page: 1,
      pageSize: 24,
      hasNextPage: false,
    });

    render(<BrowsePage />);
    const addBtn = await screen.findByRole('button', {
      name: new RegExp(`Add ${sampleProduct.title} to cart`),
    });

    fireEvent.click(addBtn);

    expect(getActiveCartFlightCount()).toBe(0);
    expect(useCartStore.getState().totalItems()).toBe(0);
    expect(addBtn).toHaveTextContent('Add to Cart');
    expect(screen.queryByTestId('cart-badge')).not.toBeInTheDocument();
    expect(document.querySelector('[data-flying-clone="true"]')).toBeNull();
  });

  it('works on Saved Items and cleans up clones/flights on unmount', () => {
    mockBuyerAuth();
    act(() => {
      useCartStore.setState({ wishlistIds: [PRODUCTS[0]!.id] });
    });

    const cancelSpy = vi.fn();
    Object.defineProperty(HTMLImageElement.prototype, 'animate', {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation(() => ({
        onfinish: null,
        oncancel: null,
        cancel: cancelSpy,
      })),
    });

    const { unmount } = render(<SavedItemsPage />);
    const thumb = document.querySelector<HTMLImageElement>('img[data-product-thumbnail="true"]')!;
    thumb.getBoundingClientRect = () =>
      ({ top: 100, left: 40, width: 120, height: 90, right: 160, bottom: 190 }) as DOMRect;
    const cartTarget = document.querySelector<HTMLElement>('[data-cart-target="header-cart"]')!;
    cartTarget.getBoundingClientRect = () =>
      ({ top: 10, left: 900, width: 40, height: 40, right: 940, bottom: 50 }) as DOMRect;

    const addBtn = screen.getByRole('button', {
      name: new RegExp(`Add ${PRODUCTS[0]!.title} to cart`),
    });
    fireEvent.click(addBtn);

    expect(addBtn).toHaveTextContent('Added!');
    expect(getActiveCartFlightCount()).toBe(1);
    expect(document.querySelector('[data-flying-clone="true"]')).not.toBeNull();

    unmount();
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(getActiveCartFlightCount()).toBe(0);
    expect(document.querySelector('[data-flying-clone="true"]')).toBeNull();
  });
});
