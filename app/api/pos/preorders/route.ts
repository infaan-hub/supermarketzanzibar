// GET /api/pos/preorders - Customer orders waiting for POS confirmation/payment.
//
// Reuses the Sale table so a customer order keeps its stock reservation,
// payment control number, and receipt history. Orders are ordered newest first
// and can be filtered by status or searched by order number, customer, phone,
// email, or control number.

import type { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { json, serverError } from "@/lib/http";
import { requirePos } from "@/lib/auth/request";
import { saleScopeWhere } from "@/lib/supermarket-access";

const PENDING_STATUSES = ["pending", "pending_payment", "processing"];
const COMPLETED_STATUSES = ["completed", "delivered"];
// In-store sales are created by the cashier (`Sale.userId` = staff member).
// Customer orders are created by the buyer, so staff-placed sales are excluded
// from this list even when a customer profile was attached at checkout.
const STAFF_ROLES = ["admin", "manager", "marketmaster", "supplier"];

function statusMatches(status: string, filter: string): boolean {
  if (filter === "pending") return PENDING_STATUSES.includes(status);
  if (filter === "completed") return COMPLETED_STATUSES.includes(status);
  if (filter === "cancelled") {
    return status === "cancelled" || status === "canceled";
  }
  return true;
}

export async function GET(request: NextRequest) {
  const guard = await requirePos(request);
  if (!guard.ok) return guard.response;

  const { searchParams } = new URL(request.url);
  const search = searchParams.get("search")?.trim() ?? "";
  const statusFilter = searchParams.get("status")?.trim().toLowerCase() ?? "all";

  try {
    const baseWhere: Prisma.SaleWhereInput = {
      OR: [
        { customerId: { not: null } },
        { customerEmail: { not: "" } },
      ],
      user: { role: { notIn: STAFF_ROLES } },
    };

    const searchWhere: Prisma.SaleWhereInput[] = [];
    if (search) {
      searchWhere.push(
        {
          customerFullName: { contains: search, mode: "insensitive" },
        },
        {
          customerEmail: { contains: search, mode: "insensitive" },
        },
        {
          customerPhone: { contains: search, mode: "insensitive" },
        },
        {
          payment: {
            controlNumber: { contains: search, mode: "insensitive" },
          },
        },
      );
      if (/^\d+$/.test(search.replace(/^#/, ""))) {
        try {
          searchWhere.push({ id: BigInt(search.replace(/^#/, "")) });
        } catch {
          // Ignore numbers too large for a BIGINT lookup.
        }
      }
    }

    // Isolation: store staff only see customer orders containing their own
    // supermarket's products (platform roles see all).
    const scopeWhere = saleScopeWhere(guard.user);

    const sales = await prisma.sale.findMany({
      where: {
        AND: [
          baseWhere,
          ...(Object.keys(scopeWhere).length > 0 ? [scopeWhere] : []),
          ...(searchWhere.length > 0 ? [{ OR: searchWhere }] : []),
        ],
      },
      include: {
        customer: {
          include: {
            user: {
              select: { fullName: true, email: true, phone: true },
            },
          },
        },
        payment: {
          select: {
            controlNumber: true,
            paymentMethod: true,
            status: true,
          },
        },
        items: { select: { quantity: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });

    const orders = sales
      .filter((sale) => statusMatches(sale.status, statusFilter))
      .map((sale) => {
        const customerName =
          sale.customerFullName.trim() ||
          sale.customer?.user.fullName.trim() ||
          "Customer";
        const paymentStatus =
          sale.payment?.status ??
          (sale.paymentConfirmed ? "confirmed" : "pending");
        return {
          id: sale.id.toString(),
          orderNumber: `#${sale.id.toString()}`,
          status: sale.status,
          paymentStatus,
          paymentMethod:
            sale.payment?.paymentMethod ?? sale.paymentMethod ?? "cash",
          controlNumber: sale.payment?.controlNumber ?? null,
          customerName,
          customerEmail:
            sale.customerEmail || sale.customer?.user.email || "",
          customerPhone:
            sale.customerPhone || sale.customer?.user.phone || "",
          deliveryLocation: sale.deliveryLocation ?? "",
          itemsCount: sale.items.reduce((sum, item) => sum + item.quantity, 0),
          grandTotal: Number(sale.finalAmount),
          createdAt: sale.createdAt.toISOString(),
        };
      });

    return json({
      orders,
      summary: {
        total: orders.length,
        pending: orders.filter((order) =>
          PENDING_STATUSES.includes(order.status),
        ).length,
        completed: orders.filter((order) =>
          COMPLETED_STATUSES.includes(order.status),
        ).length,
        cancelled: orders.filter((order) => order.status === "cancelled")
          .length,
      },
    });
  } catch (error) {
    console.error("GET /api/pos/preorders failed:", error);
    return serverError("Unable to load customer preorders.");
  }
}
