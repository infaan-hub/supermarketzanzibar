// Admin supermarket registry (`/admin/supermarket`).
//
// Register supermarkets (name, location, phone, image); each supermarket
// carries up to 2 manager and 3 marketmaster accounts, managed from its
// detail page.

"use client";

import { useCallback, useEffect, useState } from "react";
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
  createSupermarket,
  deleteSupermarket,
  fetchSupermarkets,
  uploadSupermarketImage,
} from "@/lib/api";
import type { Supermarket } from "@/types/api";

export default function AdminSupermarketsPage() {
  const [supermarkets, setSupermarkets] = useState<Supermarket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [phone, setPhone] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async (query: string) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetchSupermarkets(query || undefined);
      setSupermarkets(response.supermarkets);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load supermarkets.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(search), 250);
    return () => window.clearTimeout(timer);
  }, [load, search]);

  function handleImageChange(file: File | null) {
    setImageFile(file);
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    setImagePreview(file ? URL.createObjectURL(file) : null);
  }

  async function handleRegister(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setFormError(null);
    try {
      const created = await createSupermarket({
        name: name.trim(),
        location: location.trim(),
        phone: phone.trim(),
      });
      if (imageFile) {
        await uploadSupermarketImage(created.id, imageFile);
      }
      setName("");
      setLocation("");
      setPhone("");
      handleImageChange(null);
      setShowForm(false);
      await load(search);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Unable to register supermarket.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(supermarket: Supermarket) {
    if (
      !window.confirm(
        `Remove supermarket "${supermarket.name}"? This cannot be undone.`,
      )
    ) {
      return;
    }
    try {
      await deleteSupermarket(supermarket.id);
      await load(search);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to remove supermarket.",
      );
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-6">
      <PageHeader
        title="Supermarkets"
        description="Registered supermarkets and their manager / marketmaster accounts."
        actions={
          <Button onClick={() => setShowForm((value) => !value)}>
            {showForm ? "Close form" : "Register supermarket"}
          </Button>
        }
      />

      {showForm && (
        <Card>
          <CardHeader>
            <CardTitle>Register supermarket</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleRegister} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <label htmlFor="sm-name" className="text-xs font-medium text-muted">
                    Supermarket name
                  </label>
                  <Input
                    id="sm-name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="e.g. Stone Town Supermarket"
                    required
                    autoComplete="off"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="sm-location" className="text-xs font-medium text-muted">
                    Location
                  </label>
                  <Input
                    id="sm-location"
                    value={location}
                    onChange={(event) => setLocation(event.target.value)}
                    placeholder="e.g. Stone Town, Zanzibar"
                    required
                    autoComplete="off"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="sm-phone" className="text-xs font-medium text-muted">
                    Phone number
                  </label>
                  <Input
                    id="sm-phone"
                    value={phone}
                    onChange={(event) => setPhone(event.target.value)}
                    placeholder="e.g. +255 77 000 0000"
                    required
                    autoComplete="off"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="sm-image" className="text-xs font-medium text-muted">
                  Supermarket image (optional)
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <Input
                    id="sm-image"
                    type="file"
                    accept="image/*"
                    onChange={(event) =>
                      handleImageChange(event.target.files?.[0] ?? null)
                    }
                    className="max-w-xs"
                  />
                  {imagePreview && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={imagePreview}
                      alt="Supermarket preview"
                      className="h-14 w-20 rounded-lg object-cover"
                    />
                  )}
                </div>
              </div>

              {formError && (
                <p role="alert" className="text-sm text-danger">
                  {formError}
                </p>
              )}

              <Button type="submit" isLoading={submitting}>
                Register supermarket
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      <Input
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder="Search by name, location, or phone…"
        aria-label="Search supermarkets"
        className="max-w-md"
      />

      {loading && supermarkets.length === 0 ? (
        <SkeletonText lines={5} />
      ) : error ? (
        <Card>
          <CardContent className="space-y-3 p-6 text-center">
            <p className="text-sm text-danger">{error}</p>
            <Button variant="secondary" onClick={() => void load(search)}>
              Try again
            </Button>
          </CardContent>
        </Card>
      ) : supermarkets.length === 0 ? (
        <EmptyState
          title="No supermarkets yet"
          description="Register your first supermarket to start assigning manager and marketmaster accounts."
          action={
            <Button onClick={() => setShowForm(true)}>
              Register supermarket
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {supermarkets.map((supermarket) => {
            const staffAssigned =
              supermarket.managersCount + supermarket.marketmastersCount;
            return (
              <Card key={supermarket.id} className="overflow-hidden">
                {supermarket.image_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={supermarket.image_url}
                    alt={supermarket.name}
                    className="h-40 w-full object-cover"
                  />
                ) : (
                  <div className="flex h-40 items-center justify-center bg-surface-subtle text-muted">
                    <SupermarketLogoIcon className="h-12 w-12" />
                  </div>
                )}
                <CardContent className="space-y-3 p-4">
                  <div>
                    <p className="font-display text-base font-semibold text-foreground">
                      {supermarket.name}
                    </p>
                    <p className="text-xs text-muted">
                      {supermarket.location} · {supermarket.phone}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant="secondary">
                      Managers {supermarket.managersCount}/
                      {supermarket.managerLimit}
                    </Badge>
                    <Badge variant="secondary">
                      Marketmasters {supermarket.marketmastersCount}/
                      {supermarket.marketmasterLimit}
                    </Badge>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <Link href={`/admin/supermarket/${supermarket.id}`}>
                      <Button size="sm">Manage staff</Button>
                    </Link>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={staffAssigned > 0}
                      title={
                        staffAssigned > 0
                          ? "Unassign its staff accounts first"
                          : undefined
                      }
                      onClick={() => void handleDelete(supermarket)}
                    >
                      Remove
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
