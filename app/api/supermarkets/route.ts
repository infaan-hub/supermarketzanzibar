// GET /api/supermarkets - Public supermarket list for the sign-in picker
// at `/`. Each supermarket links to its own `/login/<id>` page. Exposes
// only display fields (name, location, phone, photo).

import { prisma } from "@/lib/db";
import { json, serverError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const supermarkets = await prisma.supermarket.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        location: true,
        phone: true,
        imageName: true,
        imageContentType: true,
        updatedAt: true,
      },
    });

    return json(
      {
        supermarkets: supermarkets.map((supermarket) => {
          const hasImage = Boolean(
            supermarket.imageName || supermarket.imageContentType,
          );
          const id = supermarket.id.toString();
          return {
            id,
            name: supermarket.name,
            location: supermarket.location,
            phone: supermarket.phone,
            image_available: hasImage,
            image_url: hasImage
              ? `/api/admin/supermarkets/${id}/image?v=${supermarket.updatedAt.getTime()}`
              : null,
          };
        }),
      },
      { headers: { "Cache-Control": "public, max-age=60, stale-while-revalidate=300" } },
    );
  } catch (error) {
    console.error("List supermarkets failed:", error);
    return serverError("Unable to load supermarkets.");
  }
}
