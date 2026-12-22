import { readFileSync } from 'fs';
import { resolve } from 'path';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, it, expect } from 'vitest';
import {
  stores,
  storeApplications,
  storeMembers,
  artisanStoreAuthorizations,
  storeProducts,
  storeInventoryLedger,
  products,
  orderItems,
  adminAuditLogs,
} from './schema';
import * as dbExports from '../database';

describe('Phase 1.3.3 Store Multi-Tenant Foundation (Migration 0008 & Drizzle Sync)', () => {
  const sql0008 = readFileSync(
    resolve(__dirname, './migrations/0008_store_multi_tenant_foundation.sql'),
    'utf8',
  );
  const journal = JSON.parse(
    readFileSync(resolve(__dirname, './migrations/meta/_journal.json'), 'utf8'),
  ) as { entries: Array<{ idx: number; tag: string }> };

  it('registers migrations 0008 and 0009 sequentially in _journal.json', () => {
    const idx8 = journal.entries.find((e) => e.idx === 8);
    const idx9 = journal.entries.find((e) => e.idx === 9);
    expect(idx8?.tag).toBe('0008_store_multi_tenant_foundation');
    expect(idx9?.tag).toBe('0009_store_rls_hardening');
  });

  it('supports store application lifecycle with partial unique pending slug/applicant guards', () => {
    expect(sql0008).toContain('CREATE TABLE IF NOT EXISTS "store_applications"');
    expect(sql0008).toContain('"store_applications_pending_slug_uidx"');
    expect(sql0008).toContain('"store_applications_pending_applicant_uidx"');
    expect(sql0008).toContain('WHERE "status" = \'pending\'');

    const cfg = getTableConfig(storeApplications);
    expect(cfg.name).toBe('store_applications');
    expect(cfg.columns.map((c) => c.name)).toEqual(
      expect.arrayContaining([
        'applicant_user_id',
        'proposed_slug',
        'proposed_name',
        'status',
        'reviewed_by_admin_id',
        'approved_store_id',
      ]),
    );
  });

  it('supports multi-store memberships, owner/manager/staff roles, and safe deletion rules', () => {
    expect(sql0008).toContain("CREATE TYPE \"public\".\"store_member_role\" AS ENUM('owner', 'manager', 'staff')");
    expect(sql0008).toContain(
      "CREATE TYPE \"public\".\"store_member_status\" AS ENUM(\n    'pending_invite',\n    'active',\n    'inactive',\n    'revoked'\n  )",
    );
    expect(sql0008).toContain('"store_members_store_user_uidx"');
    expect(sql0008).toContain('REFERENCES "stores"("id") ON DELETE RESTRICT');
    expect(sql0008).toContain('REFERENCES "users"("id") ON DELETE RESTRICT');

    const membersCfg = getTableConfig(storeMembers);
    expect(membersCfg.name).toBe('store_members');
    const storesCfg = getTableConfig(stores);
    expect(storesCfg.name).toBe('stores');
  });

  it('enforces explicit artisan consent, product-scoped/store-wide scope, expiry, and revocation', () => {
    expect(sql0008).toContain('CREATE TABLE IF NOT EXISTS "artisan_store_authorizations"');
    expect(sql0008).toContain('"artisan_store_auth_consent_check"');
    expect(sql0008).toContain('"artisan_consented_at" IS NOT NULL AND "artisan_consent_actor_id" IS NOT NULL');
    expect(sql0008).toContain('"artisan_store_auth_id_store_uidx"');
    expect(sql0008).toContain('"artisan_store_auth_active_scope_uidx"');
    expect(sql0008).toContain('"expires_at" timestamp with time zone');
    expect(sql0008).toContain('"revoked_at" timestamp with time zone');

    const authCfg = getTableConfig(artisanStoreAuthorizations);
    expect(authCfg.columns.map((c) => c.name)).toEqual(
      expect.arrayContaining([
        'artisan_id',
        'store_id',
        'product_id',
        'status',
        'initiated_by_role',
        'artisan_consented_at',
        'artisan_consent_actor_id',
        'expires_at',
        'revoked_at',
      ]),
    );
  });

  it('enforces mutually exclusive store/artisan/legacy_unowned product ownership with safe backfill', () => {
    expect(sql0008).toContain('"products_ownership_integrity_check"');
    expect(sql0008).toContain('NOT VALID');
    expect(sql0008).toContain('VALIDATE CONSTRAINT "products_ownership_integrity_check"');
    expect(sql0008).toContain('UPDATE "products"\nSET "owner_type" = \'artisan\'');

    const prodCfg = getTableConfig(products);
    expect(prodCfg.columns.map((c) => c.name)).toEqual(
      expect.arrayContaining(['owner_type', 'owner_store_id', 'artisan_id']),
    );
  });

  it('enforces store_products composite FK and plain-SELECT authorization trigger without inverted locks', () => {
    expect(sql0008).toContain('"store_products_auth_store_fk"');
    expect(sql0008).toContain('FOREIGN KEY ("authorization_id", "store_id")');
    expect(sql0008).toContain('CREATE OR REPLACE FUNCTION public.check_store_product_authorization()');
    expect(sql0008).toContain('Legacy unowned products cannot be listed in store_products.');
    expect(sql0008).toContain('Store-owned products must not reference an artisan authorization.');
    expect(sql0008).toContain('Product-specific authorization does not cover product');

    const fnStart = sql0008.indexOf('CREATE OR REPLACE FUNCTION public.check_store_product_authorization()');
    const fnEnd = sql0008.indexOf('$$;', fnStart);
    const triggerFn = sql0008.slice(fnStart, fnEnd);
    expect(triggerFn).not.toMatch(/FOR\s+SHARE|FOR\s+UPDATE/i);

    const spCfg = getTableConfig(storeProducts);
    expect(spCfg.columns.map((c) => c.name)).toEqual(
      expect.arrayContaining(['store_id', 'product_id', 'authorization_id', 'listing_status', 'store_price_in_paise', 'stock_count']),
    );
  });

  it('enforces immutable inventory ledger with text reference_order_id and idempotency_key', () => {
    expect(sql0008).toContain('CREATE TABLE IF NOT EXISTS "store_inventory_ledger"');
    expect(sql0008).toContain('"reference_order_id" text REFERENCES "orders"("id") ON DELETE RESTRICT');
    expect(sql0008).toContain('"idempotency_key" text UNIQUE');
    expect(sql0008).toContain('"store_inventory_ledger_delta_nonzero_check" CHECK ("delta" <> 0)');
    expect(sql0008).toContain('"store_inventory_ledger_new_non_negative_check" CHECK ("new_stock" >= 0)');

    const ledgerCfg = getTableConfig(storeInventoryLedger);
    expect(ledgerCfg.name).toBe('store_inventory_ledger');
  });

  it('enforces historical order_items attribution, BIGINT subtotal, and snapshot immutability', () => {
    expect(sql0008).toContain('"snapshot_line_subtotal_in_paise" bigint');
    expect(sql0008).toContain('"order_items_store_pair_check"');
    expect(sql0008).toContain('"order_items_store_snapshot_check"');
    expect(sql0008).toContain('"order_items_subtotal_math_check"');
    expect(sql0008).toContain('("quantity"::bigint * "snapshot_price_in_paise"::bigint)');
    expect(sql0008).toContain('CREATE OR REPLACE FUNCTION public.prevent_order_item_snapshot_mutation()');

    const oiCfg = getTableConfig(orderItems);
    const subtotalCol = oiCfg.columns.find((c) => c.name === 'snapshot_line_subtotal_in_paise');
    expect(subtotalCol?.dataType).toBe('number');
    expect(subtotalCol?.columnType).toBe('PgBigInt53');

    const auditCfg = getTableConfig(adminAuditLogs);
    expect(auditCfg.columns.map((c) => c.name)).toContain('store_id');
  });

  it('exports all new store tables from apps/api/src/database/index.ts', () => {
    expect(dbExports.storesTable).toBeDefined();
    expect(dbExports.storeApplicationsTable).toBeDefined();
    expect(dbExports.storeMembersTable).toBeDefined();
    expect(dbExports.artisanStoreAuthorizationsTable).toBeDefined();
    expect(dbExports.storeProductsTable).toBeDefined();
    expect(dbExports.storeInventoryLedgerTable).toBeDefined();
  });
});

describe('Phase 1.3.3 Store RLS Hardening (Migration 0009)', () => {
  const sql0009 = readFileSync(
    resolve(__dirname, './migrations/0009_store_rls_hardening.sql'),
    'utf8',
  );

  it('defines all 6 recursion-free SECURITY DEFINER helpers with locked search_path and explicit grants', () => {
    const helpers = [
      'public.is_active_store_member(p_store_id uuid)',
      'public.is_store_owner_or_manager(p_store_id uuid)',
      'public.is_store_product_publicly_visible(',
      'public.is_product_publicly_visible(p_product_id uuid)',
      'public.is_product_owned_by_current_artisan(p_product_id uuid)',
      'public.is_store_product_owned_by_store(p_product_id uuid)',
    ];
    for (const h of helpers) {
      expect(sql0009).toContain(h);
    }

    expect(sql0009).toContain("SET search_path = ''");
    expect(sql0009).toContain('REVOKE ALL ON FUNCTION public.is_active_store_member(uuid) FROM PUBLIC, anon;');
    expect(sql0009).toContain('REVOKE ALL ON FUNCTION public.is_store_owner_or_manager(uuid) FROM PUBLIC, anon;');
    expect(sql0009).toContain('REVOKE ALL ON FUNCTION public.is_product_owned_by_current_artisan(uuid) FROM PUBLIC, anon;');
    expect(sql0009).toContain('REVOKE ALL ON FUNCTION public.is_store_product_owned_by_store(uuid) FROM PUBLIC, anon;');
  });

  it('enables RLS and revokes direct PostgREST writes on all 6 new tables', () => {
    const tables = [
      'stores',
      'store_applications',
      'store_members',
      'artisan_store_authorizations',
      'store_products',
      'store_inventory_ledger',
    ];
    for (const tbl of tables) {
      expect(sql0009).toContain(`ALTER TABLE "${tbl}" ENABLE ROW LEVEL SECURITY;`);
      expect(sql0009).toContain(`"${tbl}"`);
    }
    expect(sql0009).toContain('REVOKE INSERT, UPDATE, DELETE ON TABLE');
    expect(sql0009).toContain('FROM PUBLIC, anon, authenticated;');
  });

  it('replaces all is_store_or_platform_admin() policies and retires the broad helper', () => {
    const policySection = sql0009.slice(
      sql0009.indexOf('-- ── 3. Replace'),
      sql0009.indexOf('-- ── 5. Retire'),
    );
    expect(policySection).not.toContain('is_store_or_platform_admin');
    expect(sql0009).toContain('DROP FUNCTION IF EXISTS public.is_store_or_platform_admin();');

    // Verify no circular raw RLS subqueries between products, product_images, and store_products
    const productsPublicIdx = sql0009.indexOf('CREATE POLICY "products_public_read"');
    const productsPublicBlock = sql0009.slice(productsPublicIdx, sql0009.indexOf(';', productsPublicIdx));
    expect(productsPublicBlock).toContain('public.is_product_publicly_visible("id")');
    expect(productsPublicBlock).not.toContain('store_products');

    const storeProdPublicIdx = sql0009.indexOf('CREATE POLICY "store_products_public_active_read"');
    const storeProdPublicBlock = sql0009.slice(storeProdPublicIdx, sql0009.indexOf(';', storeProdPublicIdx));
    expect(storeProdPublicBlock).toContain('public.is_store_product_publicly_visible("store_id", "product_id")');
    expect(storeProdPublicBlock).not.toMatch(/FROM\s+public\.products/i);
  });

  it('enforces least-privilege visibility on store_members and artisan_store_authorizations (excluding staff)', () => {
    const membersIdx = sql0009.indexOf('CREATE POLICY "store_members_self_or_manager_or_platform_admin_select"');
    const membersBlock = sql0009.slice(membersIdx, sql0009.indexOf(';', membersIdx));
    expect(membersBlock).toContain('"user_id" = auth.uid()');
    expect(membersBlock).toContain('public.is_store_owner_or_manager("store_id")');
    expect(membersBlock).not.toContain('is_active_store_member');

    const authIdx = sql0009.indexOf('CREATE POLICY "artisan_store_auth_artisan_or_manager_or_admin_select"');
    const authBlock = sql0009.slice(authIdx, sql0009.indexOf(';', authIdx));
    expect(authBlock).toContain('public.is_artisan_owner("artisan_id")');
    expect(authBlock).toContain('public.is_store_owner_or_manager("store_id")');
    expect(authBlock).not.toContain('is_active_store_member');
  });

  it('prevents premature store-owned product exposure in public visibility helpers', () => {
    expect(sql0009).toContain("p.owner_type = 'store'");
    expect(sql0009).toContain('sp.authorization_id IS NULL');
    expect(sql0009).toContain("asa.status = 'active'");
    expect(sql0009).toContain('asa.artisan_consented_at IS NOT NULL');
    expect(sql0009).toContain('asa.artisan_consent_actor_id IS NOT NULL');
    expect(sql0009).toContain('(asa.expires_at IS NULL OR asa.expires_at > now())');
    expect(sql0009).toContain('(asa.product_id IS NULL OR asa.product_id = p.id)');
  });
});
