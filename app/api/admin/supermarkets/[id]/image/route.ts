// GET    /api/admin/supermarkets/[id]/image - Serve supermarket photo.
// POST   /api/admin/supermarkets/[id]/image - Upload/replace supermarket photo
//        (admin, or the manager of that store from manager settings).
// DELETE /api/admin/supermarkets/[id]/image - Remove supermarket photo
//        (admin, or the manager of that store). Manager changes notify admins.

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { badRequest, forbidden, json, notFound, serverError } from "@/lib/http";
import { requireAuth, type GuardResult } from "@/lib/auth/request";
import { normalizeRole } from "@/lib/auth/roles";
import { recordAuditLog } from "@/lib/audit";
import {
  imageCacheHeaders,
  imageETag,
  matchesImageETag,
} from "@/lib/image-cache";
import { notifyAdmins } from "@/lib/notifications";

/** Admins may change any store image; a manager only their own store's. */
async function requireAdminOrOwningManager(
  request: NextRequest,
  supermarketId: bigint,
): Promise<GuardResult> {
  const guard = await requireAuth(request);
  if (!guard.ok) return guard;
  const role = normalizeRole(guard.user.role);
  if (role === "admin") return guard;
  if (
    role === "manager" &&
    guard.user.supermarketId?.toString() === supermarketId.toString()
  ) {
    return guard;
  }
  return {
    ok: false,
    response: forbidden("This store image belongs to another supermarket."),
  };
}

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
]);

function parseSupermarketId(raw: string): bigint | null {
  if (!/^\d+$/.test(raw)) return null;
  const parsed = BigInt(raw);
  return parsed > 0n ? parsed : null;
}

async function handleGET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const supermarketId = parseSupermarketId(id);
  if (!supermarketId) {
    return new NextResponse("Not found", { status: 404 });
  }

  try {
    // Metadata first: a matching ETag answers 304 without reading bytes.
    const meta = await prisma.supermarket.findUnique({
      where: { id: supermarketId },
      select: { imageContentType: true, updatedAt: true },
    });

    if (!meta?.imageContentType) {
      return new NextResponse("Not found", { status: 404 });
    }

    const etag = imageETag([
      supermarketId.toString(),
      meta.updatedAt.getTime(),
      meta.imageContentType,
    ]);
    const headers = imageCacheHeaders(etag, meta.imageContentType);
    if (matchesImageETag(request, etag)) {
      return new NextResponse(null, { status: 304, headers });
    }

    const supermarket = await prisma.supermarket.findUnique({
      where: { id: supermarketId },
      select: { imageData: true },
    });
    if (!supermarket?.imageData) {
      return new NextResponse("Not found", { status: 404 });
    }

    return new NextResponse(new Uint8Array(supermarket.imageData), {
      status: 200,
      headers,
    });
  } catch {
    return new NextResponse("Unavailable", { status: 500 });
  }
}

async function handlePOST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const supermarketId = parseSupermarketId(id);
  if (!supermarketId) return badRequest("Invalid supermarket ID.");

  const guard = await requireAdminOrOwningManager(request, supermarketId);
  if (!guard.ok) return guard.response;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return badRequest("Upload must be multipart/form-data with an image file.");
  }

  const candidate = formData.get("file") ?? formData.get("image");
  if (!(candidate instanceof File) || candidate.size === 0) {
    return badRequest("Please select an image file to upload.");
  }

  if (candidate.size > MAX_IMAGE_BYTES) {
    return badRequest("Supermarket image must be 5 MB or smaller.");
  }

  const contentType = (candidate.type || "").toLowerCase();
  if (!ALLOWED_MIME_TYPES.has(contentType)) {
    return badRequest(
      "Unsupported image format. Please upload a JPG, PNG, WebP, or GIF image.",
    );
  }

  try {
    const buffer = Buffer.from(await candidate.arrayBuffer());
    const safeName = (candidate.name || "supermarket-image")
      .replace(/[^\w.\- ]+/g, "_")
      .slice(0, 240);

    const updated = await prisma.supermarket.update({
      where: { id: supermarketId },
      data: {
        imageData: buffer,
        imageName: safeName,
        imageContentType: contentType === "image/jpg" ? "image/jpeg" : contentType,
      },
      select: {
        id: true,
        name: true,
        imageName: true,
        imageContentType: true,
        updatedAt: true,
      },
    });

    await recordAuditLog({
      actorId: guard.user.id,
      action: "SUPERMARKET_IMAGE_UPDATED",
      entityType: "SUPERMARKET",
      entityId: updated.id.toString(),
      summary: `Uploaded image "${updated.imageName}" for supermarket "${updated.name}".`,
    });

    // A manager changing their store image must alert the administrators.
    if (normalizeRole(guard.user.role) === "manager") {
      const actor = guard.user.fullName || guard.user.username;
      await notifyAdmins({
        type: "STORE_IMAGE_UPDATED",
        severity: "info",
        title: "Store image changed by manager",
        body: `"${updated.name}" store image was changed by ${actor}.`,
        linkPath: `/admin/store/${updated.id.toString()}`,
        entityType: "SUPERMARKET",
        entityId: updated.id.toString(),
        supermarketId: updated.id,
        excludeUserId: guard.user.id,
      }).catch(() => undefined);
    }

    return json({
      id: updated.id.toString(),
      image_available: true,
      imageName: updated.imageName,
      imageContentType: updated.imageContentType,
      updatedAt: updated.updatedAt,
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2025"
    ) {
      return notFound("Supermarket not found.");
    }
    console.error("Upload supermarket image failed:", error);
    return serverError("Unable to upload supermarket image.");
  }
}

async function handleDELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const supermarketId = parseSupermarketId(id);
  if (!supermarketId) return badRequest("Invalid supermarket ID.");

  const guard = await requireAdminOrOwningManager(request, supermarketId);
  if (!guard.ok) return guard.response;

  try {
    const updated = await prisma.supermarket.update({
      where: { id: supermarketId },
      data: { imageData: null, imageName: "", imageContentType: "" },
      select: { id: true, name: true, updatedAt: true },
    });

    await recordAuditLog({
      actorId: guard.user.id,
      action: "SUPERMARKET_IMAGE_REMOVED",
      entityType: "SUPERMARKET",
      entityId: updated.id.toString(),
      summary: "Removed supermarket image.",
    });

    if (normalizeRole(guard.user.role) === "manager") {
      const actor = guard.user.fullName || guard.user.username;
      await notifyAdmins({
        type: "STORE_IMAGE_REMOVED",
        severity: "info",
        title: "Store image removed by manager",
        body: `"${updated.name}" store image was removed by ${actor}.`,
        linkPath: `/admin/store/${updated.id.toString()}`,
        entityType: "SUPERMARKET",
        entityId: updated.id.toString(),
        supermarketId: updated.id,
        excludeUserId: guard.user.id,
      }).catch(() => undefined);
    }

    return json({
      id: updated.id.toString(),
      image_available: false,
      updatedAt: updated.updatedAt,
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2025"
    ) {
      return notFound("Supermarket not found.");
    }
    console.error("Remove supermarket image failed:", error);
    return serverError("Unable to remove supermarket image.");
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const GET = withRls(handleGET);
export const POST = withRls(handlePOST);
export const DELETE = withRls(handleDELETE);
