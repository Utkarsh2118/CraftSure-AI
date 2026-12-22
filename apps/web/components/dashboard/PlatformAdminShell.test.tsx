import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { PlatformAdminShell } from './PlatformAdminShell';

const mockReplace = vi.fn();
const mockSignOut = vi.fn().mockResolvedValue(undefined);

vi.mock('next/navigation', () => ({
  usePathname: () => '/admin',
  useRouter: () => ({ replace: mockReplace }),
}));

vi.mock('@/lib/auth/AuthContext', () => ({
  useAuth: () => ({ signOut: mockSignOut }),
}));

describe('PlatformAdminShell', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders active Overview link and all 9 enabled Platform Admin navigation links', () => {
    render(
      <PlatformAdminShell displayName="Platform Lead">
        <div>Overview Body</div>
      </PlatformAdminShell>,
    );

    const overviewLink = screen.getByRole('link', { name: 'Overview' });
    expect(overviewLink).toHaveAttribute('href', '/admin');
    expect(overviewLink).toHaveAttribute('aria-current', 'page');

    for (const [label, href] of [
      ['Users', '/admin/users'],
      ['Artisans', '/admin/artisans'],
      ['Stores', '/admin/stores'],
      ['Products', '/admin/products'],
      ['Provenance', '/admin/provenance'],
      ['Orders', '/admin/orders'],
      ['Audit Logs', '/admin/audit-logs'],
      ['System & Settings', '/admin/settings'],
    ] as const) {
      expect(screen.getByRole('link', { name: label })).toHaveAttribute('href', href);
    }
  });

  it('supports Escape key closing mobile drawer and restores focus to menu button', () => {
    render(
      <PlatformAdminShell displayName="Platform Lead">
        <div>Content</div>
      </PlatformAdminShell>,
    );

    const openBtn = screen.getByRole('button', { name: 'Open platform admin navigation' });
    fireEvent.click(openBtn);
    expect(openBtn).toHaveAttribute('aria-expanded', 'true');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(openBtn).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(openBtn);
  });
});
