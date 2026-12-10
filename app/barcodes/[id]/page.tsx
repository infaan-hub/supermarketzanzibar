// Product Barcode Detail (`/barcodes/[id]`).
//
// Shows the product's primary barcode plus every per-unit stock barcode
// generated on registration and Add Stock, with copy-number and PDF
// download actions. Cards use the dark charcoal / brand-green design system.

"use client";

import { use, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ArrowLeftIcon, CheckIcon, CopyIcon } from "@/components/ui/icons";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { SkeletonText } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { useAuth } from "@/components/auth/auth-provider";
import { isAdminRole, portalHref } from "@/lib/auth/roles";
import { Select } from "@/components/ui/select";
import { fetchProductDetail, updateProduct } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import type { BarcodeLabelSize, ProductDetail } from "@/types/api";

const LABEL_SIZE_OPTIONS: Array<{
  value: BarcodeLabelSize;
  label: string;
}> = [
  { value: "40x25", label: "40 × 25 mm (Recommended)" },
  { value: "30x20", label: "30 × 20 mm (Compact)" },
];

function labelSizeLabel(size: BarcodeLabelSize | undefined): string {
  return size === "30x20" ? "30 × 20 mm" : "40 × 25 mm";
}

function labelSvgUrl(barcode: string): string {
  return `/api/barcodes/label?value=${encodeURIComponent(barcode)}&format=svg&height=11&scale=2`;
}

function labelPdfUrl(barcode: string): string {
  return `/api/barcodes/label/pdf?value=${encodeURIComponent(barcode)}`;
}

/** Copy text with the Clipboard API, falling back to a temporary textarea
 *  for browsers/contexts where `navigator.clipboard` is unavailable. */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the textarea fallback below.
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand("copy");
    textarea.remove();
    return copied;
  } catch {
    return false;
  }
}

export default function ProductBarcodeDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const { user } = useAuth();
  const backHref = portalHref(user?.role, "/barcodes");
  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedBarcode, setCopiedBarcode] = useState<string | null>(null);
  const copyTimer = useRef<number | null>(null);
  const isAdmin = isAdminRole(user?.role);
  const [selectedLabelSize, setSelectedLabelSize] =
    useState<BarcodeLabelSize>("40x25");
  const [savingLabelSize, setSavingLabelSize] = useState(false);
  const [labelSizeMessage, setLabelSizeMessage] = useState<string | null>(null);
  const [labelSizeError, setLabelSizeError] = useState<string | null>(null);

  useEffect(
    () => () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const detail = await fetchProductDetail(id);
        if (!cancelled) setProduct(detail);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Unable to load product.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  const loadedProductId = product?.id;
  const loadedLabelSize = product?.barcodeLabelSize;
  useEffect(() => {
    if (loadedProductId) {
      setSelectedLabelSize(loadedLabelSize ?? "40x25");
    }
  }, [loadedProductId, loadedLabelSize]);

  if (loading) {
    return (
      <div className="mx-auto max-w-[1400px] space-y-6">
        <SkeletonText lines={2} className="w-1/3" />
        <div className="h-72 rounded-lg border border-border p-6">
          <SkeletonText lines={6} />
        </div>
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="mx-auto max-w-[1400px] space-y-6">
        <h1 className="font-display text-2xl font-bold">Product Barcodes</h1>
        <EmptyState
          title="Unable to load product"
          description={error ?? "Product not found."}
        />
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => router.push(backHref)}
        >
          Back to Barcode List
        </Button>
      </div>
    );
  }

  const primaryBarcode = product.barcode;
  const stockLabels = (product.barcodes ?? []).filter((b) => !b.isPrimary);

  const copyBarcode = async (barcode: string) => {
    const copied = await copyText(barcode);
    if (!copied) return;

    setCopiedBarcode(barcode);
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopiedBarcode(null), 2000);
  };

  const saveLabelSize = async () => {
    if (!product) return;
    setLabelSizeMessage(null);
    setLabelSizeError(null);
    setSavingLabelSize(true);
    try {
      const updated = await updateProduct(product.id, {
        barcodeLabelSize: selectedLabelSize,
      });
      setProduct({
        ...product,
        barcodeLabelSize: updated.barcodeLabelSize ?? selectedLabelSize,
      });
      setLabelSizeMessage(
        `Saved. Single-label and All barcodes PDFs will print at ${labelSizeLabel(selectedLabelSize)}.`,
      );
    } catch (err) {
      setLabelSizeError(
        err instanceof Error
          ? err.message
          : "Unable to save the barcode card size.",
      );
    } finally {
      setSavingLabelSize(false);
    }
  };

  const currentLabelSize = product.barcodeLabelSize ?? "40x25";

  const downloadPdf = (barcode: string) => {
    const anchor = document.createElement("a");
    anchor.href = labelPdfUrl(barcode);
    anchor.download = `barcode-${barcode}.pdf`;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  };

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 sm:space-y-6">
      <div className="flex items-center justify-between gap-3">
        <Link href={backHref} className="text-sm font-medium text-primary hover:underline">
          <ArrowLeftIcon className="h-3 w-3" />
          All Barcodes
        </Link>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => router.push(backHref)}
        >
          Back to Barcode List
        </Button>
      </div>

      <Card>
        <CardHeader className="p-3 pb-1.5 sm:p-5">
          <CardTitle>{product.name}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5 p-3 pt-0 sm:space-y-4 sm:p-5">
          {primaryBarcode && (
            <div className="flex flex-col gap-3 rounded-xl border border-border bg-gradient-to-br from-surface-subtle to-background p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-center gap-3">
                <div className="barcode-paper shrink-0 rounded-lg bg-white p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={labelSvgUrl(primaryBarcode)}
                    alt={`Primary barcode ${primaryBarcode}`}
                    className="h-12 w-auto max-w-full object-contain"
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="success">Primary</Badge>
                    <span className="truncate font-mono text-sm font-semibold text-foreground">
                      {primaryBarcode}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-muted">
                    Product master barcode
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  aria-label={`Copy barcode ${primaryBarcode}`}
                  title="Copy barcode number"
                  onClick={() => void copyBarcode(primaryBarcode)}
                >
                  {copiedBarcode === primaryBarcode ? (
                    <CheckIcon className="h-3.5 w-3.5" />
                  ) : (
                    <CopyIcon className="h-3.5 w-3.5" />
                  )}
                  {copiedBarcode === primaryBarcode ? "Copied" : "Copy"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => downloadPdf(primaryBarcode)}
                >
                  Download PDF
                </Button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-4 text-sm text-muted">
            <span>
              Price:{" "}
              <span className="font-semibold text-foreground">
                {formatMoney(Number(product.price))}
              </span>
            </span>
            <span>
              Stock:{" "}
              <span className="font-semibold text-foreground">
                {product.quantity}
              </span>
            </span>
            {product.category?.name && (
              <span>
                Category:{" "}
                <span className="font-semibold text-foreground">
                  {product.category.name}
                </span>
              </span>
            )}
          </div>

          <div className="rounded-xl border border-border bg-surface-subtle/60 p-3 sm:p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">
                  Barcode card size
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  Applies to the single-label PDF below and the “All barcodes”
                  PDF. Print at actual size (100%).
                </p>
              </div>
              {isAdmin ? (
                <div className="flex items-center gap-2">
                  <Select
                    aria-label="Barcode card size"
                    value={selectedLabelSize}
                    onChange={(e) => {
                      setSelectedLabelSize(
                        e.target.value === "30x20" ? "30x20" : "40x25",
                      );
                      setLabelSizeMessage(null);
                      setLabelSizeError(null);
                    }}
                    disabled={savingLabelSize}
                    className="w-52 shrink-0"
                  >
                    {LABEL_SIZE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Select>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void saveLabelSize()}
                    disabled={
                      savingLabelSize || selectedLabelSize === currentLabelSize
                    }
                  >
                    {savingLabelSize ? "Saving…" : "Save size"}
                  </Button>
                </div>
              ) : (
                <Badge variant="success" className="shrink-0">
                  {labelSizeLabel(currentLabelSize)}
                </Badge>
              )}
            </div>
            {labelSizeMessage && (
              <p className="mt-2 text-xs font-medium text-primary">
                {labelSizeMessage}
              </p>
            )}
            {labelSizeError && (
              <p className="mt-2 text-xs font-medium text-danger">
                {labelSizeError}
              </p>
            )}
            {!isAdmin && (
              <p className="mt-1.5 text-[11px] text-muted">
                Only an administrator can change this size.
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="p-3 pb-1.5 sm:p-5">
          <CardTitle>Stock Barcodes ({stockLabels.length})</CardTitle>
        </CardHeader>
        <CardContent className="p-3 pt-0 sm:p-5">
          {stockLabels.length === 0 ? (
            <EmptyState
              title="No stock barcodes yet"
              description="Add stock to this product to generate one unique barcode per unit."
            />
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
              {stockLabels.map((b) => (
                <div
                  key={b.id}
                  className="flex flex-col rounded-xl border border-border bg-gradient-to-br from-surface-subtle to-background p-2.5 shadow-sm transition-all hover:border-primary/40 hover:shadow-md sm:p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[10px] font-semibold uppercase tracking-widest text-muted">
                      Stock unit
                    </p>
                    {b.isPrimary && <Badge variant="success">Primary</Badge>}
                  </div>

                  <div className="barcode-paper mt-2 flex items-center justify-center rounded-lg bg-white p-2 sm:mt-3 sm:p-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={labelSvgUrl(b.barcode)}
                      alt={`Barcode ${b.barcode}`}
                      loading="lazy"
                      decoding="async"
                      className="h-10 w-full object-contain sm:h-14"
                    />
                  </div>

                  <p className="mt-1.5 truncate text-center font-mono text-[10px] font-semibold text-foreground sm:mt-3 sm:text-xs">
                    {b.barcode}
                  </p>

                  <div className="mt-2 flex items-center gap-2 sm:mt-3">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      aria-label={`Copy barcode ${b.barcode}`}
                      title="Copy barcode number"
                      className="flex-1 px-2 text-[10px] sm:px-3.5 sm:text-xs"
                      onClick={() => void copyBarcode(b.barcode)}
                    >
                      {copiedBarcode === b.barcode ? (
                        <CheckIcon className="h-3.5 w-3.5" />
                      ) : (
                        <CopyIcon className="h-3.5 w-3.5" />
                      )}
                      {copiedBarcode === b.barcode ? "Copied" : "Copy"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      className="flex-1 px-2 text-[10px] sm:px-3.5 sm:text-xs"
                      onClick={() => downloadPdf(b.barcode)}
                    >
                      Download PDF
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
