import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import React from 'react';
import type { User } from '@supabase/supabase-js';
import ArtisanProductsPage from './page';
import * as AuthContextModule from '@/lib/auth/AuthContext';
import { api } from '@/lib/api/client';

describe('ArtisanProductsPage (apps/web/app/artisan/dashboard/products/page)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: { id: 'u-art', email: 'artisan@craftsure.ai' } as unknown as User,
      session: null,
      profile: {
        id: 'u-art',
        email: 'artisan@craftsure.ai',
        role: 'artisan',
        displayName: 'Master Weaver',
      },
      artisanProfile: null,
      token: 'jwt-artisan-b2',
      isLoading: false,
      profileError: null,
      isAuthenticated: true,
      syncSessionProfile: vi.fn(),
      refreshProfile: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });
  });

  it('loads artisan products and submits a new product for moderation review', async () => {
    vi.spyOn(api, 'getDistricts').mockResolvedValue([]);
    vi.spyOn(api, 'getCrafts').mockResolvedValue([]);
    vi.spyOn(api, 'getMyProducts').mockResolvedValue([
      {
        id: 'prod-1',
        artisanId: 'p1',
        artisanShopName: 'Kashi Kadwa Heritage Guild',
        title: 'Existing Banarasi Dupatta',
        description: 'Pure silk handloom dupatta.',
        category: 'textiles_handloom',
        craftType: 'banarasi-silk',
        techniques: ['Kadwa'],
        materials: ['Katan Silk'],
        originDistrict: 'Varanasi',
        isGiCraftItem: false,
        priceInPaise: 450000,
        stockCount: 3,
        images: [],
        status: 'draft',
        tags: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        moderationNote: null,
      },
    ]);

    const createSpy = vi.spyOn(api, 'createArtisanProduct').mockResolvedValue({
      id: 'prod-2',
      artisanId: 'p1',
      artisanShopName: 'Kashi Kadwa Heritage Guild',
      title: 'Handwoven Silk Stole',
      description: 'Handcrafted Banarasi silk stole with zari border.',
      category: 'textiles_handloom',
      craftType: 'textiles_handloom',
      techniques: [],
      materials: [],
      isGiCraftItem: false,
      priceInPaise: 285000,
      stockCount: 5,
      images: [],
      status: 'draft',
      tags: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    render(<ArtisanProductsPage />);

    expect(await screen.findByText('Existing Banarasi Dupatta')).toBeInTheDocument();
    expect(screen.getAllByText('Pending Review').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: /add new product/i }));
    fireEvent.change(screen.getByPlaceholderText(/Hand-Embroidered Lucknowi Chikankari Kurta/i), {
      target: { value: 'Handwoven Silk Stole' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Describe craftsmanship/i), {
      target: { value: 'Handcrafted Banarasi silk stole with zari border.' },
    });
    fireEvent.change(screen.getByPlaceholderText('2850'), {
      target: { value: '2850' },
    });

    fireEvent.click(screen.getByRole('button', { name: /submit product for review/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Handwoven Silk Stole',
          priceInPaise: 285000,
        }),
        'jwt-artisan-b2',
      );
    });
    expect(await screen.findByText(/submitted for admin moderation review/i)).toBeInTheDocument();
  });

  it('filters products by search query and status', async () => {
    vi.spyOn(api, 'getDistricts').mockResolvedValue([]);
    vi.spyOn(api, 'getCrafts').mockResolvedValue([]);
    vi.spyOn(api, 'getMyProducts').mockResolvedValue([
      {
        id: 'prod-1',
        artisanId: 'p1',
        artisanShopName: 'Guild',
        title: 'Published Silk Saree',
        description: 'Active item.',
        category: 'textiles_handloom',
        craftType: 'banarasi-silk',
        techniques: [],
        priceInPaise: 800000,
        stockCount: 2,
        images: [],
        status: 'active',
        tags: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        id: 'prod-2',
        artisanId: 'p1',
        artisanShopName: 'Guild',
        title: 'Draft Brass Lamp',
        description: 'Pending item.',
        category: 'metal_glass',
        craftType: 'moradabad-brassware',
        techniques: [],
        priceInPaise: 120000,
        stockCount: 4,
        images: [],
        status: 'draft',
        tags: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]);

    render(<ArtisanProductsPage />);

    expect(await screen.findByText('Published Silk Saree')).toBeInTheDocument();
    expect(screen.getByText('Draft Brass Lamp')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/search products/i), {
      target: { value: 'Brass' },
    });

    expect(screen.queryByText('Published Silk Saree')).not.toBeInTheDocument();
    expect(screen.getByText('Draft Brass Lamp')).toBeInTheDocument();
  });

  it('edits an existing product, validates inputs, and handles API failures with retry', async () => {
    vi.spyOn(api, 'getDistricts').mockResolvedValue([]);
    vi.spyOn(api, 'getCrafts').mockResolvedValue([]);
    const getMyProductsSpy = vi
      .spyOn(api, 'getMyProducts')
      .mockRejectedValueOnce(new Error('Products API unavailable'))
      .mockResolvedValue([
        {
          id: 'prod-1',
          artisanId: 'p1',
          artisanShopName: 'Guild',
          title: 'Editable Brass Urn',
          description: 'Hand-engraved Moradabad brass urn.',
          category: 'metal_glass',
          craftType: 'moradabad-brassware',
          techniques: ['Naqqaashi'],
          materials: ['Brass'],
          priceInPaise: 320000,
          stockCount: 5,
          images: [
            {
              id: 'img-1',
              productId: 'prod-1',
              url: '/img1.jpg',
              altText: 'Img 1',
              isPrimary: true,
              displayOrder: 0,
            },
            {
              id: 'img-2',
              productId: 'prod-1',
              url: '/img2.jpg',
              altText: 'Img 2',
              isPrimary: false,
              displayOrder: 1,
            },
          ],
          status: 'active',
          tags: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ]);

    const updateSpy = vi.spyOn(api, 'updateArtisanProduct').mockResolvedValue({
      id: 'prod-1',
      artisanId: 'p1',
      artisanShopName: 'Guild',
      title: 'Editable Brass Urn Updated',
      description: 'Hand-engraved Moradabad brass urn.',
      category: 'metal_glass',
      craftType: 'moradabad-brassware',
      techniques: ['Naqqaashi'],
      materials: ['Brass'],
      priceInPaise: 350000,
      stockCount: 5,
      images: [],
      status: 'draft',
      tags: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const reorderSpy = vi.spyOn(api, 'reorderProductImages').mockResolvedValue([]);
    const deleteSpy = vi
      .spyOn(api, 'deleteProductImage')
      .mockResolvedValue({ deletedImageId: 'img-2' });

    render(<ArtisanProductsPage />);

    expect(await screen.findByText(/products api unavailable/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));

    expect(await screen.findByText('Editable Brass Urn')).toBeInTheDocument();
    expect(getMyProductsSpy).toHaveBeenCalledTimes(2);

    // Primary image & delete image actions
    const primaryBtns = screen.getAllByRole('button', { name: /^primary$/i });
    fireEvent.click(primaryBtns[0]!);
    await waitFor(() => {
      expect(reorderSpy).toHaveBeenCalledWith(
        'prod-1',
        { imageIds: ['img-1', 'img-2'], primaryImageId: 'img-2' },
        'jwt-artisan-b2',
      );
    });

    const deleteBtns = screen.getAllByRole('button', { name: /^delete$/i });
    fireEvent.click(deleteBtns[1]!);
    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith('prod-1', 'img-2', 'jwt-artisan-b2');
    });

    // Edit product & validation check
    fireEvent.click(screen.getByRole('button', { name: /edit/i }));
    const titleInput = screen.getByLabelText(/product title/i);
    fireEvent.change(titleInput, { target: { value: 'AB' } });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    expect(await screen.findByText(/at least 3 characters/i)).toBeInTheDocument();

    fireEvent.change(titleInput, { target: { value: 'Editable Brass Urn Updated' } });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        'prod-1',
        expect.objectContaining({ title: 'Editable Brass Urn Updated' }),
        'jwt-artisan-b2',
      );
    });
  });
});
