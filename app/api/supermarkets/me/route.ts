// GET /api/supermarkets/me - The supermarket assigned to the signed-in user
// (managers/marketmasters), used to brand POS pages, receipts, and labels.

import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { json, notFound, serverError } from "@/lib/http";
import { requireStaff } from "@/lib/auth/request";
import { serializeSupermarket } from "@/services/supermarket.service";

export async function GET(request: NextRequest) {
  const guard = await requireStaff(request);
  if (!guard.ok) return guard.response;

  try {
    const user = await prisma.user.findUnique({
      where: { id: guard.user.id },
      include: { supermarket: true },
    });

    if (!user?.supermarket) {
      return notFound("No supermarket assigned to this account.");
    }

    return json({ supermarket: serializeSupermarket(user.supermarket) });
  } catch (error) {
    console.error("Load assigned supermarket failed:", error);
    return serverError("Unable to load your supermarket.");
  }
}
