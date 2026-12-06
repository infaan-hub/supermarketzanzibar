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
