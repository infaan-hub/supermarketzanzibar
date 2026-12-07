"use client";

import { Suspense, use, useEffect, useState } from "react";
import Link from "next/link";
import { LoginForm } from "@/components/auth/login-form";
import { MarketplaceMark } from "@/components/ui/icons";
import { fetchPublicSupermarket, loginRequest } from "@/lib/api";
import type { PublicSupermarket } from "@/types/api";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; supermarket: PublicSupermarket }
  | { status: "missing" }
  | { status: "error" };

function StoreLogin({ supermarketId }: { supermarketId: string }) {
  const [state, setState] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    if (!/^\d+$/.test(supermarketId)) {
      setState({ status: "missing" });
      return;
    }
    fetchPublicSupermarket(supermarketId)
      .then((res) => {
        if (!cancelled) setState({ status: "ready", supermarket: res.supermarket });
      })
      .catch((err) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : "";
        setState({
          status: /not found/i.test(message) ? "missing" : "error",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [supermarketId]);

  if (state.status === "loading") {
    return (
      <div className="flex min-h-[84vh] items-center justify-center px-4 py-10">
        <p className="text-sm text-muted">Loading…</p>
      </div>
    );
  }

  if (state.status === "missing" || state.status === "error") {
    return (
      <div className="flex min-h-[84vh] items-center justify-center px-4 py-10">
        <div className="w-full max-w-[380px] space-y-5 rounded-lg border border-border bg-white p-6 text-center shadow-card">
          <h1 className="text-base font-semibold text-foreground">
            {state.status === "missing"
              ? "Supermarket not found"
              : "Unable to load this supermarket"}
          </h1>
          <p className="text-sm text-muted">
            {state.status === "missing"
              ? "This sign-in page does not belong to a registered supermarket. Choose your supermarket to continue."
              : "Please check your connection and try again from the supermarket picker."}
          </p>
          <Link
            href="/"
            className="inline-block rounded-md bg-[#171717] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#262626]"
          >
            Choose your supermarket
          </Link>
        </div>
      </div>
    );
  }

  const { supermarket } = state;
  const descriptionParts = [
    supermarket.location || null,
    "Managers and marketmasters assigned to this supermarket only.",
  ].filter(Boolean);

  return (
    <LoginForm
      heading={`Sign in to ${supermarket.name}`}
      description={descriptionParts.join(" · ")}
      submit={(username, password) => loginRequest(username, password, supermarket.id)}
      extra={
        <div className="mb-4 flex justify-center">
          {supermarket.image_available && supermarket.image_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={supermarket.image_url}
              alt={supermarket.name}
              className="h-11 w-11 rounded-full object-cover"
            />
          ) : (
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#FCFAEE]">
              <MarketplaceMark className="h-6 w-auto max-w-[80%]" />
            </span>
          )}
        </div>
      }
    />
  );
}

export default function StoreLoginPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  return (
    <Suspense fallback={null}>
      <StoreLogin supermarketId={id} />
    </Suspense>
  );
}
