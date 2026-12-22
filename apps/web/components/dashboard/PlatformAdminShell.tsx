'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  Users,
  Award,
  Store,
  Package,
  ShieldCheck,
  ShoppingBag,
  FileText,
  Settings,
  LogOut,
  Menu,
  X,
  ShieldAlert,
} from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';
import { Badge } from '@/components/ui/Badge/Badge';
import styles from './PlatformAdminShell.module.css';

interface AdminNavItem {
  readonly label: string;
  readonly href: string;
  readonly icon: React.ComponentType<{ size?: number; 'aria-hidden'?: boolean }>;
  readonly enabled: boolean;
}

const ADMIN_NAV_ITEMS: readonly AdminNavItem[] = [
  { label: 'Overview', href: '/admin', icon: LayoutDashboard, enabled: true },
  { label: 'Users', href: '/admin/users', icon: Users, enabled: true },
  { label: 'Artisans', href: '/admin/artisans', icon: Award, enabled: true },
  { label: 'Stores', href: '/admin/stores', icon: Store, enabled: true },
  { label: 'Products', href: '/admin/products', icon: Package, enabled: true },
  { label: 'Provenance', href: '/admin/provenance', icon: ShieldCheck, enabled: true },
  { label: 'Orders', href: '/admin/orders', icon: ShoppingBag, enabled: true },
  { label: 'Audit Logs', href: '/admin/audit-logs', icon: FileText, enabled: true },
  { label: 'System & Settings', href: '/admin/settings', icon: Settings, enabled: true },
];

export interface PlatformAdminShellProps {
  readonly displayName: string;
  readonly children: React.ReactNode;
}

export function PlatformAdminShell({ displayName, children }: PlatformAdminShellProps) {
  const pathname = usePathname() || '/admin';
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

  return (
    <div className={styles.shell}>
      <header className={styles.mobileHeader}>
        <div className={styles.mobileBrand}>
          <ShieldAlert size={18} aria-hidden={true} />
          <span className={styles.mobileBrandTitle}>Platform Admin</span>
        </div>
        <button
          ref={menuButtonRef}
          type="button"
          className={styles.menuButton}
          onClick={() => setMobileNavOpen(true)}
          aria-label="Open platform admin navigation"
          aria-expanded={mobileNavOpen}
          aria-controls="platform-admin-sidebar"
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
        id="platform-admin-sidebar"
        className={`${styles.sidebar} ${mobileNavOpen ? styles.sidebarOpen : ''}`}
        aria-label="Platform Admin Workspace"
      >
        <div className={styles.sidebarTop}>
          <div className={styles.brandRow}>
            <div className={styles.brandLockup}>
              <span className={styles.brandEyebrow}>
                <ShieldAlert size={13} aria-hidden={true} /> Platform Governance
              </span>
              <span className={styles.brandName}>CraftSure AI</span>
            </div>
            <button
              ref={closeButtonRef}
              type="button"
              className={styles.closeButton}
              onClick={closeMobileNav}
              aria-label="Close platform admin navigation"
            >
              <X size={18} aria-hidden={true} />
            </button>
          </div>

          <div className={styles.identityCard}>
            <strong className={styles.identityName}>{displayName}</strong>
            <Badge variant="gi">platform_admin</Badge>
          </div>

          <nav className={styles.nav} aria-label="Platform Admin navigation">
            {ADMIN_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              if (!item.enabled) {
                return (
                  <span
                    key={item.href}
                    className={styles.navItemDisabled}
                    aria-disabled="true"
                    title="Available in Phase 1.4.3"
                  >
                    <span className={styles.navItemLabel}>
                      <Icon size={18} aria-hidden={true} />
                      <span>{item.label}</span>
                    </span>
                    <span className={styles.soonTag}>Soon</span>
                  </span>
                );
              }

              const isActive =
                item.href === '/admin'
                  ? pathname === '/admin'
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
