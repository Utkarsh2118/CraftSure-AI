'use client';

import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useCallback,
} from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  Package,
  ShoppingBag,
  User,
  ShieldCheck,
  BarChart3,
  Settings,
  LogOut,
  Menu,
  X,
  Sparkles,
} from 'lucide-react';
import type { ArtisanProfile } from '@craftsure/shared-types';
import { useAuth } from '@/lib/auth/AuthContext';
import { Badge } from '@/components/ui/Badge/Badge';
import styles from './ArtisanShell.module.css';

interface ArtisanStudioContextValue {
  readonly artisanProfile: ArtisanProfile;
  readonly refreshStudioProfile?: (() => Promise<void>) | undefined;
}

const ArtisanStudioContext = createContext<ArtisanStudioContextValue | null>(null);

export function ArtisanStudioProvider({
  artisanProfile,
  refreshStudioProfile,
  children,
}: {
  artisanProfile: ArtisanProfile;
  refreshStudioProfile?: (() => Promise<void>) | undefined;
  children: React.ReactNode;
}) {
  return (
    <ArtisanStudioContext.Provider value={{ artisanProfile, refreshStudioProfile }}>
      {children}
    </ArtisanStudioContext.Provider>
  );
}

export function useArtisanStudio(): ArtisanStudioContextValue | null {
  return useContext(ArtisanStudioContext);
}

interface NavItem {
  readonly label: string;
  readonly href: string;
  readonly icon: React.ComponentType<{ size?: number; 'aria-hidden'?: boolean }>;
  readonly enabled: boolean;
}

const NAV_ITEMS: readonly NavItem[] = [
  { label: 'Overview', href: '/artisan/dashboard', icon: LayoutDashboard, enabled: true },
  { label: 'Products', href: '/artisan/dashboard/products', icon: Package, enabled: true },
  { label: 'Orders', href: '/artisan/dashboard/orders', icon: ShoppingBag, enabled: true },
  { label: 'Profile', href: '/artisan/dashboard/profile', icon: User, enabled: true },
  { label: 'Verification', href: '/artisan/dashboard/verification', icon: ShieldCheck, enabled: true },
  { label: 'Analytics', href: '/artisan/dashboard/analytics', icon: BarChart3, enabled: true },
  { label: 'Settings', href: '/artisan/dashboard/settings', icon: Settings, enabled: true },
];

export interface ArtisanShellProps {
  readonly artisanProfile: ArtisanProfile;
  readonly children: React.ReactNode;
}

export function ArtisanShell({ artisanProfile, children }: ArtisanShellProps) {
  const pathname = usePathname() || '/artisan/dashboard';
  const router = useRouter();
  const { signOut } = useAuth();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const sidebarRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  const closeMobileNav = useCallback(() => {
    setMobileNavOpen(false);
  }, []);

  useEffect(() => {
    if (!mobileNavOpen) {
      if (wasOpenRef.current) {
        menuButtonRef.current?.focus();
      }
      wasOpenRef.current = false;
      return;
    }

    wasOpenRef.current = true;
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeMobileNav();
        return;
      }

      if (event.key === 'Tab' && sidebarRef.current) {
        const focusable = Array.from(
          sidebarRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusable.length === 0) return;

        const first = focusable[0]!;
        const last = focusable[focusable.length - 1]!;
        const active = document.activeElement as HTMLElement | null;

        if (event.shiftKey) {
          if (!active || active === first || !sidebarRef.current.contains(active)) {
            event.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !sidebarRef.current.contains(active)) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileNavOpen, closeMobileNav]);

  const handleSignOut = async () => {
    setIsSigningOut(true);
    try {
      await signOut();
      router.replace('/auth/sign-in');
    } finally {
      setIsSigningOut(false);
    }
  };

  const isRouteActive = (href: string): boolean => {
    if (href === '/artisan/dashboard') {
      return pathname === '/artisan/dashboard';
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <div className={styles.shell}>
      {/* Mobile top bar */}
      <header className={styles.mobileHeader}>
        <button
          ref={menuButtonRef}
          type="button"
          className={styles.menuButton}
          aria-label="Open artisan studio navigation"
          aria-expanded={mobileNavOpen}
          aria-controls="artisan-sidebar-nav"
          onClick={() => setMobileNavOpen(true)}
        >
          <Menu size={22} aria-hidden={true} />
        </button>

        <div className={styles.mobileBrand}>
          <span className={styles.brandMark}>CraftSure</span>
          <span className={styles.brandSub}>Artisan Studio</span>
        </div>

        <Badge variant="gi">Verified</Badge>
      </header>

      {/* Backdrop for mobile drawer */}
      {mobileNavOpen && (
        <div
          className={styles.backdrop}
          aria-hidden="true"
          onClick={closeMobileNav}
        />
      )}

      {/* Sidebar */}
      <aside
        ref={sidebarRef}
        id="artisan-sidebar-nav"
        className={`${styles.sidebar} ${mobileNavOpen ? styles.sidebarOpen : ''}`}
        aria-label="Artisan Studio Sidebar"
      >
        <div className={styles.sidebarTop}>
          <div className={styles.brandRow}>
            <div className={styles.brandLockup}>
              <span className={styles.brandEyebrow}>
                <Sparkles size={13} aria-hidden={true} /> Artisan Studio
              </span>
              <span className={styles.brandTitle}>CraftSure AI</span>
            </div>
            <button
              ref={closeButtonRef}
              type="button"
              className={styles.closeButton}
              aria-label="Close artisan studio navigation"
              onClick={closeMobileNav}
            >
              <X size={20} aria-hidden={true} />
            </button>
          </div>

          <div className={styles.workshopCard}>
            <p className={styles.workshopName}>{artisanProfile.shopName}</p>
            <p className={styles.workshopLocation}>
              {artisanProfile.location.city}, {artisanProfile.location.state}
            </p>
            <div className={styles.workshopBadges}>
              <Badge variant="status">Approved</Badge>
              <Badge variant="category">
                {artisanProfile.verificationTier.replace(/_/g, ' ')}
              </Badge>
            </div>
          </div>

          <nav aria-label="Artisan Studio navigation" className={styles.nav}>
            <ul className={styles.navList}>
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = item.enabled && isRouteActive(item.href);

                if (!item.enabled) {
                  return (
                    <li key={item.href}>
                      <span
                        className={`${styles.navItem} ${styles.navItemDisabled}`}
                        aria-disabled="true"
                      >
                        <Icon size={18} aria-hidden={true} />
                        <span className={styles.navLabel}>{item.label}</span>
                        <span className={styles.soonTag}>Soon</span>
                      </span>
                    </li>
                  );
                }

                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className={`${styles.navItem} ${active ? styles.navItemActive : ''}`}
                      aria-current={active ? 'page' : undefined}
                      onClick={closeMobileNav}
                    >
                      <Icon size={18} aria-hidden={true} />
                      <span className={styles.navLabel}>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>

        <div className={styles.sidebarFooter}>
          <button
            type="button"
            className={styles.logoutButton}
            onClick={() => void handleSignOut()}
            disabled={isSigningOut}
          >
            <LogOut size={17} aria-hidden={true} />
            <span>{isSigningOut ? 'Signing out...' : 'Sign out'}</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main id="main-content" className={styles.main}>
        <div className={styles.contentInner}>{children}</div>
      </main>
    </div>
  );
}
