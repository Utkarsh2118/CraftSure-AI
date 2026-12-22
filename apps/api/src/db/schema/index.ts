import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  integer,
  bigint,
  boolean,
  timestamp,
  pgEnum,
  index,
  uniqueIndex,
  check,
  foreignKey,
} from 'drizzle-orm/pg-core';

// ── Enums ─────────────────────────────────────────────────────────────────────

export const userRoleEnum = pgEnum('user_role', [
  'buyer',
  'artisan',
  'store_admin',
  'platform_admin',
]);

export const craftCategoryEnum = pgEnum('craft_category', [
  'textiles_handloom',
  'metal_glass',
  'woodwork',
  'pottery_ceramics',
  'natural_fibre',
  'stone_inlay',
  'leather_craft',
  'other',
]);

export const approvalStatusEnum = pgEnum('approval_status', [
  'pending',
  'approved',
  'rejected',
  'suspended',
]);

export const verificationTierEnum = pgEnum('verification_tier', [
  'unverified',
  'phone_verified',
  'identity_verified',
  'master_craftsperson',
]);

export const giAuthorizationStatusEnum = pgEnum('gi_authorization_status', [
  'none',
  'applied',
  'submitted_for_review',
  'gi_authorized_user',
  'rejected',
  'revoked',
]);

export const associationTypeEnum = pgEnum('association_type', [
  'primary_traditional_hub',
  'secondary_cluster',
  'historical_spread',
]);

export const officialSourceStatusEnum = pgEnum('official_source_status', [
  'verified_official_source',
  'provisional_pending_verification',
]);

export const productStatusEnum = pgEnum('product_status', [
  'draft',
  'active',
  'out_of_stock',
  'archived',
]);

export const orderStatusEnum = pgEnum('order_status', [
  'pending',
  'confirmed',
  'shipped',
  'delivered',
  'cancelled',
  'refunded',
]);

export const craftTypeEnum = pgEnum('craft_type', ['chikankari', 'zardozi', 'kashida', 'phulkari']);

export const storeStatusEnum = pgEnum('store_status', [
  'pending',
  'approved',
  'changes_requested',
  'rejected',
  'suspended',
  'archived',
]);

export const storeApplicationStatusEnum = pgEnum('store_application_status', [
  'pending',
  'approved',
  'changes_requested',
  'rejected',
]);

export const storeMemberRoleEnum = pgEnum('store_member_role', ['owner', 'manager', 'staff']);

export const storeMemberStatusEnum = pgEnum('store_member_status', [
  'pending_invite',
  'active',
  'inactive',
  'revoked',
]);

// ── Users ─────────────────────────────────────────────────────────────────────

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull().unique(),
    emailVerified: boolean('email_verified').notNull().default(false),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    phone: text('phone'),
    phoneVerified: boolean('phone_verified').notNull().default(false),
    phoneVerifiedAt: timestamp('phone_verified_at', { withTimezone: true }),
    role: userRoleEnum('role').notNull().default('buyer'),
    displayName: text('display_name').notNull(),
    avatarUrl: text('avatar_url'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    phoneVerifiedUnique: uniqueIndex('users_phone_verified_unique')
      .on(table.phone)
      .where(sql`${table.phone} IS NOT NULL AND ${table.phoneVerified} = true`),
    phoneFormatCheck: check(
      'users_phone_e164_check',
      sql`${table.phone} IS NULL OR ${table.phone} ~ '^\\+91[0-9]{10}$'`,
    ),
  }),
);

// ── Districts ─────────────────────────────────────────────────────────────────

export const districts = pgTable(
  'districts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: text('slug').notNull().unique(), // e.g. 'varanasi', 'moradabad'
    name: text('name').notNull(), // e.g. 'Varanasi'
    division: text('division').notNull(), // e.g. 'Varanasi Division'
    state: text('state').notNull().default('Uttar Pradesh'),
    heroImageUrl: text('hero_image_url'),
    overview: text('overview').notNull().default(''),
    odopPortalUrl: text('odop_portal_url').notNull(), // https://odopup.in/en/districts
    odopFocalCrafts: text('odop_focal_crafts').array().notNull().default([]),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    slugIdx: uniqueIndex('districts_slug_idx').on(table.slug),
    divisionIdx: index('districts_division_idx').on(table.division),
    isActiveIdx: index('districts_is_active_idx').on(table.isActive),
  }),
);

// ── Craft Definitions ─────────────────────────────────────────────────────────

export const craftDefinitions = pgTable(
  'craft_definitions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: text('slug').notNull().unique(), // e.g. 'gulabi-meenakari', 'tarkashi'
    name: text('name').notNull(), // e.g. 'Gulabi Meenakari'
    category: craftCategoryEnum('category').notNull(),
    giRegistered: boolean('gi_registered').notNull().default(false),
    giRegistrationNumber: text('gi_registration_number'), // e.g. '542'
    giRegistrationYear: integer('gi_registration_year'),
    description: text('description').notNull(),
    historicalContext: text('historical_context').notNull().default(''),
    standardTechniques: text('standard_techniques').array().notNull().default([]),
    typicalMaterials: text('typical_materials').array().notNull().default([]),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    slugIdx: uniqueIndex('craft_definitions_slug_idx').on(table.slug),
    categoryIdx: index('craft_definitions_category_idx').on(table.category),
    giRegisteredIdx: index('craft_definitions_gi_idx').on(table.giRegistered),
  }),
);

// ── Craft-Districts Many-to-Many ──────────────────────────────────────────────

export const craftDistricts = pgTable(
  'craft_districts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    craftDefinitionId: uuid('craft_definition_id')
      .notNull()
      .references(() => craftDefinitions.id, { onDelete: 'restrict' }),
    districtId: uuid('district_id')
      .notNull()
      .references(() => districts.id, { onDelete: 'restrict' }),
    associationType: associationTypeEnum('association_type')
      .notNull()
      .default('primary_traditional_hub'),
    officialSourceStatus: officialSourceStatusEnum('official_source_status')
      .notNull()
      .default('provisional_pending_verification'),

    // Data Provenance & Verification Tracking
    sourceTitle: text('source_title').notNull(),
    sourceUrl: text('source_url').notNull(),
    retrievalDate: timestamp('retrieval_date', { withTimezone: true }).notNull().defaultNow(),
    sourceCitation: text('source_citation').notNull(),
    sourceDocumentUrl: text('source_document_url'),
    isOdopRecognized: boolean('is_odop_recognized').notNull().default(false),

    // Dispute & Uncertainty Flagging
    flaggedForManualReview: boolean('flagged_for_manual_review').notNull().default(false),
    reviewNotes: text('review_notes'),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    craftDistrictUnique: uniqueIndex('craft_districts_composite_idx').on(
      table.craftDefinitionId,
      table.districtId,
    ),
    districtIdx: index('craft_districts_district_idx').on(table.districtId),
    craftIdx: index('craft_districts_craft_idx').on(table.craftDefinitionId),
    officialStatusIdx: index('craft_districts_status_idx').on(table.officialSourceStatus),
    manualReviewIdx: index('craft_districts_review_idx').on(table.flaggedForManualReview),
  }),
);

// ── Artisan Profiles ──────────────────────────────────────────────────────────

export const artisanProfiles = pgTable(
  'artisan_profiles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: 'cascade' }),
    shopName: text('shop_name').notNull(),
    bio: text('bio').notNull().default(''),
    districtId: uuid('district_id').references(() => districts.id, { onDelete: 'restrict' }),
    clusterOrVillage: text('cluster_or_village'),
    tehsil: text('tehsil'),
    locationCity: text('location_city').notNull(),
    locationState: text('location_state').notNull().default('Uttar Pradesh'),
    pincode: text('pincode'),

    // Specific craft specializations (references to craft_definitions slugs)
    craftSpecializations: text('craft_specializations').array().notNull().default([]),

    // Independent verification axes
    approvalStatus: approvalStatusEnum('approval_status').notNull().default('pending'),
    approvalNote: text('approval_note'),
    verificationTier: verificationTierEnum('verification_tier').notNull().default('unverified'),
    artisanPehchanCardNumber: text('artisan_pehchan_card_number'), // Ministry of Textiles ID

    // Explicit statutory GI status
    giAuthorizationStatus: giAuthorizationStatusEnum('gi_authorization_status')
      .notNull()
      .default('none'),
    giAuthorizedUserNumber: text('gi_authorized_user_number'), // e.g. 'GI/AU/7890/12'
    giCertificateDocumentUrl: text('gi_certificate_document_url'),
    giCertificateUrl: text('gi_certificate_url'), // Legacy backward-compatibility alias
    giRegistrationValidUntil: timestamp('gi_registration_valid_until', { withTimezone: true }),

    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    districtIdx: index('artisan_profiles_district_idx').on(table.districtId),
    approvalIdx: index('artisan_profiles_approval_idx').on(table.approvalStatus),
    giStatusIdx: index('artisan_profiles_gi_status_idx').on(table.giAuthorizationStatus),
  }),
);

// ── Stores & Store Applications (Phase 1.3.3) ─────────────────────────────────

export const stores = pgTable(
  'stores',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    districtId: uuid('district_id').references(() => districts.id, { onDelete: 'restrict' }),
    locationCity: text('location_city').notNull(),
    locationState: text('location_state').notNull().default('Uttar Pradesh'),
    status: storeStatusEnum('status').notNull().default('pending'),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    reviewedByAdminId: uuid('reviewed_by_admin_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    suspensionReason: text('suspension_reason'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    suspendedAt: timestamp('suspended_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    slugIdx: uniqueIndex('stores_slug_idx').on(table.slug),
    statusIdx: index('stores_status_idx').on(table.status),
    districtIdx: index('stores_district_idx').on(table.districtId),
    nameLengthCheck: check('stores_name_length_check', sql`char_length(trim(${table.name})) >= 2`),
  }),
);

export const storeApplications = pgTable(
  'store_applications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicantUserId: uuid('applicant_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    proposedSlug: text('proposed_slug').notNull(),
    proposedName: text('proposed_name').notNull(),
    description: text('description').notNull().default(''),
    districtId: uuid('district_id').references(() => districts.id, { onDelete: 'restrict' }),
    locationCity: text('location_city').notNull(),
    locationState: text('location_state').notNull().default('Uttar Pradesh'),
    status: storeApplicationStatusEnum('status').notNull().default('pending'),
    reviewedByAdminId: uuid('reviewed_by_admin_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    reviewNote: text('review_note'),
    approvedStoreId: uuid('approved_store_id').references(() => stores.id, {
      onDelete: 'restrict',
    }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    pendingSlugUniqueIdx: uniqueIndex('store_applications_pending_slug_uidx')
      .on(table.proposedSlug)
      .where(sql`${table.status} = 'pending'`),
    pendingApplicantUniqueIdx: uniqueIndex('store_applications_pending_applicant_uidx')
      .on(table.applicantUserId)
      .where(sql`${table.status} = 'pending'`),
    statusIdx: index('store_applications_status_idx').on(table.status),
    applicantIdx: index('store_applications_applicant_idx').on(table.applicantUserId),
    nameLengthCheck: check(
      'store_applications_name_length_check',
      sql`char_length(trim(${table.proposedName})) >= 2`,
    ),
  }),
);

export const storeMembers = pgTable(
  'store_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'restrict' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    memberRole: storeMemberRoleEnum('member_role').notNull(),
    status: storeMemberStatusEnum('status').notNull().default('pending_invite'),
    invitedByUserId: uuid('invited_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    storeUserUniqueIdx: uniqueIndex('store_members_store_user_uidx').on(
      table.storeId,
      table.userId,
    ),
    userStatusIdx: index('store_members_user_status_idx').on(table.userId, table.status),
    storeStatusIdx: index('store_members_store_status_idx').on(table.storeId, table.status),
  }),
);

// ── Products ──────────────────────────────────────────────────────────────────

export const products = pgTable(
  'products',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerType: text('owner_type').notNull().default('legacy_unowned'),
    ownerStoreId: uuid('owner_store_id').references(() => stores.id, { onDelete: 'restrict' }),
    artisanId: uuid('artisan_id').references(() => artisanProfiles.id, { onDelete: 'cascade' }),
    craftDefinitionId: uuid('craft_definition_id').references(() => craftDefinitions.id, {
      onDelete: 'restrict',
    }),
    districtId: uuid('district_id').references(() => districts.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),

    // Separated metadata fields
    category: craftCategoryEnum('category'),
    craftType: text('craft_type').notNull(), // e.g. 'chikankari', 'banarasi_silk', 'moradabad_metalware'
    techniques: text('techniques').array().notNull().default([]),
    materials: text('materials').array().notNull().default([]),
    fabric: text('fabric'), // Legacy backward-compatibility field

    // Structured origin cluster
    originCluster: text('origin_cluster'),
    originDistrict: text('origin_district'),

    // Authenticity & Certification
    isGiCraftItem: boolean('is_gi_craft_item').notNull().default(false),
    giBatchReference: text('gi_batch_reference'),

    // Media licensing & source transparency
    sourceOrganization: text('source_organization'),
    licenseType: text('license_type').notNull().default('artisan_commercial'),
    attributionText: text('attribution_text'),

    // Commercials (Integer paise)
    priceInPaise: integer('price_in_paise').notNull(),
    stockCount: integer('stock_count').notNull().default(0),
    status: productStatusEnum('status').notNull().default('draft'),
    tags: text('tags').array().notNull().default([]),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    artisanIdx: index('products_artisan_idx').on(table.artisanId),
    craftIdx: index('products_craft_idx').on(table.craftDefinitionId),
    districtIdx: index('products_district_idx').on(table.districtId),
    categoryStatusIdx: index('products_category_status_idx').on(table.category, table.status),
    priceIdx: index('products_price_idx').on(table.priceInPaise),
    ownerTypeStoreIdx: index('products_owner_type_store_idx').on(
      table.ownerType,
      table.ownerStoreId,
    ),
    ownershipIntegrityCheck: check(
      'products_ownership_integrity_check',
      sql`(${table.ownerType} = 'artisan' AND ${table.artisanId} IS NOT NULL AND ${table.ownerStoreId} IS NULL) OR (${table.ownerType} = 'store' AND ${table.ownerStoreId} IS NOT NULL AND ${table.artisanId} IS NULL) OR (${table.ownerType} = 'legacy_unowned' AND ${table.artisanId} IS NULL AND ${table.ownerStoreId} IS NULL)`,
    ),
  }),
);

// ── Product Images ────────────────────────────────────────────────────────────

export const productImages = pgTable(
  'product_images',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    thumbnailUrl: text('thumbnail_url'),
    altText: text('alt_text').notNull().default(''),
    isPrimary: boolean('is_primary').notNull().default(false),
    displayOrder: integer('display_order').notNull().default(0),

    // Media provenance & licensing
    mediaRightsHolder: text('media_rights_holder'),
    licenseType: text('license_type').notNull().default('artisan_uploaded'),
    sha256Hash: text('sha256_hash'),
    fileSizeBytes: integer('file_size_bytes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    productOrderIdx: index('product_images_order_idx').on(table.productId, table.displayOrder),
    sha256Idx: index('product_images_sha256_idx').on(table.sha256Hash),
  }),
);

// ── Administrative Audit Logs ─────────────────────────────────────────────────

export const adminAuditLogs = pgTable(
  'admin_audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    actorId: uuid('actor_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    action: text('action').notNull(), // 'APPROVE_ARTISAN', 'VERIFY_GI_CERTIFICATE', 'REJECT_GI'
    targetEntity: text('target_entity').notNull(), // 'artisan_profile', 'product'
    targetId: uuid('target_id').notNull(),
    previousState: text('previous_state'),
    newState: text('new_state').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    storeId: uuid('store_id').references(() => stores.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    targetIdx: index('admin_audit_target_idx').on(table.targetEntity, table.targetId),
    actorIdx: index('admin_audit_actor_idx').on(table.actorId),
    storeIdx: index('admin_audit_store_idx').on(table.storeId, table.createdAt),
  }),
);

// ── AI Inference Logs (Phase 3 Governance) ───────────────────────────────────

export const aiInferenceLogs = pgTable(
  'ai_inference_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requestImageHash: text('request_image_hash').notNull(),
    modelVersion: text('model_version').notNull(),
    weightsDigest: text('weights_digest').notNull(),
    predictedCraftDefinitionId: uuid('predicted_craft_definition_id').references(
      () => craftDefinitions.id,
    ),
    predictedDistrictId: uuid('predicted_district_id').references(() => districts.id),
    confidenceScore: integer('confidence_score_basis_points').notNull(), // 0–10000
    entropyScore: integer('entropy_basis_points').notNull(),
    isOodRejected: boolean('is_ood_rejected').notNull().default(false),
    latencyMs: integer('latency_ms').notNull(),
    userReportedIncorrect: boolean('user_reported_incorrect').default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    modelIdx: index('ai_inference_model_idx').on(table.modelVersion),
    imageHashIdx: index('ai_inference_image_hash_idx').on(table.requestImageHash),
  }),
);

// ── Orders (Demonstration & Escrow Orders) ───────────────────────────────────

export const orders = pgTable(
  'orders',
  {
    id: text('id').primaryKey(), // e.g. 'CS-UP-2026-123456'
    buyerId: uuid('buyer_id').references(() => users.id, { onDelete: 'set null' }),
    buyerName: text('buyer_name').notNull(),
    buyerEmail: text('buyer_email').notNull(),
    buyerPhone: text('buyer_phone').notNull(),
    status: orderStatusEnum('status').notNull().default('confirmed'),
    // Shipping address
    shippingAddressLine1: text('shipping_address_line1').notNull(),
    shippingAddressLine2: text('shipping_address_line2'),
    shippingCity: text('shipping_city').notNull(),
    shippingState: text('shipping_state').notNull().default('Uttar Pradesh'),
    shippingPincode: text('shipping_pincode').notNull(),
    shippingCountry: text('shipping_country').notNull().default('India'),
    // Commercials in integer paise
    subtotalInPaise: integer('subtotal_in_paise').notNull(),
    deliveryInPaise: integer('delivery_in_paise').notNull().default(0),
    totalInPaise: integer('total_in_paise').notNull(),
    paymentMethod: text('payment_method').notNull().default('upi'),
    paymentStatus: text('payment_status').notNull().default('pending'),
    razorpayOrderId: text('razorpay_order_id'),
    razorpayPaymentId: text('razorpay_payment_id'),
    razorpaySignature: text('razorpay_signature'),
    paymentVerifiedAt: timestamp('payment_verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    buyerIdx: index('orders_buyer_idx').on(table.buyerId),
    statusIdx: index('orders_status_idx').on(table.status),
    createdAtIdx: index('orders_created_at_idx').on(table.createdAt),
    razorpayOrderIdx: index('orders_razorpay_order_idx').on(table.razorpayOrderId),
  }),
);

// ── Artisan-Store Authorizations, Store Products & Inventory Ledger ──────────

export const artisanStoreAuthorizations = pgTable(
  'artisan_store_authorizations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    artisanId: uuid('artisan_id')
      .notNull()
      .references(() => artisanProfiles.id, { onDelete: 'restrict' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'restrict' }),
    productId: uuid('product_id').references(() => products.id, { onDelete: 'restrict' }),
    status: text('status').notNull().default('pending_artisan_consent'),
    initiatedByRole: text('initiated_by_role').notNull(),
    artisanConsentedAt: timestamp('artisan_consented_at', { withTimezone: true }),
    artisanConsentActorId: uuid('artisan_consent_actor_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revocationReason: text('revocation_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    idStoreUniqueIdx: uniqueIndex('artisan_store_auth_id_store_uidx').on(table.id, table.storeId),
    activeScopeUniqueIdx: uniqueIndex('artisan_store_auth_active_scope_uidx')
      .on(
        table.artisanId,
        table.storeId,
        sql`COALESCE(${table.productId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
      )
      .where(sql`${table.status} IN ('pending_artisan_consent', 'active')`),
    storeStatusIdx: index('artisan_store_auth_store_status_idx').on(table.storeId, table.status),
    artisanStatusIdx: index('artisan_store_auth_artisan_status_idx').on(
      table.artisanId,
      table.status,
    ),
    statusCheck: check(
      'artisan_store_auth_status_check',
      sql`${table.status} IN ('pending_artisan_consent', 'active', 'rejected', 'revoked', 'expired')`,
    ),
    initiatorCheck: check(
      'artisan_store_auth_initiator_check',
      sql`${table.initiatedByRole} IN ('artisan', 'platform_admin')`,
    ),
    consentCheck: check(
      'artisan_store_auth_consent_check',
      sql`${table.status} <> 'active' OR (${table.artisanConsentedAt} IS NOT NULL AND ${table.artisanConsentActorId} IS NOT NULL)`,
    ),
  }),
);

export const storeProducts = pgTable(
  'store_products',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'restrict' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    authorizationId: uuid('authorization_id'),
    listingStatus: text('listing_status').notNull().default('draft'),
    storePriceInPaise: integer('store_price_in_paise').notNull(),
    stockCount: integer('stock_count').notNull().default(0),
    sku: text('sku'),
    isFeatured: boolean('is_featured').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    storeProductUniqueIdx: uniqueIndex('store_products_store_product_uidx').on(
      table.storeId,
      table.productId,
    ),
    storeStatusIdx: index('store_products_store_status_idx').on(
      table.storeId,
      table.listingStatus,
    ),
    productStatusIdx: index('store_products_product_status_idx').on(
      table.productId,
      table.listingStatus,
    ),
    authStoreFk: foreignKey({
      name: 'store_products_auth_store_fk',
      columns: [table.authorizationId, table.storeId],
      foreignColumns: [artisanStoreAuthorizations.id, artisanStoreAuthorizations.storeId],
    }).onDelete('restrict'),
    listingStatusCheck: check(
      'store_products_listing_status_check',
      sql`${table.listingStatus} IN ('draft', 'active', 'paused', 'out_of_stock', 'archived')`,
    ),
    pricePositiveCheck: check(
      'store_products_price_positive_check',
      sql`${table.storePriceInPaise} > 0`,
    ),
    stockNonNegativeCheck: check(
      'store_products_stock_non_negative_check',
      sql`${table.stockCount} >= 0`,
    ),
  }),
);

export const storeInventoryLedger = pgTable(
  'store_inventory_ledger',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    storeProductId: uuid('store_product_id')
      .notNull()
      .references(() => storeProducts.id, { onDelete: 'restrict' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'restrict' }),
    actorUserId: uuid('actor_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    delta: integer('delta').notNull(),
    previousStock: integer('previous_stock').notNull(),
    newStock: integer('new_stock').notNull(),
    reason: text('reason').notNull(),
    referenceOrderId: text('reference_order_id').references(() => orders.id, {
      onDelete: 'restrict',
    }),
    idempotencyKey: text('idempotency_key').unique(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    listingCreatedIdx: index('store_inventory_ledger_listing_created_idx').on(
      table.storeProductId,
      table.createdAt,
    ),
    storeCreatedIdx: index('store_inventory_ledger_store_created_idx').on(
      table.storeId,
      table.createdAt,
    ),
    deltaNonZeroCheck: check('store_inventory_ledger_delta_nonzero_check', sql`${table.delta} <> 0`),
    prevNonNegativeCheck: check(
      'store_inventory_ledger_prev_non_negative_check',
      sql`${table.previousStock} >= 0`,
    ),
    newNonNegativeCheck: check(
      'store_inventory_ledger_new_non_negative_check',
      sql`${table.newStock} >= 0`,
    ),
    reasonCheck: check(
      'store_inventory_ledger_reason_check',
      sql`${table.reason} IN ('manual_adjustment', 'restock', 'order_reserved', 'order_cancelled_restore', 'initial_stock')`,
    ),
  }),
);

// ── Order Items ───────────────────────────────────────────────────────────────

export const orderItems = pgTable(
  'order_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    productId: text('product_id'),
    quantity: integer('quantity').notNull().default(1),
    snapshotPriceInPaise: integer('snapshot_price_in_paise').notNull(),
    snapshotTitle: text('snapshot_title').notNull(),
    snapshotImageUrl: text('snapshot_image_url'),
    storeId: uuid('store_id').references(() => stores.id, { onDelete: 'restrict' }),
    storeProductId: uuid('store_product_id').references(() => storeProducts.id, {
      onDelete: 'restrict',
    }),
    snapshotOwnerType: text('snapshot_owner_type'),
    snapshotArtisanId: uuid('snapshot_artisan_id'),
    snapshotLineSubtotalInPaise: bigint('snapshot_line_subtotal_in_paise', { mode: 'number' }),
    fulfillmentStatus: text('fulfillment_status').notNull().default('confirmed'),
    shippedAt: timestamp('shipped_at', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    orderIdx: index('order_items_order_idx').on(table.orderId),
    storeFulfillmentIdx: index('order_items_store_fulfillment_idx').on(
      table.storeId,
      table.fulfillmentStatus,
    ),
    orderStoreIdx: index('order_items_order_store_idx').on(table.orderId, table.storeId),
    storePairCheck: check(
      'order_items_store_pair_check',
      sql`(${table.storeId} IS NULL AND ${table.storeProductId} IS NULL) OR (${table.storeId} IS NOT NULL AND ${table.storeProductId} IS NOT NULL)`,
    ),
    storeSnapshotCheck: check(
      'order_items_store_snapshot_check',
      sql`${table.storeId} IS NULL OR (${table.snapshotOwnerType} IN ('artisan', 'store') AND (${table.snapshotOwnerType} <> 'artisan' OR ${table.snapshotArtisanId} IS NOT NULL) AND (${table.snapshotOwnerType} <> 'store' OR ${table.snapshotArtisanId} IS NULL) AND ${table.snapshotLineSubtotalInPaise} IS NOT NULL)`,
    ),
    quantityPositiveCheck: check(
      'order_items_quantity_positive_check',
      sql`${table.quantity} > 0`,
    ),
    priceNonNegativeCheck: check(
      'order_items_price_non_negative_check',
      sql`${table.snapshotPriceInPaise} >= 0`,
    ),
    subtotalMathCheck: check(
      'order_items_subtotal_math_check',
      sql`${table.snapshotLineSubtotalInPaise} IS NULL OR ${table.snapshotLineSubtotalInPaise} = (${table.quantity}::bigint * ${table.snapshotPriceInPaise}::bigint)`,
    ),
    fulfillmentStatusCheck: check(
      'order_items_fulfillment_status_check',
      sql`${table.fulfillmentStatus} IN ('pending', 'confirmed', 'shipped', 'delivered', 'cancelled', 'refunded')`,
    ),
  }),
);

// ── Provenance & Authenticity Certificates (Phase D2) ─────────────────────────

export const provenanceCertificates = pgTable(
  'provenance_certificates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    certificateCode: text('certificate_code').notNull().unique(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    artisanId: uuid('artisan_id')
      .notNull()
      .references(() => artisanProfiles.id, { onDelete: 'restrict' }),
    craftDefinitionId: uuid('craft_definition_id').references(() => craftDefinitions.id, {
      onDelete: 'set null',
    }),
    districtId: uuid('district_id').references(() => districts.id, {
      onDelete: 'set null',
    }),
    issuedByAdminId: uuid('issued_by_admin_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    verificationTier: verificationTierEnum('verification_tier').notNull(),
    giAuthorizationStatus: giAuthorizationStatusEnum('gi_authorization_status').notNull(),
    giAuthorizedUserNumber: text('gi_authorized_user_number'),
    craftOriginSummary: text('craft_origin_summary').notNull(),
    provenanceHash: text('provenance_hash').notNull(),
    status: text('status').notNull().default('active'),
    revocationReason: text('revocation_reason'),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => ({
    codeIdx: uniqueIndex('provenance_certificates_code_idx').on(table.certificateCode),
    productIdx: index('provenance_certificates_product_idx').on(table.productId),
    activeProductUniqueIdx: uniqueIndex('provenance_certificates_active_product_uidx')
      .on(table.productId)
      .where(sql`${table.status} = 'active'`),
    artisanIdx: index('provenance_certificates_artisan_idx').on(table.artisanId),
  }),
);

// ── OTP Challenges ────────────────────────────────────────────────────────────

export const otpChallenges = pgTable(
  'otp_challenges',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    purpose: text('purpose').notNull(), // 'buyer_registration' | 'checkout_verification'
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    phone: text('phone'),
    email: text('email').notNull(),
    codeHash: text('code_hash').notNull(),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    verificationTokenHash: text('verification_token_hash'),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    emailPurposeCreatedIdx: index('otp_challenges_email_purpose_created_idx').on(
      table.email,
      table.purpose,
      table.createdAt,
    ),
    phonePurposeCreatedIdx: index('otp_challenges_phone_purpose_created_idx').on(
      table.phone,
      table.purpose,
      table.createdAt,
    ),
    userPurposeCreatedIdx: index('otp_challenges_user_purpose_created_idx').on(
      table.userId,
      table.purpose,
      table.createdAt,
    ),
    attemptsNonNegativeCheck: check('otp_challenges_attempts_check', sql`${table.attempts} >= 0`),
    maxAttemptsPositiveCheck: check(
      'otp_challenges_max_attempts_check',
      sql`${table.maxAttempts} > 0`,
    ),
    purposeCheck: check(
      'otp_challenges_purpose_check',
      sql`${table.purpose} IN ('buyer_registration', 'checkout_verification')`,
    ),
    userIdByPurposeCheck: check(
      'otp_challenges_user_purpose_check',
      sql`(${table.purpose} = 'buyer_registration') OR (${table.purpose} = 'checkout_verification' AND ${table.userId} IS NOT NULL)`,
    ),
  }),
);

