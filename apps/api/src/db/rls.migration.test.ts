import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, it, expect } from 'vitest';

/**
 * Static SQL verification of migration 0004_phase_d_provenance_and_rls.sql.
 * Note: This validates the DDL/policy structure statically; live PostgreSQL execution
 * happens when the migration is applied to Supabase.
 */
describe('Migration 0004 Static RLS & PostgREST Security Audit', () => {
  const sqlPath = resolve(__dirname, './migrations/0004_phase_d_provenance_and_rls.sql');
  const sql = readFileSync(sqlPath, 'utf8');

  it('defines non-recursive SECURITY DEFINER admin helpers with locked search_path', () => {
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.is_store_or_platform_admin()');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.is_platform_admin()');
    expect(sql).toContain('SECURITY DEFINER');
    expect(sql).toContain("SET search_path = ''");
    expect(sql).toContain('auth.uid()');
    expect(sql).toContain('REVOKE ALL ON FUNCTION public.is_store_or_platform_admin() FROM PUBLIC;');
    expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.is_store_or_platform_admin() TO authenticated;');
    expect(sql).toContain('REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC;');
    expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated;');
  });

  it('contains zero recursive users-table subqueries inside CREATE POLICY blocks', () => {
    const policyBlocks = sql.split('CREATE POLICY').slice(1);
    expect(policyBlocks.length).toBeGreaterThanOrEqual(10);
    for (const block of policyBlocks) {
      expect(block).not.toMatch(/FROM\s+(?:public\.)?"?users"?/i);
    }
  });

  it('enables RLS and revokes direct PostgREST INSERT/UPDATE/DELETE on all 12 tables', () => {
    const expectedTables = [
      'users',
      'districts',
      'craft_definitions',
      'craft_districts',
      'artisan_profiles',
      'products',
      'product_images',
      'admin_audit_logs',
      'ai_inference_logs',
      'orders',
      'order_items',
      'provenance_certificates',
    ];
    for (const tbl of expectedTables) {
      expect(sql).toContain(`ALTER TABLE "${tbl}" ENABLE ROW LEVEL SECURITY;`);
      expect(sql).toContain(`"${tbl}"`);
    }
    expect(sql).toContain('REVOKE INSERT, UPDATE, DELETE ON TABLE');
    expect(sql).toContain('FROM PUBLIC, anon, authenticated;');
  });

  it('requires active product and approved artisan (or null artisan) for public product_images read', () => {
    const imgPolicyIdx = sql.indexOf('CREATE POLICY "product_images_public_or_owner_select"');
    expect(imgPolicyIdx).toBeGreaterThan(-1);
    const imgPolicy = sql.slice(imgPolicyIdx, sql.indexOf(';', imgPolicyIdx));
    expect(imgPolicy).toContain("p.status = 'active'");
    expect(imgPolicy).toContain('p.artisan_id IS NULL');
    expect(imgPolicy).toContain("ap.approval_status = 'approved'");
  });
});

/**
 * Static SQL verification of migration 0005_phase_d_function_privileges.sql.
 * Note: These are static DDL/policy checks only; live PostgreSQL execution
 * requires applying migration 0005 to Supabase.
 */
describe('Migration 0005 Static Role Scoping & Function Privilege Audit', () => {
  const sql0005Path = resolve(__dirname, './migrations/0005_phase_d_function_privileges.sql');
  const sql0005 = readFileSync(sql0005Path, 'utf8');
  const journalPath = resolve(__dirname, './migrations/meta/_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as {
    entries: Array<{ idx: number; tag: string }>;
  };

  const getPolicyBlock = (name: string): string => {
    const marker = `CREATE POLICY "${name}"`;
    const idx = sql0005.indexOf(marker);
    expect(idx, `Missing policy ${name}`).toBeGreaterThan(-1);
    return sql0005.slice(idx, sql0005.indexOf(';', idx) + 1);
  };

  it('registers migration 0005 immediately after 0004 in _journal.json', () => {
    const idx4 = journal.entries.find((e) => e.idx === 4);
    const idx5 = journal.entries.find((e) => e.idx === 5);
    expect(idx4?.tag).toBe('0004_phase_d_provenance_and_rls');
    expect(idx5?.tag).toBe('0005_phase_d_function_privileges');
  });

  it('revokes EXECUTE from PUBLIC and anon and grants only to authenticated, postgres, service_role', () => {
    expect(sql0005).toContain('REVOKE EXECUTE ON FUNCTION public.is_platform_admin() FROM PUBLIC, anon;');
    expect(sql0005).toContain(
      'REVOKE EXECUTE ON FUNCTION public.is_store_or_platform_admin() FROM PUBLIC, anon;'
    );
    expect(sql0005).toContain('REVOKE EXECUTE ON FUNCTION public.is_artisan_owner(uuid) FROM PUBLIC, anon;');
    expect(sql0005).toContain(
      'GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated, postgres, service_role;'
    );
    expect(sql0005).toContain(
      'GRANT EXECUTE ON FUNCTION public.is_store_or_platform_admin() TO authenticated, postgres, service_role;'
    );
    expect(sql0005).toContain(
      'GRANT EXECUTE ON FUNCTION public.is_artisan_owner(uuid) TO authenticated, postgres, service_role;'
    );
    expect(sql0005).not.toMatch(/GRANT\s+EXECUTE\s+ON\s+FUNCTION[^;]*\banon\b/i);
  });

  it('defines is_artisan_owner(uuid) as SECURITY DEFINER with locked search_path and auth.uid()', () => {
    const fnIdx = sql0005.indexOf('CREATE OR REPLACE FUNCTION public.is_artisan_owner(p_artisan_id uuid)');
    expect(fnIdx).toBeGreaterThan(-1);
    const fnBlock = sql0005.slice(fnIdx, sql0005.indexOf('$$;', fnIdx) + 3);
    expect(fnBlock).toContain('RETURNS boolean');
    expect(fnBlock).toContain('SECURITY DEFINER');
    expect(fnBlock).toContain("SET search_path = ''");
    expect(fnBlock).toContain('FROM public.artisan_profiles ap');
    expect(fnBlock).toContain('ap.user_id = auth.uid()');
  });

  it('ensures no policy granted to anon references any admin or ownership helper', () => {
    const policyBlocks = sql0005.split('CREATE POLICY').slice(1);
    expect(policyBlocks.length).toBe(12);
    for (const rawBlock of policyBlocks) {
      const block = rawBlock.slice(0, rawBlock.indexOf(';') + 1);
      if (/\bTO\s+[^;]*\banon\b/i.test(block)) {
        expect(block).not.toContain('is_store_or_platform_admin');
        expect(block).not.toContain('is_platform_admin');
        expect(block).not.toContain('is_artisan_owner');
      }
      // Every policy in 0005 must explicitly specify a TO role clause
      expect(block).toMatch(/\bFOR\s+SELECT\s+TO\s+(anon|authenticated)/i);
    }
  });

  it('keeps anonymous public catalogue & approved product image reads working without helper EXECUTE', () => {
    const artisanPublic = getPolicyBlock('artisan_profiles_public_read');
    expect(artisanPublic).toContain('FOR SELECT TO anon, authenticated');
    expect(artisanPublic).toContain(`"approval_status" = 'approved'`);

    const productsPublic = getPolicyBlock('products_public_read');
    expect(productsPublic).toContain('FOR SELECT TO anon, authenticated');
    expect(productsPublic).toContain(`"status" = 'active'`);
    expect(productsPublic).toContain('"artisan_id" IS NULL');
    expect(productsPublic).toContain(`ap.approval_status = 'approved'`);

    const imagesPublic = getPolicyBlock('product_images_public_read');
    expect(imagesPublic).toContain('FOR SELECT TO anon, authenticated');
    expect(imagesPublic).toContain(`p.status = 'active'`);
    expect(imagesPublic).toContain('p.artisan_id IS NULL');
    expect(imagesPublic).toContain(`ap.approval_status = 'approved'`);
  });

  it('removes public provenance_certificates SELECT access and revokes table-level SELECT for anon/authenticated', () => {
    expect(sql0005).toContain(
      'DROP POLICY IF EXISTS "provenance_certificates_public_read" ON "provenance_certificates";'
    );
    expect(sql0005).toContain(
      'REVOKE SELECT ON TABLE "provenance_certificates" FROM PUBLIC, anon, authenticated;'
    );
    const certPolicy = getPolicyBlock('provenance_certificates_admin_select');
    expect(certPolicy).toContain('FOR SELECT TO authenticated');
    expect(certPolicy).toContain('public.is_store_or_platform_admin()');
    expect(certPolicy).not.toMatch(/\bTO\s+[^;]*\banon\b/i);
  });

  it('restricts artisan_profiles to safe column-level SELECT for anon/authenticated while preserving catalogue columns', () => {
    expect(sql0005).toContain(
      'REVOKE SELECT ON TABLE "artisan_profiles" FROM PUBLIC, anon, authenticated;'
    );
    const grantIdx = sql0005.indexOf('GRANT SELECT (');
    expect(grantIdx).toBeGreaterThan(-1);
    const grantBlock = sql0005.slice(grantIdx, sql0005.indexOf(';', grantIdx) + 1);
    expect(grantBlock).toContain('ON TABLE "artisan_profiles" TO anon, authenticated;');
    // Required minimum columns for catalogue policies and public profile display
    expect(grantBlock).toContain('"id"');
    expect(grantBlock).toContain('"approval_status"');
    expect(grantBlock).toContain('"shop_name"');
    // Sensitive columns must NOT be granted
    const forbiddenColumns = [
      'user_id',
      'artisan_pehchan_card_number',
      'approval_note',
      'pincode',
      'tehsil',
      'gi_certificate_document_url',
      'gi_certificate_url',
      'gi_authorized_user_number',
      'gi_registration_valid_until',
    ];
    for (const col of forbiddenColumns) {
      expect(grantBlock).not.toContain(`"${col}"`);
    }
  });

  it('blocks anonymous access to sensitive tables by scoping policies strictly TO authenticated', () => {
    const sensitivePolicies = [
      'users_self_or_admin_select',
      'orders_buyer_or_admin_select',
      'order_items_buyer_or_admin_select',
      'admin_audit_logs_platform_admin_select',
      'ai_inference_logs_admin_select',
      'provenance_certificates_admin_select',
    ];
    for (const name of sensitivePolicies) {
      const block = getPolicyBlock(name);
      expect(block).toContain('FOR SELECT TO authenticated');
      expect(block).not.toMatch(/\bTO\s+[^;]*\banon\b/i);
    }
  });

  it('uses is_artisan_owner() instead of direct user_id column reads in owner/admin policies', () => {
    const usersPolicy = getPolicyBlock('users_self_or_admin_select');
    expect(usersPolicy).toContain('"id" = auth.uid()');
    expect(usersPolicy).toContain('public.is_store_or_platform_admin()');

    const artisanOwner = getPolicyBlock('artisan_profiles_owner_or_admin_select');
    expect(artisanOwner).toContain('public.is_artisan_owner("id")');
    expect(artisanOwner).toContain('public.is_store_or_platform_admin()');
    expect(artisanOwner).not.toContain('user_id');

    const productsOwner = getPolicyBlock('products_owner_or_admin_select');
    expect(productsOwner).toContain('public.is_artisan_owner("artisan_id")');
    expect(productsOwner).toContain('public.is_store_or_platform_admin()');
    expect(productsOwner).not.toContain('user_id');

    const imagesOwner = getPolicyBlock('product_images_owner_or_admin_select');
    expect(imagesOwner).toContain('public.is_artisan_owner(p.artisan_id)');
    expect(imagesOwner).toContain('public.is_store_or_platform_admin()');
    expect(imagesOwner).not.toContain('user_id');

    const ordersPolicy = getPolicyBlock('orders_buyer_or_admin_select');
    expect(ordersPolicy).toContain('"buyer_id" = auth.uid()');
    expect(ordersPolicy).toContain('public.is_store_or_platform_admin()');

    const orderItemsPolicy = getPolicyBlock('order_items_buyer_or_admin_select');
    expect(orderItemsPolicy).toContain('o.buyer_id = auth.uid()');
    expect(orderItemsPolicy).toContain('public.is_store_or_platform_admin()');

    const auditPolicy = getPolicyBlock('admin_audit_logs_platform_admin_select');
    expect(auditPolicy).toContain('public.is_platform_admin()');

    const aiLogsPolicy = getPolicyBlock('ai_inference_logs_admin_select');
    expect(aiLogsPolicy).toContain('public.is_store_or_platform_admin()');
  });

  it('registers provisional migration 0006 for unique active provenance certificate per product', () => {
    const idx6 = journal.entries.find((e) => e.idx === 6) as
      | { idx: number; tag: string; when?: number }
      | undefined;
    expect(idx6?.tag).toBe('0006_provisional_active_certificate_unique');
    expect(idx6?.when).toBeGreaterThan(1796300000000);

    const sql0006 = readFileSync(
      resolve(__dirname, './migrations/0006_provisional_active_certificate_unique.sql'),
      'utf8',
    );
    expect(sql0006).toContain('CREATE UNIQUE INDEX IF NOT EXISTS "provenance_certificates_active_product_uidx"');
    expect(sql0006).toContain('ON "public"."provenance_certificates" ("product_id")');
    expect(sql0006).toContain(`WHERE "status" = 'active'`);
  });
});
