// GET /api/sales - List sales with search, status, payment method & date filters.

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { json, serverError } from "@/lib/http";
import { requireStaff } from "@/lib/auth/request";
import { saleScopeWhere } from "@/lib/supermarket-access";

async function handleGET(request: NextRequest) {
  const guard = await requireStaff(request);
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search")?.trim();
    const status = searchParams.get("status")?.trim();
    const method = searchParams.get("method")?.trim();
    const supermarketId = searchParams.get("supermarketId")?.trim();
    const start = searchParams.get("start")?.trim();
    const end = searchParams.get("end")?.trim();
    const take = searchParams.get("take");
    const page = searchParams.get("page");

    const where: Prisma.SaleWhereInput = {};

    if (status) where.status = status;
    if (method) where.paymentMethod = method;
    // Supermarket isolation: store staff are forced to their own store
    // server-side; platform roles may narrow by cashier's supermarket.
    const requestedSupermarketId =
      supermarketId && /^\d+$/.test(supermarketId)
        ? BigInt(supermarketId)
        : undefined;
    const scopeWhere = saleScopeWhere(guard.user, requestedSupermarketId);
    if (Object.keys(scopeWhere).length > 0) {
      where.AND = [scopeWhere];
    }

    if (search) {
      const orClauses: Prisma.SaleWhereInput[] = [
        { customerFullName: { contains: search, mode: "insensitive" } },
        { customerEmail: { contains: search, mode: "insensitive" } },
        { customerPhone: { contains: search, mode: "insensitive" } },
        {
          payment: {
            is: { controlNumber: { contains: search, mode: "insensitive" } },
          },
        },
      ];
      if (/^\d+$/.test(search)) {
        orClauses.push({ id: BigInt(search) });
      }
      where.OR = orClauses;
    }

    if (start || end) {
      where.createdAt = {};
      if (start) where.createdAt.gte = new Date(start);
      if (end) {
        const endDate = new Date(end);
        if (/^\d{4}-\d{2}-\d{2}$/.test(end)) {
          endDate.setUTCHours(23, 59, 59, 999);
        }
        where.createdAt.lte = endDate;
      }
    }

    const takeNum = take ? Math.min(Math.max(Number(take), 1), 100) : 30;
    const pageNum = page ? Math.max(Number(page), 1) : 1;

    const [sales, total] = await Promise.all([
      prisma.sale.findMany({
        where,
        include: {
          payment: {
            select: {
              paymentMethod: true,
              status: true,
              controlNumber: true,
            },
          },
          _count: { select: { items: true } },
        },
        orderBy: { createdAt: "desc" },
        take: takeNum,
        skip: pageNum > 1 ? (pageNum - 1) * takeNum : undefined,
      }),
      prisma.sale.count({ where }),
    ]);

    // Returned lines per sale, so the list can flag fully/partially returned
    // orders. One IN movement with a RETURN-SALE reference exists per line.
    const saleIds = sales.map((sale) => sale.id);
    const returnMovements =
      saleIds.length > 0
        ? await prisma.stockMovement.findMany({
            where: {
              reference: { startsWith: "RETURN-SALE-" },
              saleItem: { saleId: { in: saleIds } },
            },
            select: { saleItem: { select: { saleId: true } } },
          })
        : [];
    const returnedLinesBySale = new Map<string, number>();
    for (const movement of returnMovements) {
      const key = movement.saleItem?.saleId.toString();
      if (!key) continue;
      returnedLinesBySale.set(key, (returnedLinesBySale.get(key) ?? 0) + 1);
    }

    return json({
      sales: sales.map((s) => {
        const displayName =
          s.customerFullName.trim() || "Walk-in Customer";

        return {
          id: s.id.toString(),
          customerFullName: displayName,
          customerEmail: s.customerEmail || "",
          customerPhone: s.customerPhone || "",
          itemsCount: s._count.items,
          returnedLines: returnedLinesBySale.get(s.id.toString()) ?? 0,
          totalAmount: Number(s.totalAmount),
          discount: Number(s.discount),
          grandTotal: Number(s.finalAmount),
          status: s.status,
          paymentMethod: s.payment?.paymentMethod ?? s.paymentMethod,
          paymentStatus:
            s.payment?.status ?? (s.paymentConfirmed ? "confirmed" : "pending"),
          controlNumber: s.payment?.controlNumber ?? null,
          createdAt: s.createdAt,
          updatedAt: s.updatedAt,
        };
      }),
      pagination: {
        page: pageNum,
        take: takeNum,
        total,
        pages: Math.max(1, Math.ceil(total / takeNum)),
      },
    });
  } catch (error) {
    console.error("List sales failed:", error);
    return serverError();
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const GET = withRls(handleGET);
