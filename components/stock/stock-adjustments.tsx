"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { submitStockAdjustment } from "@/lib/api";
import type { StockItem } from "@/types/api";

type AdjustmentReason =
  | "DAMAGED"
  | "LOST"
  | "EXPIRED"
  | "COUNT"
  | "ADJUSTMENT_IN"
  | "ADJUSTMENT_OUT";

export function StockAdjustments({
  stockItems,
  onInventoryChanged,
}: {
  stockItems: StockItem[];
  onInventoryChanged: () => void;
}) {
  const [adjProductId, setAdjProductId] = React.useState("");
  const [adjReason, setAdjReason] =
    React.useState<AdjustmentReason>("DAMAGED");
  const [adjQty, setAdjQty] = React.useState("1");
  const [adjNotes, setAdjNotes] = React.useState("");
  const [submittingAdj, setSubmittingAdj] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);

  const handleAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjProductId) return;
    setSubmittingAdj(true);
    setError(null);
    setMessage(null);
    try {
      const res = await submitStockAdjustment({
        productId: adjProductId,
        reason: adjReason,
        quantity: Number(adjQty),
        notes: adjNotes.trim() || undefined,
      });
      setMessage(
        `${res.reason} recorded for ${res.product.name} (new stock: ${res.product.quantity}).`,
      );
      setAdjNotes("");
      onInventoryChanged();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to post stock adjustment.",
      );
    } finally {
      setSubmittingAdj(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          Stock Adjustments, Counts &amp; Write-Offs
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {message && (
          <p
            role="status"
            className="rounded-md border border-success/20 bg-success/10 p-2.5 text-sm text-success"
          >
            {message}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <form onSubmit={handleAdjustment} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted">
              Product
            </label>
            <Select
              value={adjProductId}
              onChange={(e) => setAdjProductId(e.target.value)}
              required
            >
              <option value="">Select product…</option>
              {stockItems.map((s) => (
                <option key={s.productId} value={s.productId}>
                  {s.productName} (Current: {s.quantity})
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">
                Adjustment Reason
              </label>
              <Select
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value as AdjustmentReason)}
              >
                <option value="DAMAGED">Damaged Goods (−)</option>
                <option value="LOST">Lost / Shrinkage (−)</option>
                <option value="EXPIRED">Expired Removal (−)</option>
                <option value="COUNT">Physical Count (Set Exact Qty)</option>
                <option value="ADJUSTMENT_IN">Manual Add (+)</option>
                <option value="ADJUSTMENT_OUT">Manual Deduct (−)</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">
                {adjReason === "COUNT" ? "Counted Total Units" : "Units"}
              </label>
              <Input
                type="number"
                min={adjReason === "COUNT" ? 0 : 1}
                value={adjQty}
                onChange={(e) => setAdjQty(e.target.value)}
                required
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted">
              Audit Note
            </label>
            <Input
              value={adjNotes}
              onChange={(e) => setAdjNotes(e.target.value)}
              placeholder="Reason or incident details"
            />
          </div>
          <Button type="submit" className="w-full" isLoading={submittingAdj}>
            Post Stock Adjustment
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
