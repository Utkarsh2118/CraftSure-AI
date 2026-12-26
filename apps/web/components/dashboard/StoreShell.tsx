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
  Layers,
  Boxes,
  ShoppingBag,
  Users,
  ShieldCheck,
  Settings,
  LogOut,
  Menu,
  X,
  Store,
} from 'lucide-react';
import type { StoreMembershipSummary, StoreMemberRole } from '@/lib/api/client';
import { useAuth } from '@/lib/auth/AuthContext';
import { Badge } from '@/components/ui/Badge/Badge';
import styles from './StoreShell.module.css';

interface StoreStudioContextValue {
  readonly stores: readonly StoreMembershipSummary[];
  readonly activeStore: StoreMembershipSummary;
  readonly setActiveStoreId: (storeId: string) => void;
  readonly refreshStores: () => Promise<void>;
}

const StoreStudioContext = createContext<StoreStudioContextValue | null>(null);

export function StoreStudioProvider({
  stores,
  activeStore,
  setActiveStoreId,
  refreshStores,
  children,
}: {
  stores: readonly StoreMembershipSummary[];
  activeStore: StoreMembershipSummary;
  setActiveStoreId: (storeId: string) => void;
  refreshStores: () => Promise<void>;
  children: React.ReactNode;
}) {
  return (
    <StoreStudioContext.Provider value={{ stores, activeStore, setActiveStoreId, refreshStores }}>
      {children}
    </StoreStudioContext.Provider>
  );
}

export function useStoreStudio(): StoreStudioContextValue | null {
  return useContext(StoreStudioContext);
}

interface StoreNavItem {
  readonly label: string;
  readonly href: string;
  readonly icon: React.ComponentType<{ size?: number; 'aria-hidden'?: boolean }>;
  readonly allowedRoles: readonly StoreMemberRole[];
}

const STORE_NAV_ITEMS: readonly StoreNavItem[] = [
  {
    label: 'Overview',
    href: '/store/dashboard',
    icon: LayoutDashboard,
    allowedRoles: ['owner', 'manager', 'staff'],
  },
  {
    label: 'Products',
    href: '/store/dashboard/products',
    icon: Package,
    allowedRoles: ['owner', 'manager', 'staff'],
  },
  {
    label: 'Artisan Listings',
    href: '/store/dashboard/listings',
    icon: Layers,
    allowedRoles: ['owner', 'manager', 'staff'],
  },
  {
    label: 'Inventory',
    href: '/store/dashboard/inventory',
    icon: Boxes,
    allowedRoles: ['owner', 'manager', 'staff'],
  },
  {
    label: 'Orders',
    href: '/store/dashboard/orders',
    icon: ShoppingBag,
    allowedRoles: ['owner', 'manager', 'staff'],
  },
  {
    label: 'Members',
    href: '/store/dashboard/members',
    icon: Users,
    allowedRoles: ['owner', 'manager'],
  },
  {
    label: 'Authorizations',
    href: '/store/dashboard/authorizations',
    icon: ShieldCheck,
    allowedRoles: ['owner', 'manager'],
  },
  {
    label: 'Settings',
    href: '/store/dashboard/settings',
    icon: Settings,
    allowedRoles: ['owner'],
  },
];

export interface StoreShellProps {
  readonly stores: readonly StoreMembershipSummary[];
  readonly activeStore: StoreMembershipSummary;
  readonly onSelectStore: (storeId: string) => void;
  readonly children: React.ReactNode;
}

export function StoreShell({
  stores,
  activeStore,
  onSelectStore,
  children,
}: StoreShellProps) {
  const pathname = usePathname() || '/store/dashboard';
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
            'a[href], button:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusable.length === 0) return;
        const first = focusable[0]!;
        const last = focusable[focusable.length - 1]!;
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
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

  const visibleNavItems = STORE_NAV_ITEMS.filter((item) =>
    item.allowedRoles.includes(activeStore.memberRole),
  );

  return (
    <div className={styles.shell}>
      <header className={styles.mobileHeader}>
        <div className={styles.mobileBrand}>
          <Store size={18} aria-hidden={true} />
          <span className={styles.mobileBrandTitle}>{activeStore.name}</span>
        </div>
        <button
          ref={menuButtonRef}
          type="button"
          className={styles.menuButton}
          onClick={() => setMobileNavOpen(true)}
          aria-label="Open store navigation"
          aria-expanded={mobileNavOpen}
          aria-controls="store-sidebar-nav"
        >
          <Menu size={20} aria-hidden={true} />
          <span>Menu</span>
        </button>
      </header>

      {mobileNavOpen && (
        <div
          className={styles.backdrop}
          aria-hidden="true"
          onClick={closeMobileNav}
        />
      )}

      <aside
        ref={sidebarRef}
        id="store-sidebar-nav"
        className={`${styles.sidebar} ${mobileNavOpen ? styles.sidebarOpen : ''}`}
        aria-label="Store Admin Workspace"
      >
        <div className={styles.sidebarTop}>
          <div className={styles.brandRow}>
            <div className={styles.brandLockup}>
              <span className={styles.brandEyebrow}>
                <Store size={13} aria-hidden={true} /> Store Studio
              </span>
              <span className={styles.brandName}>CraftSure AI</span>
            </div>
            <button
              ref={closeButtonRef}
              type="button"
              className={styles.closeButton}
              onClick={closeMobileNav}
              aria-label="Close store navigation"
            >
              <X size={18} aria-hidden={true} />
            </button>
          </div>

          <div className={styles.storeCard}>
            <div className={styles.storeHeader}>
              <strong className={styles.storeTitle}>{activeStore.name}</strong>
              <Badge variant="status">{activeStore.memberRole}</Badge>
            </div>
            <p className={styles.storeLocation}>
              {activeStore.locationCity}, {activeStore.locationState}
            </p>
            {stores.length > 1 && (
              <div className={styles.selectorWrap}>
                <label htmlFor="active-store-select" className={styles.selectorLabel}>
                  Switch Active Store
                </label>
                <select
                  id="active-store-select"
                  className={styles.selector}
                  value={activeStore.storeId}
                  onChange={(e) => {
                    onSelectStore(e.target.value);
                    closeMobileNav();
                  }}
                >
                  {stores.map((s) => (
                    <option key={s.storeId} value={s.storeId}>
                      {s.name} ({s.memberRole})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <nav className={styles.nav} aria-label="Store navigation">
            {visibleNavItems.map((item) => {
              const Icon = item.icon;
              const isActive =
                item.href === '/store/dashboard'
                  ? pathname === '/store/dashboard'
                  : pathname === item.href || pathname.startsWith(`${item.href}/`);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`${styles.navLink} ${isActive ? styles.navLinkActive : ''}`}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={closeMobileNav}
                >
                  <Icon size={18} aria-hidden={true} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className={styles.sidebarFooter}>
          <Link href="/browse" className={styles.storefrontLink}>
            View Public Storefront
          </Link>
          <button
            type="button"
            className={styles.logoutButton}
            onClick={() => void handleSignOut()}
            disabled={isSigningOut}
          >
            <LogOut size={16} aria-hidden={true} />
            <span>{isSigningOut ? 'Signing out...' : 'Sign Out'}</span>
          </button>
        </div>
      </aside>

      <div className={styles.contentWrap}>
        <main id="main-content" className={styles.main}>
          {children}
        </main>
      </div>
    </div>
  );
}
