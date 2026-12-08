// Manager settings (`/manager/setting`): the manager's own store account
// (name read-only; phone, location, and store image editable — every
// change notifies administrators), the Store Subscription window, the
// store's manager/marketmaster accounts (read-only), and the store
// gateway (QR sign-in pass for this store).

"use client";

import { useEffect, useRef, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { StoreGateway } from "@/components/store/store-gateway";
import {
  deleteSupermarketImage,
  fetchMyStoreAccounts,
  fetchMySupermarket,
  updateMySupermarket,
  uploadSupermarketImage,
} from "@/lib/api";
import { roleLabel } from "@/lib/auth/roles";
import {
  effectiveSubscriptionEnd,
  subscriptionStatus,
} from "@/lib/subscription";
import { formatBusinessDateTime } from "@/lib/format";
import type {
  MyStoreAccountMember,
  MyStoreAccountsResponse,
  Supermarket,
} from "@/types/api";

export default function ManagerSettingPage() {
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [supermarket, setSupermarket] = useState<Supermarket | null>(null);
  const [accounts, setAccounts] = useState<MyStoreAccountsResponse | null>(
    null,
  );
  const [loaded, setLoaded] = useState(false);
  const [phone, setPhone] = useState("");
  const [location, setLocation] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [removingImage, setRemovingImage] = useState(false);
  const [imageBust, setImageBust] = useState("");

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetchMySupermarket().catch(() => null),
      fetchMyStoreAccounts().catch(() => null),
    ]).then(([store, team]) => {
      if (cancelled) return;
      setSupermarket(store);
      setAccounts(team);
      if (store) {
        setPhone(store.phone);
        setLocation(store.location);
      }
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function refreshStore() {
    const fresh = await fetchMySupermarket().catch(() => null);
    if (fresh) {
      setSupermarket(fresh);
      setPhone(fresh.phone);
      setLocation(fresh.location);
      setImageBust(String(Date.now()));
    }
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    if (!supermarket || saving) return;
    setSaveError(null);
    setSaving(true);
    try {
      const updated = await updateMySupermarket({
        phone: phone.trim(),
        location: location.trim(),
      });
      setSupermarket(updated);
      toast.success(
        "Store details saved. Administrators have been notified.",
      );
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : "Unable to save store details.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleUploadImage(file: File) {
    if (!supermarket || uploadingImage) return;
    setUploadingImage(true);
    try {
      await uploadSupermarketImage(supermarket.id, file);
      await refreshStore();
      toast.success("Store image updated. Administrators have been notified.");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Unable to update store image.",
      );
    } finally {
      setUploadingImage(false);
    }
  }

  async function handleRemoveImage() {
    if (!supermarket || removingImage) return;
    setRemovingImage(true);
    try {
      await deleteSupermarketImage(supermarket.id);
      await refreshStore();
      toast.success("Store image removed. Administrators have been notified.");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Unable to remove store image.",
      );
    } finally {
      setRemovingImage(false);
    }
  }

  const dirty =
    supermarket !== null &&
    (phone.trim() !== supermarket.phone ||
      location.trim() !== supermarket.location);

  const subscriptionWindow = {
    startAt: supermarket?.subscriptionStartAt
      ? new Date(supermarket.subscriptionStartAt)
      : null,
    endAt: supermarket?.subscriptionEndAt
      ? new Date(supermarket.subscriptionEndAt)
      : null,
    bonusDays: supermarket?.subscriptionBonusDays ?? 0,
  };
  const subStatus = subscriptionStatus(subscriptionWindow);
  const subEffectiveEnd = effectiveSubscriptionEnd(
    subscriptionWindow.endAt,
    subscriptionWindow.bonusDays,
  );
  const subDaysLeft = subEffectiveEnd
    ? Math.ceil((subEffectiveEnd.getTime() - Date.now()) / 86_400_000)
    : null;
  const subStatusLabel =
    subStatus === "active"
      ? "Active"
      : subStatus === "scheduled"
        ? "Not started"
        : subStatus === "ended"
          ? "Ended"
          : "Not set";
  const subBadgeVariant =
    subStatus === "active"
      ? "success"
      : subStatus === "scheduled"
        ? "warning"
        : subStatus === "ended"
          ? "danger"
          : "secondary";

  const storeImageUrl =
    supermarket?.image_url &&
    `${supermarket.image_url}${imageBust ? `&b=${encodeURIComponent(imageBust)}` : ""}`;

  return (
    <div className="mx-auto max-w-[1040px] space-y-2.5 sm:space-y-4 lg:space-y-6">
      <PageHeader
        title="Store Settings"
        description="Your store account, subscription, team accounts, and sign-in gateway."
      />

      {!loaded ? (
        <p className="text-[11px] text-muted sm:text-xs">Loading store settings…</p>
      ) : !supermarket ? (
        <Card>
          <CardContent className="p-2.5 text-[11px] leading-snug text-muted sm:p-4 sm:text-xs lg:p-5">
            No store is assigned to this account. Ask an administrator to
            assign your account to a store.
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Store account */}
          <Card>
            <CardHeader className="p-2.5 pb-1 sm:p-4 sm:pb-1.5 lg:p-5">
              <CardTitle className="text-xs sm:text-sm lg:text-[15px]">
                Store Account
              </CardTitle>
            </CardHeader>
            <CardContent className="p-2.5 pt-0 sm:p-4 lg:p-5">
              <form onSubmit={handleSave} className="space-y-2 sm:space-y-3 lg:space-y-4">
                {saveError && (
                  <div className="rounded-md border border-danger/20 bg-danger/10 p-2 text-[10px] text-danger sm:p-2.5 sm:text-xs">
                    {saveError}
                  </div>
                )}

                <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-2 sm:gap-3">
                    {storeImageUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={storeImageUrl}
                        alt={supermarket.name}
                        className="h-12 w-12 shrink-0 rounded-full border border-white/10 object-cover sm:h-14 sm:w-14"
                      />
                    ) : (
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-white/10 bg-[#1c1c1e] text-sm font-bold text-white sm:h-14 sm:w-14">
                        {supermarket.name.slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div>
                      <p className="text-[10px] font-medium sm:text-xs">Store Image</p>
                      <p className="text-[10px] leading-snug text-muted sm:text-[11px]">
                        JPG, PNG, WebP, or GIF, up to 5 MB.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      className="sr-only"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file) void handleUploadImage(file);
                      }}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-7 px-2.5 text-[11px] sm:h-8"
                      isLoading={uploadingImage}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      {supermarket.image_available ? "Change Image" : "Add Image"}
                    </Button>
                    {supermarket.image_available && (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        className="h-7 px-2.5 text-[11px] sm:h-8"
                        isLoading={removingImage}
                        onClick={() => void handleRemoveImage()}
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                </div>

                <div className="space-y-1 sm:space-y-1.5">
                  <label className="text-[10px] font-medium sm:text-xs lg:text-sm">
                    Store Name
                  </label>
                  <Input
                    value={supermarket.name}
                    disabled
                    aria-readonly="true"
                    className="h-8 cursor-not-allowed px-3 text-xs opacity-70 sm:h-10 sm:px-4 sm:text-sm lg:h-9"
                  />
                  <p className="text-[10px] leading-snug text-muted">
                    The store name can only be changed by an administrator.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3">
                  <div className="space-y-1 sm:space-y-1.5">
                    <label className="text-[10px] font-medium sm:text-xs lg:text-sm">
                      Phone Number
                    </label>
                    <Input
                      value={phone}
                      className="h-8 px-3 text-xs sm:h-10 sm:px-4 sm:text-sm lg:h-9"
                      onChange={(e) => setPhone(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1 sm:space-y-1.5">
                    <label className="text-[10px] font-medium sm:text-xs lg:text-sm">
                      Location
                    </label>
                    <Input
                      value={location}
                      className="h-8 px-3 text-xs sm:h-10 sm:px-4 sm:text-sm lg:h-9"
                      onChange={(e) => setLocation(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[10px] leading-snug text-muted">
                    Any change here notifies the administrators.
                  </p>
                  <Button
                    type="submit"
                    size="sm"
                    className="h-7 px-3 text-[11px] sm:h-8"
                    disabled={!dirty}
                    isLoading={saving}
                  >
                    Save Changes
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* Store subscription */}
          <Card>
            <CardHeader className="p-2.5 pb-1 sm:p-4 sm:pb-1.5 lg:p-5">
              <CardTitle className="text-xs sm:text-sm lg:text-[15px]">
                Store Subscription
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1.5 p-2.5 pt-0 text-[10px] leading-snug sm:space-y-2 sm:p-4 lg:p-5 lg:text-sm">
              <p className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <Badge variant={subBadgeVariant}>{subStatusLabel}</Badge>
                <span className="text-muted">{supermarket.name}</span>
                {subStatus === "active" && subDaysLeft !== null && (
                  <span className="text-muted">· {subDaysLeft} day(s) left</span>
                )}
              </p>
              <p>
                <span className="text-muted">Subscription starts:</span>{" "}
                <span className="font-medium text-foreground">
                  {subscriptionWindow.startAt
                    ? formatBusinessDateTime(subscriptionWindow.startAt)
                    : "Not set"}
                </span>
              </p>
              <p>
                <span className="text-muted">End of subscription:</span>{" "}
                <span className="font-medium text-foreground">
                  {subscriptionWindow.endAt
                    ? formatBusinessDateTime(subscriptionWindow.endAt)
                    : "Not set"}
                </span>
              </p>
              <p>
                <span className="text-muted">End of bonus:</span>{" "}
                <span className="font-medium text-foreground">
                  {subEffectiveEnd
                    ? formatBusinessDateTime(subEffectiveEnd)
                    : "Not set"}
                  {subscriptionWindow.bonusDays > 0
                    ? ` (+${subscriptionWindow.bonusDays} bonus day(s))`
                    : ""}
                </span>
              </p>
            </CardContent>
          </Card>

          {/* Store accounts (team) */}
          <Card>
            <CardHeader className="p-2.5 pb-1 sm:p-4 sm:pb-1.5 lg:p-5">
              <CardTitle className="text-xs sm:text-sm lg:text-[15px]">
                Store Accounts
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 p-2.5 pt-0 sm:p-4 lg:p-5">
              <TeamGroup
                title={`Managers${accounts ? ` (${accounts.managers.length})` : ""}`}
                members={accounts?.managers ?? []}
                emptyText="No manager accounts for this store."
              />
              <TeamGroup
                title={`MarketMasters${accounts ? ` (${accounts.marketmasters.length})` : ""}`}
                members={accounts?.marketmasters ?? []}
                emptyText="No marketmaster accounts for this store."
              />
            </CardContent>
          </Card>

          {/* Store gateway */}
          <StoreGateway store={supermarket} />
        </>
      )}
    </div>
  );
}

function TeamGroup({
  title,
  members,
  emptyText,
}: {
  title: string;
  members: MyStoreAccountMember[];
  emptyText: string;
}) {
  return (
    <div className="space-y-1.5">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted sm:text-[11px]">
        {title}
      </p>
      {members.length === 0 ? (
        <p className="text-[10px] leading-snug text-muted sm:text-xs">{emptyText}</p>
      ) : (
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 sm:gap-2">
          {members.map((member) => (
            <div
              key={member.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-white/[0.03] px-2.5 py-2"
            >
              <div className="min-w-0">
                <p className="truncate text-[11px] font-semibold text-foreground sm:text-xs">
                  {member.full_name || member.username}
                  {member.is_current_user && (
                    <span className="ml-1.5 rounded-full bg-primary/20 px-1.5 py-0.5 text-[9px] font-bold text-primary">
                      You
                    </span>
                  )}
                </p>
                <p className="truncate text-[10px] text-muted">
                  @{member.username} · {roleLabel(member.role)}
                  {member.phone ? ` · ${member.phone}` : ""}
                </p>
              </div>
              <Badge variant={member.is_active ? "success" : "secondary"}>
                {member.is_active ? "Active" : "Disabled"}
              </Badge>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
