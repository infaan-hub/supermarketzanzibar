// GET  /api/sales/[id]/return - Return detail for one sale (items, sold labels,
//                               per-line returned state).
// POST /api/sales/[id]/return - Return one scanned line item to stock
//                               (marketmaster/manager/admin).

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import {
  badRequest,
  conflict,
  forbidden,
  json,
  notFound,
  serverError,
} from "@/lib/http";
import { requirePos, requireStaff } from "@/lib/auth/request";
import { canAccessSale, getSaleAccessShape } from "@/lib/supermarket-access";
import { recordAuditLog } from "@/lib/audit";
import {
  SaleReturnError,
  loadSaleReturnDetail,
  returnSaleItem,
} from "@/services/sale-return.service";

function parseSaleId(raw: string): bigint | null {
  if (!/^\d+$/.test(raw)) return null;
  try {
    const parsed = BigInt(raw);
    return parsed > 0n ? parsed : null;
  } catch {
    return null;
  }
}

async function handleGET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireStaff(request);
  if (!guard.ok) return guard.response;

  const { id } = await params;
  const saleId = parseSaleId(id);
  if (!saleId) return badRequest("Invalid sale ID.");

  try {
    const detail = await loadSaleReturnDetail(saleId);
    if (!detail) return notFound("Sale not found.");

    const shape = await getSaleAccessShape(saleId);
    if (shape && !canAccessSale(guard.user, shape)) {
      return forbidden("This sale belongs to another store.");
    }

    return json(detail);
  } catch (error) {
    console.error("Get sale return detail failed:", error);
    return serverError("Unable to load this sale.");
  }
}

async function handlePOST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requirePos(request);
  if (!guard.ok) return guard.response;

  const { id } = await params;
  const saleId = parseSaleId(id);
  if (!saleId) return badRequest("Invalid sale ID.");

  let body: Record<string, unknown>;
  try {
    const raw = await request.json();
    if (!raw || typeof raw !== "object") {
      return badRequest("A JSON body is required.");
    }
    body = raw as Record<string, unknown>;
  } catch {
    return badRequest("A JSON body is required.");
  }

  const saleItemId = parseSaleId(String(body.saleItemId ?? ""));
  if (!saleItemId) {
    return badRequest("A valid sale item is required.");
  }
  const barcode = typeof body.barcode === "string" ? body.barcode : "";

  try {
    const shape = await getSaleAccessShape(saleId);
    if (!shape) return notFound("Sale not found.");
    if (!canAccessSale(guard.user, shape)) {
      return forbidden("This sale belongs to another store.");
    }

    const result = await returnSaleItem({
      saleId,
      saleItemId,
      barcode,
      actorId: guard.user.id,
    });

    await recordAuditLog({
      actorId: guard.user.id,
      action: "SALE_ITEM_RETURNED",
      entityType: "SALE",
      entityId: saleId.toString(),
      summary: `Returned ${result.quantity} unit(s) of "${result.productName}" to stock from sale #${saleId.toString()}${result.saleFullyReturned ? " (all items returned, sale closed)" : ""}.`,
    });

    return json(result);
  } catch (error) {
    if (error instanceof SaleReturnError) {
      if (error.code === "not_found") return notFound(error.message);
      if (error.code === "conflict") return conflict(error.message);
      return badRequest(error.message);
    }
    console.error("Return sale item failed:", error);
    return serverError("Unable to return this product to stock.");
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const GET = withRls(handleGET);
export const POST = withRls(handlePOST);
