// Request-scoped Row-Level Security wrapper for API route handlers.
//
// A request without a bearer token (public chooser, public label PDFs, auth
// login/refresh, cron) runs on the owner connection exactly as before.
// A request with a bearer token:
//   1. verifies the JWT,
//   2. looks up the current user (owner connection),
//   3. opens one transaction,
//   4. sets app.role / app.user_id / app.supermarket_id,
//   5. switches to the restricted RLS role,
//   6. runs the handler with the transaction in AsyncLocalStorage.
//
// Admin and viewer tokens keep cross-store access through their policies;
// store staff are limited to their own supermarket by PostgreSQL RLS.

import { Prisma } from "@prisma/client";
import { basePrisma, rlsStorage, type RlsRole } from "@/lib/db";
import { verifyAccessToken } from "@/lib/auth/jwt";
import { normalizeRole } from "@/lib/auth/roles";

const RLS_ROLE = "supermarketzanzibar_rls";

/** Structural view used only to invoke a wrapped Next.js route handler. */
type RouteHandler = (request: Request, context?: unknown) => unknown;

function invoke(handler: RouteHandler, request: Request, context: unknown): unknown {
  return handler(request, context);
}

function extractToken(request: Request): string | null {
  const header =
    request.headers.get("authorization") || request.headers.get("Authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

function parseUserId(raw: string | undefined): bigint | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  try {
    const id = BigInt(raw);
    return id > 0n ? id : null;
  } catch {
    return null;
  }
}

async function applyContext(
  tx: Prisma.TransactionClient,
  role: RlsRole,
  userId: bigint | null,
  supermarketId: bigint | null,
): Promise<void> {
  await tx.$queryRawUnsafe(
    `SELECT
       set_config('app.role', $1, true),
       set_config('app.user_id', $2, true),
       set_config('app.supermarket_id', $3, true)`,
    role,
    userId?.toString() ?? "",
    supermarketId?.toString() ?? "",
  );
  // SET LOCAL ROLE is transaction-scoped, so the pooled connection is
  // returned to the owner role when the transaction ends.
  await tx.$executeRawUnsafe(`SET LOCAL ROLE ${RLS_ROLE}`);
}

async function runRestricted(
  handler: RouteHandler,
  request: Request,
  context: unknown,
  role: RlsRole,
  userId: bigint | null,
  supermarketId: bigint | null,
): Promise<unknown> {
  return basePrisma.$transaction(
    async (tx) => {
      await applyContext(tx, role, userId, supermarketId);
      return rlsStorage.run(
        {
          client: tx,
          unrestricted: false,
          role,
          userId,
          supermarketId,
        },
        () => invoke(handler, request, context),
      );
    },
    { maxWait: 10_000, timeout: 30_000 },
  );
}

/**
 * Wrap one Next.js route handler. The returned function keeps the original
 * handler type, so dynamic-route `params` signatures continue to typecheck.
 */
export function withRls<H>(handler: H): H {
  const wrapped = async (request: Request, context?: unknown) => {
    const token = extractToken(request);

    // Public route: keep the owner connection (chooser, labels, login, cron).
    if (!token) return invoke(handler as RouteHandler, request, context);

    let claims;
    try {
      claims = await verifyAccessToken(token);
    } catch {
      // A present-but-invalid token must not fall back to owner access.
      return runRestricted(handler as RouteHandler, request, context, "none", null, null);
    }

    const userId = parseUserId(claims.sub);
    if (!userId) {
      return runRestricted(handler as RouteHandler, request, context, "none", null, null);
    }

    return basePrisma.$transaction(
      async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: userId },
          select: {
            id: true,
            role: true,
            isActive: true,
            loginLockedAt: true,
            supermarketId: true,
          },
        });

        const tokenRole = normalizeRole(claims.role);
        const dbRole = user ? normalizeRole(user.role) : null;

        let role: RlsRole = "none";
        let supermarketId: bigint | null = null;

        // Fail closed: inactive/locked accounts and stale role claims get no
        // rows. The auth guard will turn this into a 401 for protected routes.
        if (
          user &&
          user.isActive &&
          !user.loginLockedAt &&
          dbRole === tokenRole
        ) {
          if (dbRole === "admin") {
            role = "admin";
          } else if (dbRole === "viewer") {
            role = "viewer";
          } else if (
            (dbRole === "manager" || dbRole === "marketmaster") &&
            user.supermarketId
          ) {
            role = "store";
            supermarketId = user.supermarketId;
          }
        }

        await applyContext(tx, role, userId, supermarketId);
        return rlsStorage.run(
          {
            client: tx,
            unrestricted: false,
            role,
            userId,
            supermarketId,
          },
          () => invoke(handler as RouteHandler, request, context),
        );
      },
      { maxWait: 10_000, timeout: 30_000 },
    );
  };

  return wrapped as unknown as H;
}
