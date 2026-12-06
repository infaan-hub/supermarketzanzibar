// GET /api/digital-twin/locate?q=... — Phase 15 global 3D locator across
// products, SKUs, barcodes, categories, shelves, and warehouse rack positions.

import type { NextRequest } from "next/server";
import { requireExplorer } from "@/lib/auth/request";
import { resolveStoreDataScope } from "@/lib/supermarket-access";
import { json, serverError } from "@/lib/http";
import { locateInDigitalTwin } from "@/services/digital-twin.service";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const guard = await requireExplorer(request);
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q") ?? "";
    const scope = await resolveStoreDataScope(guard.user);
    const result = await locateInDigitalTwin(q, scope);
    return json(result);
  } catch (error) {
    console.error("Locate in digital twin failed:", error);
    return serverError("Unable to search 3D store locations.");
  }
}
