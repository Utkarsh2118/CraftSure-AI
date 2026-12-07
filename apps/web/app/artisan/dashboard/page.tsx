'use client';

import { useEffect, useState, useCallback, type FormEvent, type ChangeEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ShieldCheck,
  Award,
  MapPin,
  Store,
  AlertTriangle,
  ArrowRight,
  Sparkles,
  Plus,
  Edit3,
  Package,
} from 'lucide-react';
import { Header } from '@/components/layout/Header/Header';
import { Badge } from '@/components/ui/Badge/Badge';
import {
  api,
  type ArtisanProductInput,
  type ModeratedProduct,
} from '@/lib/api/client';
import { useAuth } from '@/lib/auth/AuthContext';
import { formatPaise } from '@/lib/utils/currency';
import type {
  ArtisanProfile,
  CraftCategory,
  CraftDefinition,
  District,
} from '@craftsure/shared-types';
import styles from './page.module.css';

const CATEGORY_OPTIONS: Array<{ label: string; value: CraftCategory }> = [
  { label: 'Textiles & Handloom', value: 'textiles_handloom' },
  { label: 'Metal & Glass', value: 'metal_glass' },
  { label: 'Woodwork', value: 'woodwork' },
  { label: 'Pottery & Ceramics', value: 'pottery_ceramics' },
  { label: 'Natural Fibre', value: 'natural_fibre' },
  { label: 'Stone Inlay', value: 'stone_inlay' },
  { label: 'Leather Craft', value: 'leather_craft' },
  { label: 'Other', value: 'other' },
];

function getProductStatusBadge(status: ModeratedProduct['status']): {
  label: string;
  variant: 'status' | 'gi' | 'district' | 'category';
} {
  switch (status) {
    case 'active':
      return { label: 'Published', variant: 'gi' };
    case 'out_of_stock':
      return { label: 'Out of Stock', variant: 'category' };
    case 'archived':
      return { label: 'Rejected / Archived', variant: 'status' };
    case 'draft':
    default:
      return { label: 'Pending Review', variant: 'district' };
  }
}

export default function ArtisanDashboardPage() {
  const router = useRouter();
  const { user, profile, token, isLoading: authLoading, profileError, refreshProfile } = useAuth();

  const [verifiedProfile, setVerifiedProfile] = useState<ArtisanProfile | null>(null);
  const [checkedToken, setCheckedToken] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  // Products & Catalogue Reference State
  const [products, setProducts] = useState<ModeratedProduct[]>([]);
  const [productsLoading, setProductsLoading] = useState(false);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [crafts, setCrafts] = useState<CraftDefinition[]>([]);
  const [districts, setDistricts] = useState<District[]>([]);

  // Create / Edit Form State
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<CraftCategory>('textiles_handloom');
  const [craftSlug, setCraftSlug] = useState('');
  const [districtSlug, setDistrictSlug] = useState('');
  const [priceRupees, setPriceRupees] = useState('');
  const [stockCount, setStockCount] = useState('1');
  const [techniquesInput, setTechniquesInput] = useState('');
  const [materialsInput, setMaterialsInput] = useState('');
  const [originCluster, setOriginCluster] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [imageBusyProductId, setImageBusyProductId] = useState<string | null>(null);
  const [imageFeedback, setImageFeedback] = useState<{ productId: string; message: string; isError?: boolean } | null>(null);

  const needsBackendCheck = !authLoading && !!user && !!token && profile?.role === 'artisan';
  const isCheckingStatus = authLoading || (needsBackendCheck && checkedToken !== token);

  useEffect(() => {
    if (authLoading) return;

    if (!user) {
      router.replace('/auth/sign-in?returnUrl=/artisan/dashboard');
      return;
    }

    if (!token || !profile || profile.role !== 'artisan') {
      return;
    }

    let mounted = true;
    async function verifyArtisanStudioAccess(activeToken: string) {
      try {
        const fetched = await api.getMyArtisanProfile(activeToken);
        if (!mounted) return;

        if (!fetched || fetched.approvalStatus !== 'approved') {
          setCheckedToken(activeToken);
          router.replace('/artisan/apply');
          return;
        }

        setStatusError(null);
        setVerifiedProfile(fetched);
      } catch (err) {
        if (!mounted) return;
        setStatusError(
          err instanceof Error
            ? err.message
            : 'Unable to verify your artisan studio approval status with the server.',
        );
      } finally {
        if (mounted) {
          setCheckedToken(activeToken);
        }
      }
    }

    void verifyArtisanStudioAccess(token);
    return () => {
      mounted = false;
    };
  }, [authLoading, user, token, profile, router]);

  const loadStudioProducts = useCallback(async (activeToken: string) => {
    setProductsLoading(true);
    setProductsError(null);
    try {
      const [myProducts, craftList, districtList] = await Promise.all([
        api.getMyProducts(activeToken),
        api.getCrafts().catch(() => [] as CraftDefinition[]),
        api.getDistricts().catch(() => [] as District[]),
      ]);
      setProducts(myProducts);
      setCrafts(craftList);
      setDistricts(districtList);
    } catch (err) {
      setProductsError(
        err instanceof Error ? err.message : 'Unable to load your workshop products.',
      );
    } finally {
      setProductsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!token || !verifiedProfile || verifiedProfile.approvalStatus !== 'approved') {
      return;
    }
    let active = true;
    void (async () => {
      try {
        const [myProducts, craftList, districtList] = await Promise.all([
          api.getMyProducts(token),
          api.getCrafts().catch(() => [] as CraftDefinition[]),
          api.getDistricts().catch(() => [] as District[]),
        ]);
        if (!active) return;
        setProducts(myProducts);
        setCrafts(craftList);
        setDistricts(districtList);
        setProductsError(null);
      } catch (err) {
        if (!active) return;
        setProductsError(
          err instanceof Error ? err.message : 'Unable to load your workshop products.',
        );
      } finally {
        if (active) setProductsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [token, verifiedProfile]);

  const openCreateForm = () => {
    setEditingProductId(null);
    setTitle('');
    setDescription('');
    setCategory('textiles_handloom');
    setCraftSlug('');
    setDistrictSlug('');
    setPriceRupees('');
    setStockCount('1');
    setTechniquesInput('');
    setMaterialsInput('');
    setOriginCluster(verifiedProfile?.clusterOrVillage ?? '');
    setFormError(null);
    setFormSuccess(null);
    setIsFormOpen(true);
  };

  const openEditForm = (product: ModeratedProduct) => {
    setEditingProductId(product.id);
    setTitle(product.title);
    setDescription(product.description);
    setCategory(product.category ?? 'other');
    const matchedCraft = crafts.find(
      (c) => c.id === product.craftDefinitionId || c.slug === product.craftType,
    );
    setCraftSlug(matchedCraft?.slug ?? '');
    const matchedDistrict = districts.find(
      (d) => d.id === product.districtId || d.name === product.originDistrict,
    );
    setDistrictSlug(matchedDistrict?.slug ?? '');
    setPriceRupees(String(Math.round(product.priceInPaise / 100)));
    setStockCount(String(product.stockCount));
    setTechniquesInput(product.techniques.join(', '));
    setMaterialsInput((product.materials ?? []).join(', '));
    setOriginCluster(product.originCluster ?? '');
    setFormError(null);
    setFormSuccess(null);
    setIsFormOpen(true);
  };

  const handleProductSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setFormError(null);
    setFormSuccess(null);

    const parsedRupees = Number(priceRupees);
    const parsedStock = Number(stockCount);

    if (title.trim().length < 3) {
      setFormError('Product title must be at least 3 characters.');
      return;
    }
    if (description.trim().length < 10) {
      setFormError('Product description must be at least 10 characters.');
      return;
    }
    if (!Number.isFinite(parsedRupees) || parsedRupees < 1) {
      setFormError('Price must be at least ₹1.');
      return;
    }
    if (!Number.isInteger(parsedStock) || parsedStock < 0) {
      setFormError('Stock count must be a non-negative whole number.');
      return;
    }

    const payload: ArtisanProductInput = {
      title: title.trim(),
      description: description.trim(),
      category,
      ...(craftSlug ? { craftSlug } : {}),
      ...(districtSlug ? { districtSlug } : {}),
      techniques: techniquesInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      materials: materialsInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      ...(originCluster.trim() ? { originCluster: originCluster.trim() } : {}),
      priceInPaise: Math.round(parsedRupees * 100),
      stockCount: parsedStock,
    };

    setIsSubmitting(true);
    try {
      if (editingProductId) {
        await api.updateArtisanProduct(editingProductId, payload, token);
        setFormSuccess(
          'Product updated. Material changes have been submitted for admin moderation review.',
        );
      } else {
        await api.createArtisanProduct(payload, token);
        setFormSuccess(
          'Product created and submitted for admin moderation review (Pending Review).',
        );
      }
      setIsFormOpen(false);
      setEditingProductId(null);
      await loadStudioProducts(token);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save product.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleImageFileChange = async (
    productId: string,
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !token) return;

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setImageFeedback({
        productId,
        message: 'Only JPEG, PNG, and WebP images are supported.',
        isError: true,
      });
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setImageFeedback({
        productId,
        message: 'Image file size must be 5 MB or less.',
        isError: true,
      });
      return;
    }

    setImageBusyProductId(productId);
    setImageFeedback(null);
    try {
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(new Error('Failed to read selected image file.'));
        reader.readAsDataURL(file);
      });

      await api.uploadProductImage(
        productId,
        {
          fileName: file.name,
          mimeType: file.type as 'image/jpeg' | 'image/png' | 'image/webp',
          dataBase64,
          altText: file.name.replace(/\.[^.]+$/, ''),
        },
        token,
      );

      setImageFeedback({
        productId,
        message: 'Product image uploaded successfully.',
      });
      await loadStudioProducts(token);
    } catch (err) {
      setImageFeedback({
        productId,
        message: err instanceof Error ? err.message : 'Failed to upload product image.',
        isError: true,
      });
    } finally {
      setImageBusyProductId(null);
    }
  };

  const handleSetPrimaryImage = async (product: ModeratedProduct, imageId: string) => {
    if (!token) return;
    setImageBusyProductId(product.id);
    setImageFeedback(null);
    try {
      await api.reorderProductImages(
        product.id,
        {
          imageIds: product.images.map((img) => img.id),
          primaryImageId: imageId,
        },
        token,
      );
      setImageFeedback({ productId: product.id, message: 'Primary image updated.' });
      await loadStudioProducts(token);
    } catch (err) {
      setImageFeedback({
        productId: product.id,
        message: err instanceof Error ? err.message : 'Failed to update primary image.',
        isError: true,
      });
    } finally {
      setImageBusyProductId(null);
    }
  };

  const handleDeleteImage = async (productId: string, imageId: string) => {
    if (!token) return;
    setImageBusyProductId(productId);
    setImageFeedback(null);
    try {
      await api.deleteProductImage(productId, imageId, token);
      setImageFeedback({ productId, message: 'Image removed.' });
      await loadStudioProducts(token);
    } catch (err) {
      setImageFeedback({
        productId,
        message: err instanceof Error ? err.message : 'Failed to delete image.',
        isError: true,
      });
    } finally {
      setImageBusyProductId(null);
    }
  };

  if (authLoading || isCheckingStatus) {
    return (
      <>
        <Header />
        <main className={styles.main} id="main-content">
          <div className="container" style={{ padding: '64px 0', textAlign: 'center' }}>
            <p style={{ color: 'var(--color-text-secondary)', fontSize: '1rem' }}>
              Verifying artisan studio credentials...
            </p>
          </div>
        </main>
      </>
    );
  }

  if (!user) {
    return null;
  }

  if (profileError || statusError) {
    return (
      <>
        <Header />
        <main className={styles.main} id="main-content">
          <div className="container">
            <div role="alert" className={`${styles.stateBox} ${styles.stateBoxError}`}>
              <AlertTriangle size={44} style={{ color: '#dc2626', marginBottom: 14 }} />
              <h1 style={{ fontSize: '1.4rem', marginBottom: 10 }}>Verification Unavailable</h1>
              <p style={{ fontSize: '0.95rem', lineHeight: 1.55, marginBottom: 20 }}>
                {profileError || statusError}
              </p>
              <div className={styles.actions} style={{ justifyContent: 'center' }}>
                <button
                  type="button"
                  onClick={() => void refreshProfile()}
                  className={styles.primaryBtn}
                >
                  Retry Verification
                </button>
                <Link href="/browse" className={styles.secondaryBtn}>
                  Return to Catalogue
                </Link>
              </div>
            </div>
          </div>
        </main>
      </>
    );
  }

  if (
    profile?.role !== 'artisan' ||
    !verifiedProfile ||
    verifiedProfile.approvalStatus !== 'approved'
  ) {
    const isAdmin = profile?.role === 'store_admin' || profile?.role === 'platform_admin';
    return (
      <>
        <Header />
        <main className={styles.main} id="main-content">
          <div className="container">
            <div role="alert" className={`${styles.stateBox} ${styles.stateBoxError}`}>
              <AlertTriangle size={44} style={{ color: '#dc2626', marginBottom: 14 }} />
              <h1 style={{ fontSize: '1.4rem', marginBottom: 10 }}>Access Denied</h1>
              <p style={{ fontSize: '0.95rem', lineHeight: 1.55, marginBottom: 22 }}>
                Artisan Studio is restricted to approved artisan workshops verified by CraftSure AI.
              </p>
              <div className={styles.actions} style={{ justifyContent: 'center' }}>
                {isAdmin ? (
                  <Link href="/admin" className={styles.primaryBtn}>
                    Go to Admin Console <ArrowRight size={16} />
                  </Link>
                ) : (
                  <Link href="/artisan/apply" className={styles.primaryBtn}>
                    View Application Status / Apply <ArrowRight size={16} />
                  </Link>
                )}
                <Link href="/browse" className={styles.secondaryBtn}>
                  Browse Crafts
                </Link>
              </div>
            </div>
          </div>
        </main>
      </>
    );
  }

  return (
    <>
      <Header />
      <main className={styles.main} id="main-content">
        <div className="container">
          <header className={styles.header}>
            <span className={styles.eyebrow}>
              <Sparkles size={14} /> Artisan Studio • Verified Workshop
            </span>
            <h1 className={styles.title}>{verifiedProfile.shopName}</h1>
            <p className={styles.subtitle}>
              {verifiedProfile.bio ||
                'Verified Uttar Pradesh artisan workshop connected to CraftSure AI regional discovery.'}
            </p>
            <div className={styles.metaRow}>
              <span className={styles.badge}>
                <ShieldCheck size={14} /> Store Approved
              </span>
              <span className={`${styles.badge} ${styles.badgeNeutral}`}>
                <Award size={14} /> Tier: {verifiedProfile.verificationTier.replace(/_/g, ' ')}
              </span>
              <span className={`${styles.badge} ${styles.badgeNeutral}`}>
                GI Status: {verifiedProfile.giAuthorizationStatus.replace(/_/g, ' ')}
              </span>
            </div>
          </header>

          <section className={styles.grid} aria-label="Workshop Overview">
            <article className={styles.card}>
              <h2 className={styles.cardTitle}>
                <MapPin size={18} /> Origin &amp; Craft Heritage
              </h2>
              <p className={styles.cardText}>
                <strong>Location:</strong> {verifiedProfile.location.city},{' '}
                {verifiedProfile.location.state}
                {verifiedProfile.clusterOrVillage ? ` (${verifiedProfile.clusterOrVillage})` : ''}
                <br />
                <strong>Specializations:</strong>{' '}
                {verifiedProfile.craftSpecializations.join(', ') || 'Traditional Craft'}
              </p>
            </article>

            <article className={styles.card}>
              <h2 className={styles.cardTitle}>
                <Award size={18} /> Verification Credentials
              </h2>
              <p className={styles.cardText}>
                <strong>Pehchan Card:</strong>{' '}
                {verifiedProfile.artisanPehchanCardNumber ?? 'Not submitted'}
                <br />
                <strong>GI Authorized User No:</strong>{' '}
                {verifiedProfile.giAuthorizedUserNumber ?? 'Not submitted'}
              </p>
            </article>
          </section>

          <section className={styles.cardWide} aria-label="Workshop Products" style={{ marginBottom: 24 }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
                flexWrap: 'wrap',
                marginBottom: 16,
              }}
            >
              <div>
                <h2 className={styles.cardTitle} style={{ marginBottom: 4 }}>
                  <Package size={18} /> My Products &amp; Inventory
                </h2>
                <p className={styles.cardText} style={{ marginBottom: 0 }}>
                  New or materially edited products require admin moderation before appearing in the
                  public marketplace.
                </p>
              </div>
              <button type="button" className={styles.primaryBtn} onClick={openCreateForm}>
                <Plus size={16} /> Add New Product
              </button>
            </div>

            {formSuccess && (
              <div
                role="status"
                style={{
                  padding: '12px 16px',
                  borderRadius: 10,
                  background: '#ecfdf5',
                  color: '#065f46',
                  border: '1px solid #a7f3d0',
                  marginBottom: 16,
                  fontSize: '0.9rem',
                }}
              >
                {formSuccess}
              </div>
            )}

            {isFormOpen && (
              <form
                onSubmit={(e) => void handleProductSubmit(e)}
                style={{
                  padding: 20,
                  borderRadius: 12,
                  border: '1px solid var(--color-border-light)',
                  background: 'var(--color-bg-secondary, #faf8f5)',
                  marginBottom: 20,
                  display: 'grid',
                  gap: 14,
                }}
              >
                <h3 style={{ margin: 0, fontSize: '1.05rem' }}>
                  {editingProductId ? 'Edit Product' : 'Create New Product'}
                </h3>

                {formError && (
                  <div
                    role="alert"
                    style={{
                      padding: '10px 14px',
                      borderRadius: 8,
                      background: '#fef2f2',
                      color: '#b91c1c',
                      border: '1px solid #fecaca',
                      fontSize: '0.9rem',
                    }}
                  >
                    {formError}
                  </div>
                )}

                <label style={{ display: 'grid', gap: 4, fontSize: '0.9rem' }}>
                  <span>Product Title *</span>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g., Hand-Embroidered Lucknowi Chikankari Kurta"
                    style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db' }}
                  />
                </label>

                <label style={{ display: 'grid', gap: 4, fontSize: '0.9rem' }}>
                  <span>Description *</span>
                  <textarea
                    rows={3}
                    required
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe craftsmanship, materials, weave/embroidery details..."
                    style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db' }}
                  />
                </label>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                    gap: 12,
                  }}
                >
                  <label style={{ display: 'grid', gap: 4, fontSize: '0.9rem' }}>
                    <span>Category *</span>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value as CraftCategory)}
                      style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db' }}
                    >
                      {CATEGORY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label style={{ display: 'grid', gap: 4, fontSize: '0.9rem' }}>
                    <span>Craft Tradition</span>
                    <select
                      value={craftSlug}
                      onChange={(e) => setCraftSlug(e.target.value)}
                      style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db' }}
                    >
                      <option value="">Select Craft (Optional)</option>
                      {crafts.map((c) => (
                        <option key={c.slug} value={c.slug}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label style={{ display: 'grid', gap: 4, fontSize: '0.9rem' }}>
                    <span>Origin District</span>
                    <select
                      value={districtSlug}
                      onChange={(e) => setDistrictSlug(e.target.value)}
                      style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db' }}
                    >
                      <option value="">Workshop Default</option>
                      {districts.map((d) => (
                        <option key={d.slug} value={d.slug}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                    gap: 12,
                  }}
                >
                  <label style={{ display: 'grid', gap: 4, fontSize: '0.9rem' }}>
                    <span>Price (₹ INR) *</span>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      required
                      value={priceRupees}
                      onChange={(e) => setPriceRupees(e.target.value)}
                      placeholder="2850"
                      style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db' }}
                    />
                  </label>

                  <label style={{ display: 'grid', gap: 4, fontSize: '0.9rem' }}>
                    <span>Available Stock *</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      required
                      value={stockCount}
                      onChange={(e) => setStockCount(e.target.value)}
                      style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db' }}
                    />
                  </label>

                  <label style={{ display: 'grid', gap: 4, fontSize: '0.9rem' }}>
                    <span>Origin Cluster</span>
                    <input
                      type="text"
                      value={originCluster}
                      onChange={(e) => setOriginCluster(e.target.value)}
                      placeholder="e.g., Old Chowk Cluster"
                      style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db' }}
                    />
                  </label>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                    gap: 12,
                  }}
                >
                  <label style={{ display: 'grid', gap: 4, fontSize: '0.9rem' }}>
                    <span>Techniques (comma-separated)</span>
                    <input
                      type="text"
                      value={techniquesInput}
                      onChange={(e) => setTechniquesInput(e.target.value)}
                      placeholder="Bakhiya, Murri, Jaali"
                      style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db' }}
                    />
                  </label>

                  <label style={{ display: 'grid', gap: 4, fontSize: '0.9rem' }}>
                    <span>Materials (comma-separated)</span>
                    <input
                      type="text"
                      value={materialsInput}
                      onChange={(e) => setMaterialsInput(e.target.value)}
                      placeholder="Mulmul Cotton, Silk Thread"
                      style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db' }}
                    />
                  </label>
                </div>

                <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => {
                      setIsFormOpen(false);
                      setEditingProductId(null);
                    }}
                  >
                    Cancel
                  </button>
                  <button type="submit" className={styles.primaryBtn} disabled={isSubmitting}>
                    {isSubmitting
                      ? 'Saving...'
                      : editingProductId
                        ? 'Save Changes & Submit for Review'
                        : 'Submit Product for Review'}
                  </button>
                </div>
              </form>
            )}

            {productsLoading ? (
              <p style={{ color: 'var(--color-text-secondary)' }}>Loading your products...</p>
            ) : productsError ? (
              <div role="alert" style={{ color: '#b91c1c', display: 'grid', gap: 10 }}>
                <p style={{ margin: 0 }}>{productsError}</p>
                <div>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => token && void loadStudioProducts(token)}
                  >
                    Retry Loading Products
                  </button>
                </div>
              </div>
            ) : products.length === 0 ? (
              <p style={{ color: 'var(--color-text-secondary)', margin: 0 }}>
                You have not listed any products yet. Click &ldquo;Add New Product&rdquo; to submit
                your first craft item for moderation.
              </p>
            ) : (
              <div style={{ display: 'grid', gap: 12 }}>
                {products.map((item) => {
                  const statusInfo = getProductStatusBadge(item.status);
                  return (
                    <article
                      key={item.id}
                      style={{
                        padding: 16,
                        borderRadius: 10,
                        border: '1px solid var(--color-border-light)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: 16,
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ flex: '1 1 280px' }}>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: '1rem' }}>{item.title}</strong>
                          <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
                          {item.isGiCraftItem && <Badge variant="gi">GI Tagged</Badge>}
                        </div>
                        <p
                          style={{
                            margin: '6px 0',
                            fontSize: '0.88rem',
                            color: 'var(--color-text-secondary)',
                          }}
                        >
                          {formatPaise(item.priceInPaise)} &bull; Stock: {item.stockCount} &bull;{' '}
                          {item.originDistrict ?? 'Uttar Pradesh'}
                        </p>
                        {item.moderationNote && (
                          <p
                            style={{
                              margin: '6px 0 0',
                              fontSize: '0.85rem',
                              color: item.status === 'archived' ? '#b91c1c' : '#065f46',
                            }}
                          >
                            <strong>Moderation Note:</strong> {item.moderationNote}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        onClick={() => openEditForm(item)}
                      >
                        <Edit3 size={14} /> Edit
                      </button>

                      <div style={{ width: '100%', paddingTop: 10, borderTop: '1px solid #f1f5f9' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
                          <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>
                            Product Images ({item.images.length}/6)
                          </span>
                          <label
                            className={styles.secondaryBtn}
                            style={{ cursor: imageBusyProductId === item.id ? 'not-allowed' : 'pointer', fontSize: '0.82rem', padding: '5px 10px' }}
                          >
                            {imageBusyProductId === item.id ? 'Uploading...' : 'Upload Image'}
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              disabled={imageBusyProductId === item.id || item.images.length >= 6}
                              onChange={(e) => void handleImageFileChange(item.id, e)}
                              style={{ display: 'none' }}
                            />
                          </label>
                        </div>

                        {imageFeedback?.productId === item.id && (
                          <p
                            role={imageFeedback.isError ? 'alert' : 'status'}
                            style={{
                              margin: '0 0 8px',
                              fontSize: '0.82rem',
                              color: imageFeedback.isError ? '#b91c1c' : '#065f46',
                            }}
                          >
                            {imageFeedback.message}
                          </p>
                        )}

                        {item.images.length > 0 ? (
                          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                            {item.images.map((img) => (
                              <div
                                key={img.id}
                                style={{
                                  border: img.isPrimary ? '2px solid var(--color-primary)' : '1px solid #e2e8f0',
                                  borderRadius: 8,
                                  padding: 6,
                                  display: 'grid',
                                  gap: 4,
                                  width: 112,
                                }}
                              >
                                <img
                                  src={img.url}
                                  alt={img.altText || item.title}
                                  style={{ width: '100%', height: 76, objectFit: 'cover', borderRadius: 4 }}
                                />
                                <div style={{ display: 'flex', gap: 4, justifyContent: 'space-between' }}>
                                  {!img.isPrimary ? (
                                    <button
                                      type="button"
                                      disabled={imageBusyProductId === item.id}
                                      onClick={() => void handleSetPrimaryImage(item, img.id)}
                                      style={{ fontSize: '0.72rem', padding: '2px 4px', cursor: 'pointer' }}
                                    >
                                      Primary
                                    </button>
                                  ) : (
                                    <span style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--color-primary)' }}>
                                      Primary
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    disabled={imageBusyProductId === item.id}
                                    onClick={() => void handleDeleteImage(item.id, img.id)}
                                    style={{ fontSize: '0.72rem', padding: '2px 4px', color: '#b91c1c', cursor: 'pointer' }}
                                  >
                                    Delete
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--color-text-secondary)' }}>
                            No images uploaded yet (JPEG, PNG, or WebP up to 5 MB).
                          </p>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <section className={styles.cardWide} aria-label="Studio Actions">
            <h2 className={styles.cardTitle}>
              <Store size={18} /> Storefront &amp; Provenance Readiness
            </h2>
            <p className={styles.cardText}>
              Your workshop is approved to participate in the CraftSure AI verified catalogue.
              Statutory GI badges are displayed on products independently once your GI Authorized
              User certificate is validated by platform administrators.
            </p>
            {verifiedProfile.approvalNote && (
              <p className={styles.cardText}>
                <strong>Reviewer Note:</strong> {verifiedProfile.approvalNote}
              </p>
            )}
            <div className={styles.actions}>
              <Link href="/browse" className={styles.primaryBtn}>
                Explore Regional Catalogue <ArrowRight size={16} />
              </Link>
              <Link href="/districts" className={styles.secondaryBtn}>
                View UP ODOP Districts
              </Link>
            </div>
          </section>
        </div>
      </main>
    </>
  );
}
