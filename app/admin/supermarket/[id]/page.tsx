// Admin supermarket detail (`/admin/supermarket/[id]`).
//
// Shows one supermarket with its staff roster: up to 2 manager accounts and
// 3 marketmaster accounts. New accounts are registered directly under this
// supermarket; seats free up when an account is unassigned or deactivated.

"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { SkeletonText } from "@/components/ui/skeleton";
import { SupermarketLogoIcon } from "@/components/ui/icons";
import {
  createUser,
  fetchSupermarket,
  updateSupermarket,
  updateUser,
} from "@/lib/api";
import type { Supermarket, SupermarketStaffMember } from "@/types/api";
import { formatBusinessDateTime } from "@/lib/format";
import {
  effectiveSubscriptionEnd,
  subscriptionStatus,
} from "@/lib/subscription";

function StaffSection({
  title,
  role,
  limit,
  members,
  supermarketId,
  onChanged,
}: {
  title: string;
  role: "manager" | "marketmaster";
  limit: number;
  members: SupermarketStaffMember[];
  supermarketId: string;
  onChanged: () => Promise<void>;
}) {
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeCount = members.filter((member) => member.is_active).length;
  const seatsFree = activeCount < limit;

  async function handleAdd(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await createUser({
        username: username.trim(),
        email: email.trim(),
        full_name: fullName.trim(),
        phone: phone.trim(),
        role,
        password,
        supermarketId,
      });
      setUsername("");
      setEmail("");
      setFullName("");
      setPhone("");
      setPassword("");
      await onChanged();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : `Unable to register ${title}.`,
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleUnassign(member: SupermarketStaffMember) {
    if (
      !window.confirm(
        `Unassign ${member.full_name} from this supermarket and deactivate their account? Active manager/marketmaster accounts must belong to a supermarket. You can reactivate them later from Users once reassigned.`,
      )
    ) {
      return;
    }
    try {
      await updateUser(member.id, { supermarketId: null, is_active: false });
      await onChanged();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to unassign account.",
      );
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {title} ({activeCount}/{limit})
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {members.length === 0 ? (
          <p className="text-sm text-muted">
            No {title.toLowerCase()} accounts assigned yet.
          </p>
        ) : (
          <ul className="divide-y divide-border/70">
            {members.map((member) => (
              <li
                key={member.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">
                    {member.full_name}{" "}
                    <span className="text-xs font-normal text-muted">
                      @{member.username}
                    </span>
                  </p>
                  <p className="truncate text-xs text-muted">
                    {member.email} · {member.phone}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Badge variant={member.is_active ? "success" : "secondary"}>
                    {member.is_active ? "Active" : "Inactive"}
                  </Badge>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void handleUnassign(member)}
                  >
                    Unassign
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}

        {seatsFree ? (
          <form
            onSubmit={handleAdd}
            className="space-y-3 border-t border-border/70 pt-4"
          >
            <p className="text-sm font-medium text-foreground">
              Register {title.toLowerCase()} account
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                placeholder="Full name"
                required
                autoComplete="off"
              />
              <Input
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="Username"
                required
                autoComplete="off"
              />
              <Input
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="Email"
                type="email"
                required
                autoComplete="off"
              />
              <Input
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="Phone number"
                required
                autoComplete="off"
              />
              <Input
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Temporary password (8+ characters)"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                className="sm:col-span-2"
              />
            </div>
            <Button type="submit" size="sm" isLoading={busy}>
              Add {title.toLowerCase()}
            </Button>
          </form>
        ) : (
          <p className="border-t border-border/70 pt-4 text-xs text-muted">
            All {limit} {title.toLowerCase()} seats are taken. Unassign or
            deactivate an account to free a seat.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function toDateTimeLocalValue(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function AdminSupermarketDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [supermarket, setSupermarket] = useState<Supermarket | null>(null);
  const [managers, setManagers] = useState<SupermarketStaffMember[]>([]);
  const [marketmasters, setMarketmasters] = useState<SupermarketStaffMember[]>(
    [],
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editName, setEditName] = useState("");
  const [editLocation, setEditLocation] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [subStart, setSubStart] = useState("");
  const [subEnd, setSubEnd] = useState("");
  const [subBonus, setSubBonus] = useState("0");
  const [subSaving, setSubSaving] = useState(false);
  const [subError, setSubError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const detail = await fetchSupermarket(id);
      setSupermarket(detail.supermarket);
      setManagers(detail.managers);
      setMarketmasters(detail.marketmasters);
      setEditName(detail.supermarket.name);
      setEditLocation(detail.supermarket.location);
      setEditPhone(detail.supermarket.phone);
      setSubStart(toDateTimeLocalValue(detail.supermarket.subscriptionStartAt));
      setSubEnd(toDateTimeLocalValue(detail.supermarket.subscriptionEndAt));
      setSubBonus(String(detail.supermarket.subscriptionBonusDays ?? 0));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load supermarket.",
      );
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSaveDetails(event: React.FormEvent) {
    event.preventDefault();
    if (saving || !supermarket) return;
    setSaving(true);
    setEditError(null);
    try {
      await updateSupermarket(supermarket.id, {
        name: editName.trim(),
        location: editLocation.trim(),
        phone: editPhone.trim(),
      });
      await load();
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : "Unable to save changes.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveSubscription(event: React.FormEvent) {
    event.preventDefault();
    if (subSaving || !supermarket) return;

    const bonus = Number(subBonus || "0");
    if (!subStart || !subEnd) {
      setSubError("Set both the subscription start and end dates.");
      return;
    }
    if (!Number.isInteger(bonus) || bonus < 0 || bonus > 3650) {
      setSubError("Bonus days must be a whole number between 0 and 3650.");
      return;
    }

    setSubSaving(true);
    setSubError(null);
    try {
      await updateSupermarket(supermarket.id, {
        subscriptionStartAt: new Date(subStart).toISOString(),
        subscriptionEndAt: new Date(subEnd).toISOString(),
        subscriptionBonusDays: bonus,
      });
      await load();
    } catch (err) {
      setSubError(
        err instanceof Error ? err.message : "Unable to save subscription.",
      );
    } finally {
      setSubSaving(false);
    }
  }

  async function handleClearSubscription() {
    if (!supermarket || subSaving) return;
    if (
      !window.confirm(
        "Remove the subscription window? Managers and marketmasters will be able to sign in without a subscription limit.",
      )
    ) {
      return;
    }
    setSubSaving(true);
    setSubError(null);
    try {
      await updateSupermarket(supermarket.id, {
        subscriptionStartAt: null,
        subscriptionEndAt: null,
        subscriptionBonusDays: 0,
      });
      await load();
    } catch (err) {
      setSubError(
        err instanceof Error ? err.message : "Unable to remove subscription.",
      );
    } finally {
      setSubSaving(false);
    }
  }

  if (loading && !supermarket) {
    return (
      <div className="mx-auto w-full max-w-[1000px] space-y-4">
        <SkeletonText lines={2} className="w-1/3" />
        <SkeletonText lines={8} />
      </div>
    );
  }

  if (!supermarket) {
    return (
      <div className="mx-auto w-full max-w-[1000px] space-y-5">
        <PageHeader title="Supermarket" description="Registered storefront details." />
        <EmptyState
          title="Supermarket unavailable"
          description={error ?? "This supermarket could not be found."}
          action={
            <Link href="/admin/supermarket">
              <Button variant="secondary">Back to supermarkets</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const subscriptionWindow = {
    startAt: supermarket.subscriptionStartAt
      ? new Date(supermarket.subscriptionStartAt)
      : null,
    endAt: supermarket.subscriptionEndAt
      ? new Date(supermarket.subscriptionEndAt)
      : null,
    bonusDays: supermarket.subscriptionBonusDays,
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

  return (
    <div className="mx-auto w-full max-w-[1000px] space-y-6">
      <PageHeader
        title={supermarket.name}
        description={`${supermarket.location} · ${supermarket.phone}`}
        actions={
          <Link href="/admin/supermarket">
            <Button size="sm" variant="secondary">
              All supermarkets
            </Button>
          </Link>
        }
      />

      <Card className="overflow-hidden">
        {supermarket.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={supermarket.image_url}
            alt={supermarket.name}
            className="h-52 w-full object-cover"
          />
        ) : (
          <div className="flex h-40 items-center justify-center bg-surface-subtle text-muted">
            <SupermarketLogoIcon className="h-14 w-14" />
          </div>
        )}
        <CardContent className="space-y-4 p-5">
          <div className="flex flex-wrap gap-1.5">
            <Badge variant="secondary">
              Managers {supermarket.managersCount}/{supermarket.managerLimit}
            </Badge>
            <Badge variant="secondary">
              Marketmasters {supermarket.marketmastersCount}/
              {supermarket.marketmasterLimit}
            </Badge>
          </div>

          <form
            onSubmit={handleSaveDetails}
            className="grid gap-3 border-t border-border/70 pt-4 sm:grid-cols-3"
          >
            <Input
              value={editName}
              onChange={(event) => setEditName(event.target.value)}
              aria-label="Supermarket name"
              required
            />
            <Input
              value={editLocation}
              onChange={(event) => setEditLocation(event.target.value)}
              aria-label="Location"
              required
            />
            <Input
              value={editPhone}
              onChange={(event) => setEditPhone(event.target.value)}
              aria-label="Phone number"
              required
            />
            <div className="flex items-center gap-3 sm:col-span-3">
              <Button type="submit" size="sm" isLoading={saving}>
                Save details
              </Button>
              {editError && (
                <p role="alert" className="text-sm text-danger">
                  {editError}
                </p>
              )}
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Staff subscription</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={subBadgeVariant}>{subStatusLabel}</Badge>
            {subEffectiveEnd && (
              <span className="text-sm text-muted">
                Access until {formatBusinessDateTime(subEffectiveEnd)}
                {supermarket.subscriptionBonusDays > 0
                  ? ` (includes ${supermarket.subscriptionBonusDays} bonus day(s))`
                  : ""}
                {subStatus === "active" && subDaysLeft !== null
                  ? ` · ${subDaysLeft} day(s) left`
                  : ""}
              </span>
            )}
            {subStatus === "not-set" && (
              <span className="text-sm text-muted">
                No window set — managers and marketmasters cannot sign
                in until a subscription is set here.
              </span>
            )}
            {subStatus === "scheduled" && subscriptionWindow.startAt && (
              <span className="text-sm text-muted">
                Starts {formatBusinessDateTime(subscriptionWindow.startAt)}
              </span>
            )}
          </div>

          <form
            onSubmit={handleSaveSubscription}
            className="grid gap-3 border-t border-border/70 pt-4 sm:grid-cols-3"
          >
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-muted">
                Subscription start
              </span>
              <Input
                type="datetime-local"
                value={subStart}
                onChange={(event) => setSubStart(event.target.value)}
                aria-label="Subscription start date"
                required
              />
            </div>
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-muted">
                Subscription end
              </span>
              <Input
                type="datetime-local"
                value={subEnd}
                onChange={(event) => setSubEnd(event.target.value)}
                aria-label="Subscription end date"
                required
              />
            </div>
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-muted">
                Bonus days (offer)
              </span>
              <Input
                type="number"
                min={0}
                max={3650}
                step={1}
                value={subBonus}
                onChange={(event) => setSubBonus(event.target.value)}
                aria-label="Bonus days after subscription end"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
              <Button type="submit" size="sm" isLoading={subSaving}>
                Save subscription
              </Button>
              {(supermarket.subscriptionStartAt ||
                supermarket.subscriptionEndAt) && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={subSaving}
                  onClick={() => void handleClearSubscription()}
                >
                  Remove subscription
                </Button>
              )}
              {subError && (
                <p role="alert" className="text-sm text-danger">
                  {subError}
                </p>
              )}
            </div>
          </form>

          <div className="space-y-1 border-t border-border/70 pt-3 text-sm">
            <p className="flex flex-wrap gap-x-2">
              <span className="text-muted">End of subscription:</span>
              <span className="font-medium text-foreground">
                {subscriptionWindow.endAt
                  ? formatBusinessDateTime(subscriptionWindow.endAt)
                  : "Not set"}
              </span>
            </p>
            <p className="flex flex-wrap gap-x-2">
              <span className="text-muted">End of bonus:</span>
              <span className="font-medium text-foreground">
                {subEffectiveEnd
                  ? formatBusinessDateTime(subEffectiveEnd)
                  : "Not set"}
                {supermarket.subscriptionBonusDays > 0
                  ? ` (+${supermarket.subscriptionBonusDays} bonus day(s))`
                  : ""}
              </span>
            </p>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <StaffSection
          title="Managers"
          role="manager"
          limit={supermarket.managerLimit}
          members={managers}
          supermarketId={supermarket.id}
          onChanged={load}
        />
        <StaffSection
          title="Marketmasters"
          role="marketmaster"
          limit={supermarket.marketmasterLimit}
          members={marketmasters}
          supermarketId={supermarket.id}
          onChanged={load}
        />
      </div>
    </div>
  );
}
