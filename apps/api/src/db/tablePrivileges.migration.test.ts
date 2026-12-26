import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, it, expect } from 'vitest';

const ALL_PUBLIC_TABLES = [
  'admin_audit_logs',
  'ai_inference_logs',
  'artisan_profiles',
  'artisan_store_authorizations',
  'craft_definitions',
  'craft_districts',
  'districts',
  'order_items',
  'orders',
  'otp_challenges',
  'product_images',
  'products',
  'provenance_certificates',
  'store_applications',
  'store_inventory_ledger',
  'store_members',
  'store_products',
  'stores',
  'users',
] as const;

describe('Migration 0010 Table & Default Privilege Hardening', () => {
  const sqlPath = resolve(__dirname, './migrations/0010_revoke_unnecessary_table_privileges.sql');
  const journalPath = resolve(__dirname, './migrations/meta/_journal.json');
  const sql = readFileSync(sqlPath, 'utf8');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as {
    entries: Array<{ idx: number; tag: string; when: number }>;
  };

  it('is registered sequentially in Drizzle migration _journal.json', () => {
    const entry10 = journal.entries.find((e) => e.idx === 10);
    const entry9 = journal.entries.find((e) => e.idx === 9);
    expect(entry10).toBeDefined();
    expect(entry10?.tag).toBe('0010_revoke_unnecessary_table_privileges');
    expect(entry9).toBeDefined();
    expect(entry10!.when).toBeGreaterThan(entry9!.when);
  });

  it('revokes TRUNCATE, REFERENCES, and TRIGGER on all 19 public tables from PUBLIC, anon, and authenticated', () => {
    expect(sql).toMatch(/REVOKE\s+TRUNCATE,\s*REFERENCES,\s*TRIGGER\s+ON\s+TABLE/i);
    for (const table of ALL_PUBLIC_TABLES) {
      expect(sql).toContain(`"public"."${table}"`);
    }
    expect(sql).toContain('FROM PUBLIC, anon, authenticated;');
  });

  it('revokes TRUNCATE, REFERENCES, and TRIGGER from future postgres-created public tables', () => {
    expect(sql).toMatch(
      /ALTER\s+DEFAULT\s+PRIVILEGES\s+FOR\s+ROLE\s+postgres\s+IN\s+SCHEMA\s+public\s+REVOKE\s+TRUNCATE,\s*REFERENCES,\s*TRIGGER\s+ON\s+TABLES\s+FROM\s+PUBLIC,\s*anon,\s*authenticated;/i,
    );
  });

  it('does not revoke SELECT, alter RLS policies, or modify service_role/postgres privileges', () => {
    expect(sql).not.toMatch(/REVOKE\s+SELECT/i);
    expect(sql).not.toMatch(/DISABLE\s+ROW\s+LEVEL\s+SECURITY/i);
    expect(sql).not.toMatch(/DROP\s+POLICY/i);
    expect(sql).not.toMatch(/service_role/i);
  });
});
