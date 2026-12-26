
'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Search, Heart, ShoppingBag, Menu, X } from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';
import { useCartStore } from '@/lib/store/cart';
import {
  getActiveCartFlightCount,
  subscribeToCartFlights,
} from '@/lib/cart/flyingCartAnimation';
import styles from './Header.module.css';

const BADGE_BOUNCE_DURATION_MS = 450;

function getStoreCartTotal(): number {
  return useCartStore
    .getState()
    .items.reduce((sum, item) => sum + item.quantity, 0);
}

export function Header() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [badgeState, setBadgeState] = useState<{ total: number; bouncing: boolean }>(() => ({
    total: getStoreCartTotal(),
    bouncing: false,
  }));
  const displayedTotalRef = useRef(badgeState.total);
  const bounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const clearBounceTimer = () => {
      if (bounceTimerRef.current) {
        clearTimeout(bounceTimerRef.current);
        bounceTimerRef.current = null;
      }
    };

    const syncBadge = () => {
      const storeTotal = getStoreCartTotal();
      const activeFlights = getActiveCartFlightCount();
      const prevTotal = displayedTotalRef.current;

      if (activeFlights > 0 && storeTotal >= prevTotal) {
        return;
      }
      if (storeTotal === prevTotal) {
        return;
      }

      const increased = storeTotal > prevTotal;
      displayedTotalRef.current = storeTotal;
      clearBounceTimer();

      if (increased) {
        bounceTimerRef.current = setTimeout(() => {
          bounceTimerRef.current = null;
          setBadgeState((curr) => (curr.bouncing ? { ...curr, bouncing: false } : curr));
        }, BADGE_BOUNCE_DURATION_MS);
      }

      setBadgeState({ total: storeTotal, bouncing: increased });
    };

    const unsubCart = useCartStore.subscribe(syncBadge);
    const unsubFlights = subscribeToCartFlights(syncBadge);
    syncBadge();

    return () => {
      unsubCart();
      unsubFlights();
      clearBounceTimer();
    };
  }, []);

  const displayedTotal = badgeState.total;
  const isBouncing = badgeState.bouncing;
  const badgeText = displayedTotal > 99 ? '99+' : String(displayedTotal);

  const { user, profile, artisanProfile, signOut } = useAuth();

  const isPlatformAdmin = profile?.role === 'platform_admin';
  const isStoreAdmin = profile?.role === 'store_admin';
  const isAdmin = isPlatformAdmin || isStoreAdmin;

  const isApprovedArtisan =
    profile?.role === 'artisan' &&
    artisanProfile?.approvalStatus === 'approved';

  const showApplyLink = !isAdmin && !isApprovedArtisan;

  const displayName =
    profile?.displayName?.split(' ')[0] ??
    (user?.user_metadata?.['full_name'] as string | undefined)?.split(' ')[0] ??
    user?.email?.split('@')[0] ??
    'Account';

  const isSignedIn = !!profile || !!user;

  const closeMobileMenu = () => setMobileMenuOpen(false);

  useEffect(() => {
    if (!mobileMenuOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileMenuOpen]);

  return (
    <header className={styles.header} role="banner">
      <div className={styles.inner}>

        {/* Brand */}
        <Link
          href="/"
          className={styles.brand}
          aria-label="CraftSure AI — Go to homepage"
        >
          <span className={styles.brandName}>CraftSure</span>
          <span className={styles.brandAi} aria-hidden="true">
            AI
          </span>
        </Link>

        {/* Desktop Navigation */}
        <nav className={styles.nav} aria-label="Main navigation">
          <Link href="/browse" className={styles.navLink}>
            Browse
          </Link>

          <Link href="/districts" className={styles.navLink}>
            Districts
          </Link>

          <Link href="/crafts" className={styles.navLink}>
            Crafts
          </Link>

          {isApprovedArtisan && (
            <Link href="/artisan/dashboard" className={styles.navLink}>
              Artisan Studio
            </Link>
          )}

          {showApplyLink && (
            <Link href="/artisan/apply" className={styles.navLink}>
              Sell with Us
            </Link>
          )}

          <Link href="/about" className={styles.navLink}>
            About
          </Link>

          {isSignedIn && (
            <Link href="/orders" className={styles.navLink}>
              My Orders
            </Link>
          )}
        </nav>

        {/* Header Actions */}
        <div className={styles.actions}>
          <Link
            href="/search"
            className={styles.iconButton}
            aria-label="Search products"
          >
            <Search size={20} aria-hidden="true" />
          </Link>

          <Link
            href="/saved"
            className={styles.iconButton}
            aria-label="Saved items"
          >
            <Heart size={20} aria-hidden="true" />
          </Link>

          <Link
            href="/cart"
            className={styles.iconButton}
            aria-label="Shopping cart"
            data-cart-target="header-cart"
          >
            <ShoppingBag size={20} aria-hidden="true" />
            {displayedTotal > 0 && (
              <span
                className={`${styles.cartBadge} ${isBouncing ? styles.cartBadgeBounce : ''}`}
                data-testid="cart-badge"
                aria-label={`${displayedTotal} items in cart`}
              >
                {badgeText}
              </span>
            )}
          </Link>

          {isPlatformAdmin && (
            <Link href="/admin" className={styles.adminLink}>
              Admin
            </Link>
          )}

          {isStoreAdmin && (
            <Link href="/store/dashboard" className={styles.adminLink}>
              Store Studio
            </Link>
          )}

          {isSignedIn ? (
            <div className={styles.userProfile}>
              <span className={styles.userName}>{displayName}</span>

              <button
                type="button"
                onClick={() => void signOut()}
                className={styles.signOutBtn}
                aria-label="Sign out"
              >
                Sign out
              </button>
            </div>
          ) : (
            <Link href="/auth/sign-in" className={styles.signIn}>
              Sign in
            </Link>
          )}
        </div>

        {/* Mobile Menu Button */}
        <button
          type="button"
          className={styles.menuButton}
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
          aria-expanded={mobileMenuOpen}
          aria-controls="mobile-nav"
        >
          {mobileMenuOpen ? <X size={22} /> : <Menu size={22} />}
        </button>
      </div>

      {/* Mobile Navigation */}
      {mobileMenuOpen && (
        <nav
          id="mobile-nav"
          className={styles.mobileMenu}
          aria-label="Mobile navigation"
        >
          <Link
            href="/browse"
            className={styles.navLink}
            onClick={closeMobileMenu}
          >
            Browse
          </Link>

          <Link
            href="/districts"
            className={styles.navLink}
            onClick={closeMobileMenu}
          >
            Districts
          </Link>

          <Link
            href="/crafts"
            className={styles.navLink}
            onClick={closeMobileMenu}
          >
            Crafts
          </Link>

          {isApprovedArtisan && (
            <Link
              href="/artisan/dashboard"
              className={styles.navLink}
              onClick={closeMobileMenu}
            >
              Artisan Studio
            </Link>
          )}

          {showApplyLink && (
            <Link
              href="/artisan/apply"
              className={styles.navLink}
              onClick={closeMobileMenu}
            >
              Sell with Us
            </Link>
          )}

          <Link
            href="/about"
            className={styles.navLink}
            onClick={closeMobileMenu}
          >
            About
          </Link>

          {isSignedIn && (
            <Link
              href="/orders"
              className={styles.navLink}
              onClick={() => setMobileMenuOpen(false)}
            >
              My Orders
            </Link>
          )}

          {isPlatformAdmin && (
            <Link
              href="/admin"
              className={styles.adminLink}
              onClick={closeMobileMenu}
            >
              Admin
            </Link>
          )}

          {isStoreAdmin && (
            <Link
              href="/store/dashboard"
              className={styles.adminLink}
              onClick={closeMobileMenu}
            >
              Store Studio
            </Link>
          )}

          {!isSignedIn ? (
            <Link
              href="/auth/sign-in"
              className={styles.signIn}
              onClick={closeMobileMenu}
            >
              Sign in
            </Link>
          ) : (
            <button
              type="button"
              className={styles.signOutBtn}
              onClick={() => {
                closeMobileMenu();
                void signOut();
              }}
            >
              Sign out
            </button>
          )}
        </nav>
      )}
    </header>
  );
}
