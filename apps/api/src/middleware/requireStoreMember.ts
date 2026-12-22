import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { and, eq, sql } from 'drizzle-orm';
import type { ApiResponse } from '@craftsure/shared-types';
import { db, storesTable, storeMembersTable } from '../database';

export type StoreMemberRole = 'owner' | 'manager' | 'staff';

export interface StoreContext {
  readonly storeId: string;
  readonly memberRole: StoreMemberRole;
  readonly storeStatus: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      storeContext?: StoreContext | undefined;
    }
  }
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidStoreUuid(id?: string): id is string {
  return typeof id === 'string' && UUID_REGEX.test(id);
}

export type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export class StoreAuthorizationError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'StoreAuthorizationError';
    this.status = status;
    this.code = code;
  }
}

/**
 * Transaction-safe verification following the canonical lock order:
 * 1. stores (FOR SHARE or FOR UPDATE)
 * 2. store_members (FOR SHARE or FOR UPDATE)
 *
 * Eliminates TOCTOU races if membership is revoked or the store is suspended
 * while an operation is executing.
 */
export async function verifyStoreMemberInTx(
  tx: DbTx,
  storeId: string,
  userId: string,
  allowedMemberRoles: readonly StoreMemberRole[],
  lockMode: 'share' | 'update' = 'share',
): Promise<StoreContext> {
  const storeRows =
    lockMode === 'update'
      ? await tx
          .select({ id: storesTable.id, status: storesTable.status })
          .from(storesTable)
          .where(eq(storesTable.id, storeId))
          .for('update')
      : await tx
          .select({ id: storesTable.id, status: storesTable.status })
          .from(storesTable)
          .where(eq(storesTable.id, storeId))
          .for('share');

  const store = storeRows[0];
  if (!store || store.status !== 'approved') {
    throw new StoreAuthorizationError(
      403,
      'STORE_NOT_ACTIVE',
      'Store is not approved or is currently suspended.',
    );
  }

  const memberRows =
    lockMode === 'update'
      ? await tx
          .select({
            id: storeMembersTable.id,
            memberRole: storeMembersTable.memberRole,
            status: storeMembersTable.status,
          })
          .from(storeMembersTable)
          .where(
            and(
              eq(storeMembersTable.storeId, storeId),
              eq(storeMembersTable.userId, userId),
            ),
          )
          .for('update')
      : await tx
          .select({
            id: storeMembersTable.id,
            memberRole: storeMembersTable.memberRole,
            status: storeMembersTable.status,
          })
          .from(storeMembersTable)
          .where(
            and(
              eq(storeMembersTable.storeId, storeId),
              eq(storeMembersTable.userId, userId),
            ),
          )
          .for('share');

  const member = memberRows[0];
  if (!member || member.status !== 'active') {
    throw new StoreAuthorizationError(
      403,
      'FORBIDDEN',
      'Active store membership is required for this store.',
    );
  }

  if (!allowedMemberRoles.includes(member.memberRole as StoreMemberRole)) {
    throw new StoreAuthorizationError(
      403,
      'FORBIDDEN',
      'Your store membership role does not permit this operation.',
    );
  }

  return {
    storeId,
    memberRole: member.memberRole as StoreMemberRole,
    storeStatus: store.status,
  };
}

/**
 * Application-layer tenant-isolation middleware for `/api/store/:storeId/*`.
 * Express connects with `rolbypassrls=true`, so this middleware and in-transaction
 * `verifyStoreMemberInTx` checks are the primary enforcement boundary.
 */
export function requireStoreMember(
  allowedMemberRoles: readonly StoreMemberRole[] = ['owner', 'manager', 'staff'],
): RequestHandler {
  const allowed = new Set<StoreMemberRole>(allowedMemberRoles);

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const user = req.user;
    if (!user) {
      res.status(401).json({
        ok: false,
        error: { code: 'UNAUTHORIZED', message: 'You must be signed in to access this resource.' },
      } satisfies ApiResponse<never>);
      return;
    }

    if (user.role === 'platform_admin') {
      res.status(403).json({
        ok: false,
        error: {
          code: 'FORBIDDEN',
          message: 'Platform administrators must use platform-scoped /api/admin endpoints.',
        },
      } satisfies ApiResponse<never>);
      return;
    }

    const storeId = typeof req.params['storeId'] === 'string' ? req.params['storeId'].trim() : '';
    if (!isValidStoreUuid(storeId)) {
      res.status(400).json({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'A valid storeId UUID is required.' },
      } satisfies ApiResponse<never>);
      return;
    }

    try {
      const rows = await db
        .select({
          storeStatus: storesTable.status,
          memberRole: storeMembersTable.memberRole,
          memberStatus: storeMembersTable.status,
        })
        .from(storeMembersTable)
        .innerJoin(storesTable, eq(storeMembersTable.storeId, storesTable.id))
        .where(
          and(
            eq(storeMembersTable.storeId, storeId),
            eq(storeMembersTable.userId, user.id),
            sql`1 = 1`,
          ),
        )
        .limit(1);

      const match = rows[0];
      if (!match || match.memberStatus !== 'active') {
        res.status(403).json({
          ok: false,
          error: {
            code: 'FORBIDDEN',
            message: 'Active store membership is required to access this store.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      if (match.storeStatus !== 'approved') {
        res.status(403).json({
          ok: false,
          error: {
            code: 'STORE_NOT_ACTIVE',
            message: 'Store is not approved or is currently suspended.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      const role = match.memberRole as StoreMemberRole;
      if (!allowed.has(role)) {
        res.status(403).json({
          ok: false,
          error: {
            code: 'FORBIDDEN',
            message: 'Your store membership role does not permit this operation.',
          },
        } satisfies ApiResponse<never>);
        return;
      }

      req.storeContext = {
        storeId,
        memberRole: role,
        storeStatus: match.storeStatus,
      };
      next();
    } catch (err) {
      console.error('[Store Tenant Auth Error]', (err as Error).message);
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to verify store membership.' },
      } satisfies ApiResponse<never>);
    }
  };
}
