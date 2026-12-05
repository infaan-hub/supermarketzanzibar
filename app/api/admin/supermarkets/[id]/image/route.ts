// GET    /api/admin/supermarkets/[id]/image - Serve supermarket photo.
// POST   /api/admin/supermarkets/[id]/image - Upload/replace supermarket photo (admin only).
// DELETE /api/admin/supermarkets/[id]/image - Remove supermarket photo (admin only).

import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { badRequest, json, notFound, serverError } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/request";
import { recordAuditLog } from "@/lib/audit";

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

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const supermarketId = parseSupermarketId(id);
  if (!supermarketId) {
    return new NextResponse("Not found", { status: 404 });
  }

  try {
    const supermarket = await prisma.supermarket.findUnique({
      where: { id: supermarketId },
      select: { imageData: true, imageContentType: true },
    });

    if (!supermarket?.imageData) {
      return new NextResponse("Not found", { status: 404 });
    }

    return new NextResponse(new Uint8Array(supermarket.imageData), {
      status: 200,
      headers: {
        "Content-Type": supermarket.imageContentType || "image/jpeg",
        "Cache-Control": "public, max-age=60, must-revalidate",
      },
    });
  } catch {
    return new NextResponse("Unavailable", { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return guard.response;

  const { id } = await params;
  const supermarketId = parseSupermarketId(id);
  if (!supermarketId) return badRequest("Invalid supermarket ID.");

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

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return guard.response;

  const { id } = await params;
  const supermarketId = parseSupermarketId(id);
  if (!supermarketId) return badRequest("Invalid supermarket ID.");

  try {
    const updated = await prisma.supermarket.update({
      where: { id: supermarketId },
      data: { imageData: null, imageName: "", imageContentType: "" },
      select: { id: true, updatedAt: true },
    });

    await recordAuditLog({
      actorId: guard.user.id,
      action: "SUPERMARKET_IMAGE_REMOVED",
      entityType: "SUPERMARKET",
      entityId: updated.id.toString(),
      summary: "Removed supermarket image.",
    });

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
