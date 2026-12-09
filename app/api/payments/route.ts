// GET  /api/payments - List & reconcile payments with status/method filters.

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
    const status = searchParams.get("status")?.trim();
    const method = searchParams.get("method")?.trim();
    const search = searchParams.get("search")?.trim();
    const take = searchParams.get("take");
    const page = searchParams.get("page");

    const where: Prisma.PaymentWhereInput = {};
    if (status) where.status = status;
    if (method) where.paymentMethod = method;
    // Isolation: store staff only see payments for their own supermarket's
    // sales (platform roles see all). Totals below use the same scope.
    const scopeWhere = saleScopeWhere(guard.user);
    const saleScope: Prisma.PaymentWhereInput =
      Object.keys(scopeWhere).length > 0 ? { sale: scopeWhere } : {};
    if (Object.keys(saleScope).length > 0) {
      where.AND = [saleScope];
    }
    if (search) {
      const orClauses: Prisma.PaymentWhereInput[] = [
        { controlNumber: { contains: search, mode: "insensitive" } },
        {
          sale: {
            customerFullName: { contains: search, mode: "insensitive" },
          },
        },
      ];
      if (/^\d+$/.test(search)) {
        orClauses.push({ saleId: BigInt(search) });
      }
      where.OR = orClauses;
    }

    const takeNum = take ? Math.min(Math.max(Number(take), 1), 100) : 30;
    const pageNum = page ? Math.max(Number(page), 1) : 1;

    const [payments, total, confirmedRows, pendingRows] = await Promise.all([
      prisma.payment.findMany({
        where,
        include: {
          sale: {
            select: {
              id: true,
              finalAmount: true,
              status: true,
              customerFullName: true,
            },
          },
          confirmedBy: { select: { fullName: true, username: true } },
        },
        orderBy: { createdAt: "desc" },
        take: takeNum,
        skip: pageNum > 1 ? (pageNum - 1) * takeNum : undefined,
      }),
      prisma.payment.count({ where }),
      prisma.payment.findMany({
        where: { AND: [{ status: "confirmed" }, saleScope] },
        select: { sale: { select: { finalAmount: true } } },
      }),
      prisma.payment.findMany({
        where: { AND: [{ status: "pending" }, saleScope] },
        select: { sale: { select: { finalAmount: true } } },
      }),
    ]);

    const totalConfirmedAmount = confirmedRows.reduce(
      (sum, row) => sum + Number(row.sale.finalAmount),
      0,
    );
    const pendingAmount = pendingRows.reduce(
      (sum, row) => sum + Number(row.sale.finalAmount),
      0,
    );

    return json({
      payments: payments.map((p) => ({
        id: p.id.toString(),
        saleId: p.saleId.toString(),
        controlNumber: p.controlNumber,
        amount: Number(p.sale.finalAmount),
        paymentMethod: p.paymentMethod,
        status: p.status,
        customerName: p.sale.customerFullName.trim() || "Walk-in Customer",
        saleStatus: p.sale.status,
        confirmedBy:
          p.confirmedBy?.fullName || p.confirmedBy?.username || null,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      })),
      summary: {
        totalConfirmedAmount,
        confirmedCount: confirmedRows.length,
        pendingAmount,
        pendingCount: pendingRows.length,
      },
      pagination: {
        page: pageNum,
        take: takeNum,
        total,
        pages: Math.max(1, Math.ceil(total / takeNum)),
      },
    });
  } catch (error) {
    console.error("List payments failed:", error);
    return serverError();
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const GET = withRls(handleGET);
