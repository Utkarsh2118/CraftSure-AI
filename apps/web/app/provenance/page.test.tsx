import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import ProvenanceVerificationPage from './[code]/page';
import { api } from '@/lib/api/client';

let mockParams: { code?: string } = { code: 'CS-CERT-2026-ABCD1234' };

vi.mock('next/navigation', () => ({
  useParams: () => mockParams,
}));

vi.mock('@/components/layout/Header/Header', () => ({
  Header: () => <header data-testid="mock-header" />,
}));

describe('ProvenanceVerificationPage (Phase D2)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockParams = { code: 'CS-CERT-2026-ABCD1234' };
  });

  it('renders verified certificate details when hashValid is true and status is active', async () => {
    vi.spyOn(api, 'verifyProvenanceCertificate').mockResolvedValue({
      certificate: {
        id: 'cert-1',
        certificateCode: 'CS-CERT-2026-ABCD1234',
        status: 'active',
        craftOriginSummary: 'Lucknow Chikankari crafted by Awadh Heritage Crafts (Lucknow, UP)',
        verificationTier: 'master_craftsperson',
        giAuthorizationStatus: 'gi_authorized_user',
        giAuthorizedUserNumber: 'GI/AU/119',
        provenanceHash: 'a'.repeat(64),
        hashValid: true,
        issuedAt: new Date().toISOString(),
        revokedAt: null,
      },
      product: {
        id: 'prod-1',
        title: 'Mulmul Chikankari Kurta',
        category: 'textiles_handloom',
        craftType: 'lucknow-chikankari',
        originDistrict: 'Lucknow',
        originCluster: 'Old Chowk',
        status: 'active',
      },
      artisan: {
        id: 'art-1',
        shopName: 'Awadh Heritage Crafts',
        locationCity: 'Lucknow',
        locationState: 'Uttar Pradesh',
        approvalStatus: 'approved',
      },
      craft: {
        slug: 'lucknow-chikankari',
        name: 'Lucknow Chikankari',
        giRegistered: true,
        giRegistrationNumber: '119',
      },
      district: {
        slug: 'lucknow',
        name: 'Lucknow',
        division: 'Lucknow Division',
      },
      verificationHistory: [],
    });

    render(<ProvenanceVerificationPage />);

    expect(await screen.findByText('CS-CERT-2026-ABCD1234')).toBeInTheDocument();
    expect(screen.getByText(/Active & Hash Verified/i)).toBeInTheDocument();
    expect(screen.getByText(/Awadh Heritage Crafts \(Lucknow, UP\)/i)).toBeInTheDocument();
  });

  it('renders Certificate Not Found when verifyProvenanceCertificate returns null', async () => {
    mockParams = { code: 'CS-CERT-MISSING' };
    vi.spyOn(api, 'verifyProvenanceCertificate').mockResolvedValue(null);

    render(<ProvenanceVerificationPage />);

    expect(await screen.findByRole('heading', { name: /Certificate Not Found/i })).toBeInTheDocument();
  });
});
