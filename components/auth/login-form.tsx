"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { MarketplaceMark } from "@/components/ui/icons";
import { useAuth } from "@/components/auth/auth-provider";
import { consumeSessionEndedMessage } from "@/lib/auth/client";
import {
  canAccessPath,
  defaultHomeForRole,
  portalHref,
} from "@/lib/auth/roles";
import type { LoginResponse } from "@/types/api";

/**
 * Shared sign-in form for the scoped login pages: each supermarket's
 * `/login/<id>` page and the administrator `/admin-admin/login` page. The
 * `submit` callback performs the scoped credential check server-side.
 */
export function LoginForm({
  heading,
  description,
  submit,
  extra,
  showStoreChooser = true,
}: {
  heading: string;
  description?: string;
  submit: (username: string, password: string) => Promise<LoginResponse>;
  extra?: React.ReactNode;
  /** Store login pages hide the footer link back to the store picker. */
  showStoreChooser?: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setSession, user } = useAuth();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sessionEnded, setSessionEnded] = useState<string | null>(null);

  useEffect(() => {
    setSessionEnded(consumeSessionEndedMessage());
  }, []);

  const rawNext = searchParams.get("next") || "";
  const safeNext =
    rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "";

  function resolveLanding(role: string): string {
    if (safeNext && canAccessPath(role, safeNext)) {
      const rolePath = portalHref(role, safeNext);
      if (canAccessPath(role, rolePath)) return rolePath;
      return safeNext;
    }
    return defaultHomeForRole(role);
  }

  useEffect(() => {
    if (user) {
      router.replace(resolveLanding(user.role));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router, safeNext, user]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!username.trim() || !password) {
      setError("Enter both username (or email) and password.");
      return;
    }

    setLoading(true);
    try {
      const data = await submit(username.trim(), password);
      setSession(data.access, data.user);
      router.replace(resolveLanding(data.user.role));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid credentials.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-[84vh] items-center justify-center px-4 py-10">
      <div className="w-full max-w-[380px] space-y-6">
        <div className="space-y-3 text-center">
          <Link
            href="/"
            className="inline-flex items-center gap-3 text-foreground"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#FCFAEE]">
              <MarketplaceMark className="h-5 w-auto max-w-[80%]" />
            </span>
            <span className="font-display text-lg font-extrabold tracking-tight text-white">
              Marketplace
            </span>
          </Link>
          <div className="space-y-1">
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              {heading}
            </h1>
            {description && (
              <p className="text-sm text-muted">{description}</p>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-border bg-white p-6 shadow-card">
          {extra}
          {sessionEnded && (
            <div
              role="alert"
              className="mb-4 rounded-md border border-danger/25 bg-danger-soft px-3 py-2 text-xs text-danger"
            >
              {sessionEnded}
            </div>
          )}
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {error && (
              <div
                role="alert"
                className="rounded-md border border-danger/25 bg-danger-soft px-3 py-2 text-xs text-danger"
              >
                {error}
              </div>
            )}
            <div className="space-y-1.5">
              <label
                htmlFor="username"
                className="text-xs font-medium text-foreground"
              >
                Username or email
              </label>
              <Input
                id="username"
                name="username"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="name@example.com"
                required
                autoFocus
              />
            </div>
            <div className="space-y-1.5">
              <label
                htmlFor="password"
                className="text-xs font-medium text-foreground"
              >
                Password
              </label>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                required
              />
            </div>
            <Button
              type="submit"
              size="lg"
              className="w-full"
              isLoading={loading}
            >
              Sign in
            </Button>
          </form>
        </div>

        {showStoreChooser && (
          <p className="text-center text-xs text-muted">
            <Link
              href="/"
              className="font-medium text-foreground hover:text-primary hover:underline"
            >
              Choose your store
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}
