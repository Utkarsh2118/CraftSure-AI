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
    expect(screen.getByRole('heading', { name: /Visual Craft & Technique Search/i })).toBeInTheDocument();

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
});
