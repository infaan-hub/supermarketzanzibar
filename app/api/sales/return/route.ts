// GET /api/sales/return?controlNumber=... - Receipt lookup for returns/refunds.
//
// Resolves the receipt control number to its sale and returns everything the
// return screen shows: customer snapshot, payment state, totals and every line
// item with the labels sold on it and whether it was already returned.

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import { badRequest, forbidden, json, notFound, serverError } from "@/lib/http";
import { requireStaff } from "@/lib/auth/request";
import { canAccessSale, getSaleAccessShape } from "@/lib/supermarket-access";
import { findSaleByControlNumber } from "@/services/sale-return.service";

async function handleGET(request: NextRequest) {
  const guard = await requireStaff(request);
  if (!guard.ok) return guard.response;

  const controlNumber =
    new URL(request.url).searchParams.get("controlNumber")?.trim() ?? "";
  if (!controlNumber) {
    return badRequest("Enter the receipt control number.");
  }

  try {
    const detail = await findSaleByControlNumber(controlNumber);
    if (!detail) {
      return notFound("No sale matches this control number.");
    }

    const shape = await getSaleAccessShape(BigInt(detail.id));
    if (shape && !canAccessSale(guard.user, shape)) {
      return forbidden("This sale belongs to another store.");
    }

    return json(detail);
  } catch (error) {
    console.error("Sale return lookup failed:", error);
    return serverError("Unable to look up this sale.");
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const GET = withRls(handleGET);
