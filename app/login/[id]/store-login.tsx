"use client";

// Client half of the per-supermarket sign-in page (`/login/<id>`): loads
// the supermarket's public display fields and renders its scoped login
// form. The server half (`page.tsx`) generates per-supermarket metadata.

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { LoginForm } from "@/components/auth/login-form";
import { SupermarketOnboarding } from "@/components/onboarding/supermarket-onboarding";
import { rememberSupermarketGateway } from "@/lib/supermarket-links";
import { fetchPublicSupermarket, loginRequest } from "@/lib/api";
import type { PublicSupermarket } from "@/types/api";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; supermarket: PublicSupermarket }
  | { status: "missing" }
  | { status: "error" };

function StoreLogin({ supermarketId }: { supermarketId: string }) {
  const [state, setState] = useState<LoadState>({ status: "loading" });

  // Remember this gateway so the installed app launching at `/` (notably
  // iOS, which may ignore the per-supermarket manifest start_url) goes
  // straight back to this supermarket's onboarding/login.
  useEffect(() => {
    rememberSupermarketGateway(supermarketId);
  }, [supermarketId]);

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
    <>
      <SupermarketOnboarding supermarket={supermarket} />
      <LoginForm
        heading={`Sign in to ${supermarket.name}`}
        description={descriptionParts.join(" · ")}
        submit={(username, password) => loginRequest(username, password, supermarket.id)}
      />
    </>
  );
}

export default function StoreLoginPage({ id }: { id: string }) {
  return (
    <Suspense fallback={null}>
      <StoreLogin supermarketId={id} />
    </Suspense>
  );
}
