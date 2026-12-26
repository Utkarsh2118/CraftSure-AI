import type { ApprovalStatus, UserRole } from '@craftsure/shared-types';

const AUTH_LOOP_PREFIXES = ['/auth', '/signup', '/forgot-password'];

function isAuthLoopPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  return AUTH_LOOP_PREFIXES.some(
    (prefix) => lower === prefix || lower.startsWith(`${prefix}/`),
  );
}

/**
 * Validates and normalizes an internal redirect target.
 * Accepts ONLY safe relative paths starting with a single '/'.
 * Rejects protocol-relative ('//'), external URLs, backslash tricks, control characters,
 * malformed URI encodings, and authentication loop routes (/auth/*, /signup, /forgot-password).
 */
export function sanitizeReturnUrl(raw?: string | null): string | null {
  if (typeof raw !== 'string') {
    return null;
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  // Reject control chars, backslashes, or leading protocol-relative/scheme forms
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x5c) {
      return null;
    }
  }

  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return null;
  }

  // Check URL-decoded representation for hidden backslashes or double slashes
  try {
    const decoded = decodeURIComponent(trimmed);
    if (
      decoded.includes('\\') ||
      decoded.startsWith('//') ||
      decoded.startsWith('/\\') ||
      /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(decoded)
    ) {
      return null;
    }
  } catch {
    // Malformed percent-encoding
    return null;
  }

  try {
    const parsed = new URL(trimmed, 'http://craftsure.local');
    if (parsed.origin !== 'http://craftsure.local') {
      return null;
    }

    if (!parsed.pathname.startsWith('/') || parsed.pathname.startsWith('//')) {
      return null;
    }

    if (isAuthLoopPath(parsed.pathname)) {
      return null;
    }

    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

export interface PostAuthRouteOptions {
  readonly role: UserRole;
  readonly artisanStatus?: ApprovalStatus | null | undefined;
  readonly returnUrl?: string | null | undefined;
}

/**
 * Checks whether the given sanitized relative path is authorized for the user's DB role and artisan status.
 */
export function isRouteAuthorizedForRole(
  safePath: string,
  role: UserRole,
  artisanStatus?: ApprovalStatus | null,
): boolean {
  const pathname = safePath.split(/[?#]/)[0]?.toLowerCase() ?? '/';

  // Platform Admin console: strictly platform_admin
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return role === 'platform_admin';
  }

  // Store Admin workspace: any non-platform_admin user with active store membership
  // (actual membership & approved store status are verified server-side via /api/store/me)
  if (pathname === '/store/dashboard' || pathname.startsWith('/store/dashboard/')) {
    return role !== 'platform_admin';
  }

  // Artisan dashboard: strictly approved artisans
  if (pathname === '/artisan/dashboard' || pathname.startsWith('/artisan/dashboard/')) {
    return role === 'artisan' && artisanStatus === 'approved';
  }

  // Artisan application page: intended for buyers / non-approved applicants, not admins or already approved artisans
  if (pathname === '/artisan/apply' || pathname.startsWith('/artisan/apply/')) {
    if (role === 'store_admin' || role === 'platform_admin') {
      return false;
    }
    if (role === 'artisan' && artisanStatus === 'approved') {
      return false;
    }
    return true;
  }

  // Standard storefront / buyer routes (/, /browse, /checkout, /cart, /saved, /products/*, /crafts/*, /districts/*, /search, /about)
  return true;
}

/**
 * Resolves the authoritative post-authentication destination based on database-backed role
 * and persisted artisan application status. Never trusts client metadata or unvalidated returnUrl values.
 */
export function resolvePostAuthRoute({
  role,
  artisanStatus = null,
  returnUrl,
}: PostAuthRouteOptions): string {
  const safeReturn = sanitizeReturnUrl(returnUrl);

  let defaultRoute: string;
  if (role === 'platform_admin') {
    defaultRoute = '/admin';
  } else if (role === 'store_admin') {
    defaultRoute = '/store/dashboard';
  } else if (role === 'artisan' && artisanStatus === 'approved') {
    defaultRoute = '/artisan/dashboard';
  } else if (
    artisanStatus === 'pending' ||
    artisanStatus === 'rejected' ||
    artisanStatus === 'suspended'
  ) {
    defaultRoute = '/artisan/apply';
  } else {
    defaultRoute = '/browse';
  }

  if (safeReturn && isRouteAuthorizedForRole(safeReturn, role, artisanStatus)) {
    return safeReturn;
  }

  return defaultRoute;
}
