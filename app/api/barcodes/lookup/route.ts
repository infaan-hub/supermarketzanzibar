// GET  /api/barcodes/lookup?barcode=...  - Resolve a scanned barcode.
// POST /api/barcodes/lookup { barcode }  - Same, for scanner clients that POST.

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import { badRequest, conflict, json, notFound, serverError } from "@/lib/http";
import { requireStaff } from "@/lib/auth/request";
import { isValidCode128, normalizeBarcode } from "@/lib/barcodes";
import { resolveBarcode } from "@/services/barcode.service";

async function lookup(rawBarcode: string | null | undefined) {
  const barcode = normalizeBarcode(rawBarcode);

  if (!barcode) {
    return badRequest("A barcode is required.");
  }

  if (!isValidCode128(barcode)) {
    return badRequest(
      "Barcode must be 1-80 printable ASCII characters (Code 128).",
    );
  }

  try {
    const result = await resolveBarcode(barcode);

    if (!result) {
      return notFound(`No product matches barcode "${barcode}".`);
    }

    if (!result.product.isActive) {
      return notFound(`Product "${result.product.name}" is not active.`);
    }

    if (result.isSold) {
      return conflict(
        `Barcode "${barcode}" has already been sold and cannot be scanned again.`,
      );
    }

    return json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Barcode lookup failed:", error);
    return serverError("Barcode lookup failed.");
  }
}

async function handleGET(request: NextRequest) {
  const guard = await requireStaff(request);
  if (!guard.ok) return guard.response;

  const { searchParams } = new URL(request.url);
  return lookup(searchParams.get("barcode") ?? searchParams.get("code"));
}

async function handlePOST(request: NextRequest) {
  const guard = await requireStaff(request);
  if (!guard.ok) return guard.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return badRequest("A JSON body with a barcode is required.");
  }

  const payload =
    typeof body === "object" && body !== null
      ? (body as { barcode?: unknown; code?: unknown })
      : {};

  const raw =
    typeof payload.barcode === "string"
      ? payload.barcode
      : typeof payload.code === "string"
        ? payload.code
        : null;

  return lookup(raw);
}

// Apply request-scoped Row-Level Security context to every handler.
export const GET = withRls(handleGET);
export const POST = withRls(handlePOST);
