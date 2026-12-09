// Prisma client + request-scoped RLS context.
//
// Public routes and auth bootstrap use the owner connection directly (the
// owner has BYPASSRLS). Authenticated API routes are wrapped by
// `withRls()` (lib/rls.ts), which opens a transaction, switches to the
// restricted `supermarketzanzibar_rls` role, and stores the transaction in
// AsyncLocalStorage. This proxy routes every `prisma.*` call made during that
// request through the transaction, so all helpers/services inherit the RLS
// context without changing their call sites.

import { AsyncLocalStorage } from "node:async_hooks";
import { PrismaClient, type Prisma } from "@prisma/client";

export type RlsRole = "admin" | "viewer" | "store" | "none";

export type RlsClient = PrismaClient | Prisma.TransactionClient;

export interface RlsStore {
  client: RlsClient;
  /** True for an explicit owner/root operation (e.g. admin notification fan-out). */
  unrestricted: boolean;
  role: RlsRole;
  userId: bigint | null;
  supermarketId: bigint | null;
}

// Reuse one client (and one AsyncLocalStorage) across hot reloads in dev.
const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  rlsStorage?: AsyncLocalStorage<RlsStore>;
};

export const basePrisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

export const rlsStorage =
  globalForPrisma.rlsStorage ?? new AsyncLocalStorage<RlsStore>();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = basePrisma;
  globalForPrisma.rlsStorage = rlsStorage;
}

export const prisma = new Proxy(basePrisma, {
  get(target, prop) {
    const store = rlsStorage.getStore();

    // Nested `$transaction` calls inside an RLS request must reuse the
    // already-open transaction; Prisma does not support nesting.
    if (prop === "$transaction") {
      return async (arg: unknown, options?: unknown) => {
        if (!store || store.unrestricted) {
          return (target.$transaction as (...args: unknown[]) => unknown)(
            arg,
            options,
          );
        }
        if (typeof arg === "function") {
          return (
            arg as (tx: Prisma.TransactionClient) => unknown
          )(store.client as Prisma.TransactionClient);
        }
        if (Array.isArray(arg)) {
          // Array-form promises were created through this proxy, so they are
          // already bound to the request transaction.
          return Promise.all(arg);
        }
        return (target.$transaction as (...args: unknown[]) => unknown)(
          arg,
          options,
        );
      };
    }

    const client = store?.client ?? target;
    const value = Reflect.get(client as object, prop, client);
    return typeof value === "function" ? value.bind(client) : value;
  },
}) as PrismaClient;

/**
 * Run a helper (typically cross-store admin notification fan-out) on the
 * owner connection, temporarily bypassing the request's RLS transaction.
 * The previous AsyncLocalStorage context is restored automatically.
 */
export function runUnrestricted<T>(fn: () => T): T {
  if (!rlsStorage.getStore()) return fn();
  return rlsStorage.run(
    {
      client: basePrisma,
      unrestricted: true,
      role: "admin",
      userId: null,
      supermarketId: null,
    },
    fn,
  );
}
