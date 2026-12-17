import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Footer } from './Footer';

describe('Footer component', () => {
  it('renders semantic contentinfo landmark, brand, and AI similarity disclaimer', () => {
    render(<Footer />);

    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
    expect(screen.getByLabelText(/CraftSure AI — Go to homepage/i)).toHaveAttribute('href', '/');
    expect(
      screen.getByText(/not proof of GI certification or authenticity/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/© CraftSure AI\. All rights reserved\./i)).toBeInTheDocument();
  });

  it('renders all verified Marketplace, Heritage & Trust, and Artisans & Account links', () => {
    render(<Footer />);

    const expectedLinks = [
      { name: 'Browse Crafts', href: '/browse' },
      { name: 'AI Visual Search', href: '/search' },
      { name: 'Saved Items', href: '/saved' },
      { name: 'Shopping Cart', href: '/cart' },
      { name: 'Craft Districts', href: '/districts' },
      { name: 'Craft Directory', href: '/crafts' },
      { name: 'Provenance & Trust', href: '/about#provenance-rules' },
      { name: 'About CraftSure AI', href: '/about' },
      { name: 'Sell with Us', href: '/artisan/apply' },
      { name: 'My Orders', href: '/orders' },
      { name: 'Sign in', href: '/auth/sign-in' },
    ];

    for (const { name, href } of expectedLinks) {
      expect(screen.getByRole('link', { name })).toHaveAttribute('href', href);
    }
  });
});
