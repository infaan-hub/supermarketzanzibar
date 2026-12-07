// Supermarket registry helpers (admin workflow).
//
// A supermarket carries a fixed staff roster: at most 2 manager accounts and
// 3 marketmaster accounts (active accounts count toward the limit). The
// limits are enforced here so the user-create and user-update routes share
// one implementation.

import { prisma } from "@/lib/db";

export const SUPERMARKET_MANAGER_LIMIT = 2;
export const SUPERMARKET_MARKETMASTER_LIMIT = 3;

export function supermarketLimitForRole(role: string): number | null {
  if (role === "manager") return SUPERMARKET_MANAGER_LIMIT;
  if (role === "marketmaster") return SUPERMARKET_MARKETMASTER_LIMIT;
  return null;
}

export function parseSupermarketId(raw: unknown): bigint | null | undefined {
  if (raw === undefined || raw === null || raw === "") return null;
  const text = typeof raw === "string" ? raw.trim() : String(raw);
  if (!/^\d+$/.test(text)) return undefined;
  const parsed = BigInt(text);
  return parsed > 0n ? parsed : undefined;
}

export async function countActiveSupermarketUsers(
  supermarketId: bigint,
  role: string,
  excludeUserId?: bigint,
): Promise<number> {
  return prisma.user.count({
    where: {
      supermarketId,
      role,
      isActive: true,
      ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
    },
  });
}

export interface SupermarketSeatCounts {
  managers: number;
  marketmasters: number;
}

/** Returns an error message when assigning `role` would exceed the seat limit. */
export async function supermarketSeatError(
  supermarketId: bigint,
  role: string,
  excludeUserId?: bigint,
): Promise<string | null> {
  const limit = supermarketLimitForRole(role);
  if (limit === null) {
    return "Only manager and marketmaster accounts can be assigned to a supermarket.";
  }
  const count = await countActiveSupermarketUsers(
    supermarketId,
    role,
    excludeUserId,
  );
  if (count >= limit) {
    const plural = role === "manager" ? "managers" : "marketmasters";
    return `This supermarket already has the maximum of ${limit} ${plural}.`;
  }
  return null;
}

export function serializeSupermarket(
  supermarket: {
    id: bigint;
    name: string;
    location: string;
    phone: string;
    imageName: string;
    imageContentType: string;
    imageData?: Uint8Array | Buffer | null;
    subscriptionStartAt?: Date | null;
    subscriptionEndAt?: Date | null;
    subscriptionBonusDays?: number | null;
    createdAt: Date;
    updatedAt: Date;
  },
  counts?: SupermarketSeatCounts,
) {
  const hasImage = Boolean(
    supermarket.imageName || supermarket.imageContentType || supermarket.imageData,
  );
  return {
    id: supermarket.id.toString(),
    name: supermarket.name,
    location: supermarket.location,
    phone: supermarket.phone,
    image_available: hasImage,
    image_url: hasImage
      ? `/api/admin/supermarkets/${supermarket.id.toString()}/image?v=${supermarket.updatedAt.getTime()}`
      : null,
    createdAt: supermarket.createdAt,
    updatedAt: supermarket.updatedAt,
    managersCount: counts?.managers ?? 0,
    marketmastersCount: counts?.marketmasters ?? 0,
    managerLimit: SUPERMARKET_MANAGER_LIMIT,
    marketmasterLimit: SUPERMARKET_MARKETMASTER_LIMIT,
    subscriptionStartAt: supermarket.subscriptionStartAt ?? null,
    subscriptionEndAt: supermarket.subscriptionEndAt ?? null,
    subscriptionBonusDays: supermarket.subscriptionBonusDays ?? 0,
  };
}
