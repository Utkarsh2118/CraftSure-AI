
'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Search, Heart, ShoppingBag, Menu, X } from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';
import styles from './Header.module.css';

export function Header() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { user, profile, artisanProfile, signOut } = useAuth();

  const isAdmin =
    profile?.role === 'store_admin' ||
    profile?.role === 'platform_admin';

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
          >
            <ShoppingBag size={20} aria-hidden="true" />
          </Link>

          {/* Admin Button - Next to Sign In */}
          <Link href="/admin" className={styles.adminLink}>
            Admin
          </Link>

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
            onClick={() => setMobileMenuOpen(false)}
          >
            Browse
          </Link>

          <Link
            href="/districts"
            className={styles.navLink}
            onClick={() => setMobileMenuOpen(false)}
          >
            Districts
          </Link>

          <Link
            href="/crafts"
            className={styles.navLink}
            onClick={() => setMobileMenuOpen(false)}
          >
            Crafts
          </Link>

          {isApprovedArtisan && (
            <Link
              href="/artisan/dashboard"
              className={styles.navLink}
              onClick={() => setMobileMenuOpen(false)}
            >
              Artisan Studio
            </Link>
          )}

          {showApplyLink && (
            <Link
              href="/artisan/apply"
              className={styles.navLink}
              onClick={() => setMobileMenuOpen(false)}
            >
              Sell with Us
            </Link>
          )}

          <Link
            href="/about"
            className={styles.navLink}
            onClick={() => setMobileMenuOpen(false)}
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

          <Link
            href="/admin"
            className={styles.adminLink}
            onClick={() => setMobileMenuOpen(false)}
          >
            Admin
          </Link>

          {!isSignedIn ? (
            <Link
              href="/auth/sign-in"
              className={styles.signIn}
              onClick={() => setMobileMenuOpen(false)}
            >
              Sign in
            </Link>
          ) : (
            <button
              type="button"
              className={styles.signOutBtn}
              onClick={() => {
                setMobileMenuOpen(false);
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


