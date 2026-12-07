// Store & POS Settings page (`/settings`, admin only).
//
// Configures receipt headers, low-stock thresholds, and thermal paper width,
// alongside live backend health diagnostics.

"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { PageHeader } from "@/components/ui/page-header";
import { useStoreSettings } from "@/hooks/useStoreSettings";
import { SupermarketScopeSelect } from "@/components/admin/supermarket-scope-select";
import { SupermarketSummary } from "@/components/admin/supermarket-summary";
import { useSupermarketScope } from "@/hooks/useSupermarketScope";
import { fetchSystemInfo, reportSettingsChanged } from "@/lib/api";
import { useToast } from "@/components/ui/toast";
import type { ReceiptPaperWidth } from "@/lib/store-settings";
import type { SystemInfoResponse } from "@/types/api";

export default function SettingsPage() {
  const toast = useToast();
  const { supermarketId: scopeSupermarketId } = useSupermarketScope();
  const { settings, update, reset } = useStoreSettings(
    scopeSupermarketId === "all" ? null : scopeSupermarketId,
  );
  const [sysInfo, setSysInfo] = useState<SystemInfoResponse | null>(null);

  const [storeName, setStoreName] = useState(settings.storeName);
  const [storeTagline, setStoreTagline] = useState(settings.storeTagline);
  const [storePhone, setStorePhone] = useState(settings.storePhone);
  const [storeAddress, setStoreAddress] = useState(settings.storeAddress);
  const [lowStockThreshold, setLowStockThreshold] = useState(
    String(settings.lowStockThreshold),
  );
  const [reorderLevel, setReorderLevel] = useState(
    String(settings.reorderLevel),
  );
  const [receiptWidth, setReceiptWidth] = useState<ReceiptPaperWidth>(
    settings.receiptWidth,
  );
  const [receiptFooter, setReceiptFooter] = useState(settings.receiptFooter);

  useEffect(() => {
    setStoreName(settings.storeName);
    setStoreTagline(settings.storeTagline);
    setStorePhone(settings.storePhone);
    setStoreAddress(settings.storeAddress);
    setLowStockThreshold(String(settings.lowStockThreshold));
    setReorderLevel(String(settings.reorderLevel));
    setReceiptWidth(settings.receiptWidth);
    setReceiptFooter(settings.receiptFooter);
  }, [settings]);

  useEffect(() => {
    fetchSystemInfo()
      .then(setSysInfo)
      .catch(() => undefined);
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const changed: string[] = [];
    if (storeName.trim() !== settings.storeName) changed.push("store name");
    if (storeTagline.trim() !== settings.storeTagline) changed.push("receipt tagline");
    if (storePhone.trim() !== settings.storePhone) changed.push("store phone");
    if (storeAddress.trim() !== settings.storeAddress) changed.push("store address");
    if (Number(lowStockThreshold) !== settings.lowStockThreshold) {
      changed.push(`low-stock threshold to ${Number(lowStockThreshold)}`);
    }
    if (Number(reorderLevel) !== settings.reorderLevel) {
      changed.push(`reorder level to ${Number(reorderLevel)}`);
    }
    if (receiptWidth !== settings.receiptWidth) changed.push("receipt paper width");
    if (receiptFooter.trim() !== settings.receiptFooter) changed.push("receipt footer");

    update({
      storeName,
      storeTagline,
      storePhone,
      storeAddress,
      lowStockThreshold: Number(lowStockThreshold),
      reorderLevel: Number(reorderLevel),
      receiptWidth,
      receiptFooter,
    });
    toast.success(
      scopeSupermarketId === "all"
        ? "Global store & POS settings saved."
        : "Supermarket settings saved.",
    );
    if (changed.length > 0) {
      void reportSettingsChanged({
        summary: `${changed.join(", ")} changed (${scopeSupermarketId === "all" ? "global settings" : "selected supermarket"}).`,
        supermarketId:
          scopeSupermarketId === "all" ? null : scopeSupermarketId,
      }).catch(() => undefined);
    }
  };

  const handleReset = () => {
    reset();
    toast.success("Settings restored to defaults.");
    void reportSettingsChanged({
      summary: "Settings restored to defaults.",
      supermarketId: scopeSupermarketId === "all" ? null : scopeSupermarketId,
    }).catch(() => undefined);
  };

  return (
    <div className="mx-auto max-w-[1160px] space-y-6">
      <SupermarketScopeSelect />
      <SupermarketSummary />

      <PageHeader
        title="Store & POS Settings"
        description={
          scopeSupermarketId === "all"
            ? "Configure global receipt branding, thermal paper width, and inventory alert thresholds."
            : "Configure receipt branding, thermal paper width, and inventory alert thresholds for the selected supermarket."
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Business &amp; Receipt Configuration</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Store Name</label>
                  <Input
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Tagline</label>
                  <Input
                    value={storeTagline}
                    onChange={(e) => setStoreTagline(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Store Phone</label>
                  <Input
                    value={storePhone}
                    onChange={(e) => setStorePhone(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Store Address</label>
                  <Input
                    value={storeAddress}
                    onChange={(e) => setStoreAddress(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Low Stock Alert</label>
                  <Input
                    type="number"
                    min={0}
                    step={1}
                    value={lowStockThreshold}
                    onChange={(e) => setLowStockThreshold(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Reorder Level</label>
                  <Input
                    type="number"
                    min={0}
                    step={1}
                    value={reorderLevel}
                    onChange={(e) => setReorderLevel(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Receipt Width</label>
                  <Select
                    value={receiptWidth}
                    onChange={(e) =>
                      setReceiptWidth(e.target.value as ReceiptPaperWidth)
                    }
                  >
                    <option value="80mm">80mm Thermal</option>
                    <option value="58mm">58mm Compact</option>
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium">Receipt Footer</label>
                <Input
                  value={receiptFooter}
                  onChange={(e) => setReceiptFooter(e.target.value)}
                />
              </div>

              <div className="flex flex-wrap gap-2 pt-2">
                <Button type="submit">Save Settings</Button>
                <Button type="button" variant="secondary" onClick={handleReset}>
                  Restore Defaults
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>System Diagnostics</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted">Neon PostgreSQL</span>
              <Badge
                variant={sysInfo?.databaseConnected ? "success" : "warning"}
              >
                {sysInfo
                  ? sysInfo.databaseConnected
                    ? "Connected"
                    : "Unavailable"
                  : "Checking…"}
              </Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted">Email (SMTP)</span>
              <Badge variant={sysInfo?.smtpConfigured ? "success" : "secondary"}>
                {sysInfo?.smtpConfigured ? "Configured" : "Console fallback"}
              </Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted">Business Timezone</span>
              <span className="font-mono text-xs">
                {sysInfo?.timeZone ?? "Africa/Dar_es_Salaam"}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted">Currency</span>
              <span className="font-mono text-xs">TZS (Tanzanian Shilling)</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted">Runtime</span>
              <span className="font-mono text-xs">
                {sysInfo?.nodeEnv ?? "production"}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
