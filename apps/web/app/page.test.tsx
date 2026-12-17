import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import HomePage from './page';

describe('HomePage (Phase 2 visual redesign)', () => {
  it('renders semantic landmarks (banner, main, single contentinfo footer)', () => {
    render(<HomePage />);

    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getAllByRole('contentinfo')).toHaveLength(1);
  });

  it('renders proper heading hierarchy and hero craft photography', () => {
    render(<HomePage />);

    const h1 = screen.getByRole('heading', { level: 1 });
    expect(h1).toHaveTextContent(/Every craft has a story\./i);
    expect(h1).toHaveTextContent(/Every artisan deserves a stage\./i);

    const h2s = screen.getAllByRole('heading', { level: 2 });
    expect(h2s.map((el) => el.textContent)).toEqual([
      'Explore Our Craft Heritage',
      'Keeping tradition alive',
      'A craft for every district.',
      'Marketplace',
      'Heritage & Trust',
      'Artisans & Account',
    ]);

    const heroImg = screen.getByAltText(/Saharanpur wooden jali screen/i);
    expect(heroImg).toHaveAttribute('src', expect.stringContaining('saharanpur-screen.jpg'));

    expect(screen.getByRole('link', { name: /Explore Handcrafted Products/i })).toHaveAttribute(
      'href',
      '/browse',
    );
    expect(screen.getByRole('link', { name: /Discover Craft Regions/i })).toHaveAttribute(
      'href',
      '/districts',
    );
  });

  it('renders all four craft collection cards with real images and verified /crafts/[slug] routes', () => {
    render(<HomePage />);

    const expectedCrafts = [
      {
        title: 'Chikankari',
        href: '/crafts/lucknow-chikankari',
        imgPart: 'chikankari-kurta.jpg',
        alt: /Lucknow Chikankari/i,
      },
      {
        title: 'Banarasi Silk',
        href: '/crafts/banarasi-silk',
        imgPart: 'banarasi-saree.jpg',
        alt: /Banarasi silk saree/i,
      },
      {
        title: 'Brass Handicrafts',
        href: '/crafts/moradabad-brassware',
        imgPart: 'moradabad-brass-urn.jpg',
        alt: /Moradabad hand-engraved brass urn/i,
      },
      {
        title: 'Terracotta',
        href: '/crafts/gorakhpur-terracotta',
        imgPart: 'terracotta-elephant.jpg',
        alt: /Gorakhpur terracotta clay elephant/i,
      },
    ];

    for (const craft of expectedCrafts) {
      const link = screen.getByRole('link', { name: new RegExp(craft.title, 'i') });
      expect(link).toHaveAttribute('href', craft.href);

      const img = within(link).getByAltText(craft.alt);
      expect(img).toHaveAttribute('src', expect.stringContaining(craft.imgPart));
    }

    expect(screen.getByRole('link', { name: /View All Crafts/i })).toHaveAttribute(
      'href',
      '/browse',
    );
    expect(screen.getByRole('link', { name: /Explore Districts/i })).toHaveAttribute(
      'href',
      '/districts',
    );
  });
});
