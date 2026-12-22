import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { StoreShell } from './StoreShell';
import type { StoreMembershipSummary } from '@/lib/api/client';

const mockReplace = vi.fn();
const mockSignOut = vi.fn().mockResolvedValue(undefined);

vi.mock('next/navigation', () => ({
  usePathname: () => '/store/dashboard',
  useRouter: () => ({ replace: mockReplace }),
}));

vi.mock('@/lib/auth/AuthContext', () => ({
  useAuth: () => ({ signOut: mockSignOut }),
}));

const STORE_1: StoreMembershipSummary = {
  storeId: '11111111-1111-4111-8111-111111111111',
  slug: 'kashi-silks',
  name: 'Kashi Silks Collective',
  description: 'Heritage weavers',
  locationCity: 'Varanasi',
  locationState: 'Uttar Pradesh',
  status: 'approved',
  memberRole: 'owner',
  memberStatus: 'active',
  acceptedAt: '2026-01-01T00:00:00.000Z',
};

const STORE_2: StoreMembershipSummary = {
  ...STORE_1,
  storeId: '22222222-2222-4222-8222-222222222222',
  slug: 'awadh-crafts',
  name: 'Awadh Craft House',
  memberRole: 'staff',
};

describe('StoreShell', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders store switcher for multi-store users and hides owner/manager links for staff', () => {
    const onSelectStore = vi.fn();
    const { rerender } = render(
      <StoreShell stores={[STORE_1, STORE_2]} activeStore={STORE_1} onSelectStore={onSelectStore}>
        <div>Store Content</div>
      </StoreShell>,
    );

    expect(screen.getByRole('link', { name: 'Members' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Settings' })).toBeInTheDocument();
    const select = screen.getByLabelText('Switch Active Store');
    fireEvent.change(select, { target: { value: STORE_2.storeId } });
    expect(onSelectStore).toHaveBeenCalledWith(STORE_2.storeId);

    rerender(
      <StoreShell stores={[STORE_1, STORE_2]} activeStore={STORE_2} onSelectStore={onSelectStore}>
        <div>Store Content</div>
      </StoreShell>,
    );
    expect(screen.queryByRole('link', { name: 'Members' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Authorizations' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument();
  });

  it('supports Escape key closing mobile drawer and restores focus to menu button', () => {
    render(
      <StoreShell stores={[STORE_1]} activeStore={STORE_1} onSelectStore={vi.fn()}>
        <div>Content</div>
      </StoreShell>,
    );

    const openBtn = screen.getByRole('button', { name: 'Open store navigation' });
    fireEvent.click(openBtn);
    expect(openBtn).toHaveAttribute('aria-expanded', 'true');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(openBtn).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(openBtn);
  });
});
