'use client';

import { useEffect, useState, useCallback, type FormEvent, type ChangeEvent } from 'react';
import { Plus, Edit3, Package, Search } from 'lucide-react';
import type { CraftCategory, CraftDefinition, District } from '@craftsure/shared-types';
import { useAuth } from '@/lib/auth/AuthContext';
import {
  api,
  type ArtisanProductInput,
  type ModeratedProduct,
} from '@/lib/api/client';
import { useArtisanStudio } from '@/components/dashboard/ArtisanShell';
import { Badge } from '@/components/ui/Badge/Badge';
import { Button } from '@/components/ui/Button/Button';
import { Input } from '@/components/ui/Input/Input';
import { EmptyState } from '@/components/ui/EmptyState/EmptyState';
import { ErrorMessage } from '@/components/ui/ErrorMessage/ErrorMessage';
import { Skeleton } from '@/components/ui/Skeleton/Skeleton';
import { formatPaise } from '@/lib/utils/currency';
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

type StatusFilter = 'all' | 'active' | 'draft' | 'out_of_stock' | 'archived';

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

export default function ArtisanProductsPage() {
  const studio = useArtisanStudio();
  const { token } = useAuth();

  const [products, setProducts] = useState<ModeratedProduct[]>([]);
  const [productsLoading, setProductsLoading] = useState(true);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [crafts, setCrafts] = useState<CraftDefinition[]>([]);
  const [districts, setDistricts] = useState<District[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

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
  const [imageFeedback, setImageFeedback] = useState<{
    productId: string;
    message: string;
    isError?: boolean;
  } | null>(null);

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
    if (!token) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadStudioProducts(token);
    });
    return () => {
      active = false;
    };
  }, [token, loadStudioProducts]);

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
    setOriginCluster(studio?.artisanProfile.clusterOrVillage ?? '');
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

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredProducts = products.filter((item) => {
    if (statusFilter !== 'all' && item.status !== statusFilter) {
      return false;
    }
    if (!normalizedQuery) return true;
    return (
      item.title.toLowerCase().includes(normalizedQuery) ||
      item.craftType.toLowerCase().includes(normalizedQuery) ||
      (item.originDistrict ?? '').toLowerCase().includes(normalizedQuery)
    );
  });

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Workshop Catalogue</p>
          <h1 className={styles.title}>
            <Package size={24} aria-hidden={true} /> Products &amp; Moderation
          </h1>
          <p className={styles.subtitle}>
            Submit new craft pieces for moderation, update stock or pricing, and manage product
            photography.
          </p>
        </div>
        <Button
          type="button"
          leftIcon={<Plus size={16} aria-hidden={true} />}
          onClick={openCreateForm}
        >
          Add New Product
        </Button>
      </header>

      {formSuccess && (
        <div role="status" className={styles.successBanner}>
          {formSuccess}
        </div>
      )}

      {isFormOpen && (
        <section className={styles.formCard} aria-label={editingProductId ? 'Edit Product' : 'Add Product'}>
          <div className={styles.formHeader}>
            <h2 className={styles.formTitle}>
              {editingProductId ? 'Edit Product' : 'Submit New Product'}
            </h2>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setIsFormOpen(false);
                setEditingProductId(null);
              }}
            >
              Cancel
            </Button>
          </div>

          {formError && (
            <div role="alert" className={styles.errorBanner}>
              {formError}
            </div>
          )}

          <form onSubmit={(e) => void handleProductSubmit(e)} className={styles.form}>
            <Input
              id="product-title"
              label="Product Title"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Hand-Embroidered Lucknowi Chikankari Kurta"
            />

            <div className={styles.fieldGroup}>
              <label htmlFor="product-description" className={styles.label}>
                Description <span aria-label="required">*</span>
              </label>
              <textarea
                id="product-description"
                rows={3}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe craftsmanship, fabric or material, and origin details..."
                className={styles.textarea}
              />
            </div>

            <div className={styles.fieldGrid}>
              <div className={styles.fieldGroup}>
                <label htmlFor="product-category" className={styles.label}>
                  Category
                </label>
                <select
                  id="product-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as CraftCategory)}
                  className={styles.select}
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="product-craft" className={styles.label}>
                  Craft Tradition
                </label>
                <select
                  id="product-craft"
                  value={craftSlug}
                  onChange={(e) => setCraftSlug(e.target.value)}
                  className={styles.select}
                >
                  <option value="">Select craft (optional)</option>
                  {crafts.map((c) => (
                    <option key={c.slug} value={c.slug}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="product-district" className={styles.label}>
                  UP District
                </label>
                <select
                  id="product-district"
                  value={districtSlug}
                  onChange={(e) => setDistrictSlug(e.target.value)}
                  className={styles.select}
                >
                  <option value="">Workshop home district</option>
                  {districts.map((d) => (
                    <option key={d.slug} value={d.slug}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <Input
                id="product-price"
                label="Price (₹ INR)"
                type="number"
                min="1"
                step="1"
                required
                value={priceRupees}
                onChange={(e) => setPriceRupees(e.target.value)}
                placeholder="2850"
              />

              <Input
                id="product-stock"
                label="Stock Count"
                type="number"
                min="0"
                step="1"
                required
                value={stockCount}
                onChange={(e) => setStockCount(e.target.value)}
              />

              <Input
                id="product-cluster"
                label="Origin Cluster / Village"
                value={originCluster}
                onChange={(e) => setOriginCluster(e.target.value)}
                placeholder="e.g. Old Chowk / Madanpura"
              />
            </div>

            <div className={styles.fieldGrid}>
              <Input
                id="product-techniques"
                label="Techniques (comma-separated)"
                value={techniquesInput}
                onChange={(e) => setTechniquesInput(e.target.value)}
                placeholder="Shadow Work, Jaali, Murri"
              />
              <Input
                id="product-materials"
                label="Materials (comma-separated)"
                value={materialsInput}
                onChange={(e) => setMaterialsInput(e.target.value)}
                placeholder="Pure Mulmul Cotton, Silk Thread"
              />
            </div>

            <div className={styles.formActions}>
              <Button type="submit" isLoading={isSubmitting}>
                {isSubmitting
                  ? 'Saving...'
                  : editingProductId
                    ? 'Save Changes & Submit for Review'
                    : 'Submit Product for Review'}
              </Button>
            </div>
          </form>
        </section>
      )}

      {/* Search & Filter Toolbar */}
      <section className={styles.toolbar} aria-label="Filter workshop products">
        <div className={styles.searchWrap}>
          <Input
            id="product-search"
            label="Search products"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by title, craft, or district..."
            leftAddon={<Search size={16} aria-hidden={true} />}
          />
        </div>
        <div className={styles.filterGroup}>
          <label htmlFor="product-status-filter" className={styles.label}>
            Status
          </label>
          <select
            id="product-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            className={styles.select}
          >
            <option value="all">All ({products.length})</option>
            <option value="active">Published</option>
            <option value="draft">Pending Review</option>
            <option value="out_of_stock">Out of Stock</option>
            <option value="archived">Rejected / Archived</option>
          </select>
        </div>
      </section>

      {/* Product List */}
      {productsLoading ? (
        <div className={styles.list}>
          <Skeleton height="140px" />
          <Skeleton height="140px" />
        </div>
      ) : productsError ? (
        <ErrorMessage
          title="Could not load your products"
          message={productsError}
          onRetry={() => token && void loadStudioProducts(token)}
        />
      ) : filteredProducts.length === 0 ? (
        <EmptyState
          title={
            products.length === 0
              ? 'No products listed yet'
              : 'No products match your current filter'
          }
          description={
            products.length === 0
              ? 'Submit your first handcrafted piece for admin moderation review.'
              : 'Try clearing your search query or switching the status filter.'
          }
          action={
            products.length === 0 ? (
              <Button type="button" onClick={openCreateForm}>
                Add New Product
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className={styles.list}>
          {filteredProducts.map((item) => {
            const statusInfo = getProductStatusBadge(item.status);
            return (
              <article key={item.id} className={styles.productCard}>
                <div className={styles.productTop}>
                  <div className={styles.productInfo}>
                    <div className={styles.productBadges}>
                      <h2 className={styles.productTitle}>{item.title}</h2>
                      <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
                      {item.isGiCraftItem && <Badge variant="gi">GI Tagged</Badge>}
                    </div>
                    <p className={styles.productMeta}>
                      {formatPaise(item.priceInPaise)} &bull; Stock: {item.stockCount} &bull;{' '}
                      {item.originDistrict ?? 'Uttar Pradesh'}
                    </p>
                    {item.moderationNote && (
                      <p
                        className={
                          item.status === 'archived'
                            ? styles.moderationNoteError
                            : styles.moderationNoteOk
                        }
                      >
                        <strong>Moderation Note:</strong> {item.moderationNote}
                      </p>
                    )}
                  </div>

                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    leftIcon={<Edit3 size={14} aria-hidden={true} />}
                    onClick={() => openEditForm(item)}
                  >
                    Edit
                  </Button>
                </div>

                {/* Images Section */}
                <div className={styles.imagesSection}>
                  <div className={styles.imagesHeader}>
                    <span className={styles.imagesTitle}>
                      Product Images ({item.images.length}/6)
                    </span>
                    <label
                      className={`${styles.uploadLabel} ${
                        imageBusyProductId === item.id || item.images.length >= 6
                          ? styles.uploadDisabled
                          : ''
                      }`}
                    >
                      {imageBusyProductId === item.id ? 'Uploading...' : 'Upload Image'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        disabled={imageBusyProductId === item.id || item.images.length >= 6}
                        onChange={(e) => void handleImageFileChange(item.id, e)}
                        className="visually-hidden"
                      />
                    </label>
                  </div>

                  {imageFeedback?.productId === item.id && (
                    <p
                      role={imageFeedback.isError ? 'alert' : 'status'}
                      className={
                        imageFeedback.isError ? styles.imageFeedbackErr : styles.imageFeedbackOk
                      }
                    >
                      {imageFeedback.message}
                    </p>
                  )}

                  {item.images.length > 0 ? (
                    <div className={styles.imageGrid}>
                      {item.images.map((img) => (
                        <div
                          key={img.id}
                          className={`${styles.imageThumbCard} ${
                            img.isPrimary ? styles.imageThumbPrimary : ''
                          }`}
                        >
                          <img
                            src={img.url}
                            alt={img.altText || item.title}
                            className={styles.imageThumb}
                          />
                          <div className={styles.imageActions}>
                            {!img.isPrimary ? (
                              <button
                                type="button"
                                disabled={imageBusyProductId === item.id}
                                onClick={() => void handleSetPrimaryImage(item, img.id)}
                                className={styles.imageActionBtn}
                              >
                                Primary
                              </button>
                            ) : (
                              <span className={styles.primaryTag}>Primary</span>
                            )}
                            <button
                              type="button"
                              disabled={imageBusyProductId === item.id}
                              onClick={() => void handleDeleteImage(item.id, img.id)}
                              className={styles.imageDeleteBtn}
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className={styles.noImagesText}>
                      No images uploaded yet (JPEG, PNG, or WebP up to 5 MB).
                    </p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
