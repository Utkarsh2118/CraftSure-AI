import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import VisualSearchPage from './page';
import { api } from '@/lib/api/client';

vi.mock('@/components/layout/Header/Header', () => ({
  Header: () => <header data-testid="mock-header" />,
}));

describe('VisualSearchPage Live CLIP+FAISS Integration (Phase C)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders upload prompt and rejects unsupported file types', async () => {
    const { container } = render(<VisualSearchPage />);
    expect(
      screen.getByRole('heading', { name: /Discover the Craft Behind Every Creation/i }),
    ).toBeInTheDocument();

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const textFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    fireEvent.change(fileInput, { target: { files: [textFile] } });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Please upload a JPEG, PNG, or WebP image/i,
    );
  });

  it('submits uploaded image to api.visualSearch and displays ranked craft match', async () => {
    const searchSpy = vi.spyOn(api, 'visualSearch').mockResolvedValue({
      status: 'similarity_match',
      calibratedConfidence: 0.87,
      topMatches: [
        {
          craftDefinitionId: 'craft-banarasi-silk',
          craftName: 'Banarasi Silk & Brocade',
          craftSlug: 'banarasi-silk',
          primaryDistrictName: 'Varanasi',
          detectedTechniques: ['Kadwa Weaving', 'Zari Borders'],
          visualSimilarityScore: 0.87,
        },
      ],
      matchedProducts: [],
      disclaimer:
        'Visual similarity indicates stylistic match only. Authenticity requires artisan verification.',
    });

    const { container } = render(<VisualSearchPage />);
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const pngFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'saree.png', {
      type: 'image/png',
    });

    fireEvent.change(fileInput, { target: { files: [pngFile] } });

    await waitFor(() => {
      expect(searchSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          mimeType: 'image/png',
        }),
      );
    });

    expect(await screen.findByText('Banarasi Silk & Brocade')).toBeInTheDocument();
    expect(screen.getByText('87%')).toBeInTheDocument();
    expect(
      screen.getByText(/Visual similarity indicates stylistic match only/i),
    ).toBeInTheDocument();
  });

  it('renders matched marketplace product cards and allows removing the uploaded image', async () => {
    vi.spyOn(api, 'visualSearch').mockResolvedValue({
      status: 'similarity_match',
      calibratedConfidence: 0.91,
      topMatches: [
        {
          craftDefinitionId: 'craft-lucknow-chikankari',
          craftName: 'Lucknow Chikankari',
          craftSlug: 'lucknow-chikankari',
          primaryDistrictName: 'Lucknow',
          detectedTechniques: ['Shadow Work (Bakhiya)'],
          visualSimilarityScore: 0.91,
        },
      ],
      matchedProducts: [
        {
          id: 'prod-chikan-01',
          artisanId: 'art-1',
          artisanShopName: 'Awadh Heritage Looms',
          title: 'Hand-Embroidered Chikankari Kurta',
          description: 'Authentic hand-embroidered kurta.',
          craftType: 'chikankari',
          techniques: ['Shadow Work'],
          originDistrict: 'Lucknow',
          isGiCraftItem: true,
          priceInPaise: 450000,
          stockCount: 4,
          images: [
            {
              id: 'img-1',
              productId: 'prod-chikan-01',
              url: '/images/products/chikankari-kurta.jpg',
              altText: 'Chikankari Kurta',
              displayOrder: 0,
              isPrimary: true,
            },
          ],
          status: 'active',
          tags: ['chikankari'],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
      disclaimer:
        'Visual similarity indicates stylistic match only. Authenticity requires artisan verification.',
    });

    const { container } = render(<VisualSearchPage />);
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const jpgFile = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], 'kurta.jpg', {
      type: 'image/jpeg',
    });

    fireEvent.change(fileInput, { target: { files: [jpgFile] } });

    expect(await screen.findByText('Hand-Embroidered Chikankari Kurta')).toBeInTheDocument();
    expect(screen.getByText('GI Certified')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /View Product/i })).toHaveAttribute(
      'href',
      '/products/prod-chikan-01',
    );

    fireEvent.click(screen.getByRole('button', { name: /Remove selected image/i }));
    expect(screen.queryByText('Hand-Embroidered Chikankari Kurta')).not.toBeInTheDocument();
    expect(screen.getByText(/Ready to Identify Your Craft/i)).toBeInTheDocument();
  });

  it('renders out-of-distribution rejection state cleanly without matched products', async () => {
    vi.spyOn(api, 'visualSearch').mockResolvedValue({
      status: 'unsupported_or_inconclusive',
      calibratedConfidence: 0.22,
      topMatches: [],
      matchedProducts: [],
      disclaimer:
        'Visual similarity indicates stylistic match only. Authenticity requires artisan verification.',
      rejectionReason: 'out_of_distribution',
    });

    const { container } = render(<VisualSearchPage />);
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const pngFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'random.png', {
      type: 'image/png',
    });

    fireEvent.change(fileInput, { target: { files: [pngFile] } });

    expect(
      await screen.findByText(/Unsupported Craft or Inconclusive Match/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/Calibrated Confidence: 22%/i)).toBeInTheDocument();
  });

  it('rejects files larger than 5 MB before calling visualSearch', async () => {
    const searchSpy = vi.spyOn(api, 'visualSearch');
    const { container } = render(<VisualSearchPage />);
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const oversizedFile = new File([new Uint8Array(10)], 'large.jpg', { type: 'image/jpeg' });
    Object.defineProperty(oversizedFile, 'size', { value: 5 * 1024 * 1024 + 1 });

    fireEvent.change(fileInput, { target: { files: [oversizedFile] } });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Image file size must be between 1 byte and 5 MB/i,
    );
    expect(searchSpy).not.toHaveBeenCalled();
  });

  it('shows scanning overlay while pending, removes it on success, and preserves exact stroke-dashoffset', async () => {
    let resolveSearch!: (val: Awaited<ReturnType<typeof api.visualSearch>>) => void;
    vi.spyOn(api, 'visualSearch').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSearch = resolve;
        }),
    );

    const { container } = render(<VisualSearchPage />);
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const pngFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'saree.png', {
      type: 'image/png',
    });

    fireEvent.change(fileInput, { target: { files: [pngFile] } });

    const overlay = await screen.findByTestId('visual-search-scan-overlay');
    expect(overlay).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText(/Analyzing Visual Signature/i)).toBeInTheDocument();

    resolveSearch({
      status: 'similarity_match',
      calibratedConfidence: 0.87,
      topMatches: [
        {
          craftDefinitionId: 'craft-banarasi-silk',
          craftName: 'Banarasi Silk & Brocade',
          craftSlug: 'banarasi-silk',
          primaryDistrictName: 'Varanasi',
          detectedTechniques: ['Kadwa Weaving'],
          visualSimilarityScore: 0.87,
        },
      ],
      matchedProducts: [],
      disclaimer:
        'Visual similarity indicates stylistic match only. Authenticity requires artisan verification.',
    });

    expect(await screen.findByText('Banarasi Silk & Brocade')).toBeInTheDocument();
    expect(screen.queryByTestId('visual-search-scan-overlay')).not.toBeInTheDocument();
    expect(screen.getByText('87%')).toBeInTheDocument();

    const circumference = 2 * Math.PI * 36;
    const expectedOffset = circumference - 0.87 * circumference;
    const ringCircle = container.querySelector('circle[stroke-dashoffset]');
    expect(Number(ringCircle?.getAttribute('stroke-dashoffset'))).toBeCloseTo(expectedOffset, 4);
  });

  it('removes scanning overlay on API error and recovers on Retry Analysis', async () => {
    const searchSpy = vi
      .spyOn(api, 'visualSearch')
      .mockRejectedValueOnce(new Error('AI service unavailable'))
      .mockResolvedValueOnce({
        status: 'similarity_match',
        calibratedConfidence: 0.78,
        topMatches: [
          {
            craftDefinitionId: 'craft-brass',
            craftName: 'Moradabad Brassware',
            craftSlug: 'moradabad-brassware',
            primaryDistrictName: 'Moradabad',
            detectedTechniques: ['Naqqaashi'],
            visualSimilarityScore: 0.78,
          },
        ],
        matchedProducts: [],
        disclaimer:
          'Visual similarity indicates stylistic match only. Authenticity requires artisan verification.',
      });

    const { container } = render(<VisualSearchPage />);
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const pngFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'brass.png', {
      type: 'image/png',
    });

    fireEvent.change(fileInput, { target: { files: [pngFile] } });

    expect(await screen.findByRole('alert')).toHaveTextContent('AI service unavailable');
    expect(screen.queryByTestId('visual-search-scan-overlay')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Retry Analysis/i }));

    expect(await screen.findByText('Moradabad Brassware')).toBeInTheDocument();
    expect(screen.queryByTestId('visual-search-scan-overlay')).not.toBeInTheDocument();
    expect(searchSpy).toHaveBeenCalledTimes(2);
  });
});
