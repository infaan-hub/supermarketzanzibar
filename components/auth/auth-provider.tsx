"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import type { AuthUser } from "@/types/api";
import {
  AUTH_CHANGE_EVENT,
  clearAccessToken,
  getAccessToken,
  markSessionEnded,
  setAccessToken,
} from "@/lib/auth/client";
import {
  adminCanonicalRedirect,
  canAccessPath,
  isAdminRole,
  isManagerOnlyRole,
  isMarketMasterRole,
  isPublicPath,
  loginPathForPath,
  loginPathForRole,
  managerCanonicalRedirect,
  marketCanonicalRedirect,
  normalizeRole,
} from "@/lib/auth/roles";
import {
  ApiError,
  fetchMe,
  logoutRequest,
  refreshAccessToken,
} from "@/lib/api";
import { AppLoading } from "@/components/ui/app-loading";

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  isAuthenticated: boolean;
  setSession: (accessToken: string, user: AuthUser) => void;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = React.useState<AuthUser | null>(null);
  const [loading, setLoading] = React.useState(true);
  // One-off post-logout redirect (e.g. background subscription expiry →
  // the staff member's own supermarket login, not the root picker).
  const loginRedirectRef = React.useRef<string | null>(null);

  const hydrate = React.useCallback(async () => {
    const hadToken = Boolean(getAccessToken());
    try {
      const existingToken = getAccessToken();
      if (!existingToken) {
        const refreshed = await refreshAccessToken();
        if (!refreshed?.access) {
          setUser(null);
          return;
        }
        if (refreshed.user) {
          setUser(refreshed.user);
          return;
        }
      }

      const { user: me } = await fetchMe();
      setUser(me);
    } catch (err) {
      // A previously signed-in session that no longer validates (account
      // disabled, role changed, or subscription ended) gets an explanation
      // on the sign-in page — the server's subscription detail when given.
      if (hadToken) {
        const detailText = err instanceof ApiError ? err.message : "";
        const detail =
          detailText.toLowerCase().includes("subscription") ||
          detailText.toLowerCase().includes("locked")
            ? detailText
            : undefined;
        markSessionEnded(detail);
      }
      clearAccessToken();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void hydrate();
  }, [hydrate]);

  React.useEffect(() => {
    const syncOnStorage = () => {
      if (!getAccessToken()) {
        setUser(null);
      }
    };
    window.addEventListener("storage", syncOnStorage);
    window.addEventListener(AUTH_CHANGE_EVENT, syncOnStorage);
    return () => {
      window.removeEventListener("storage", syncOnStorage);
      window.removeEventListener(AUTH_CHANGE_EVENT, syncOnStorage);
    };
  }, []);

  // Background subscription check for store staff: re-validate the
  // session with the server every 12 hours and whenever the app
  // resumes, so access ends as soon as the supermarket subscription
  // lapses (not only at the next sign-in). The server gates fetchMe and
  // token refresh on the subscription window; network errors keep the
  // session and retry on the next tick.
  const userId = user?.id;
  const userRole = user?.role;
  const userSupermarketId = user?.supermarket_id;
  React.useEffect(() => {
    if (loading || !userId) return;
    const role = normalizeRole(userRole);
    if (role !== "manager" && role !== "marketmaster") return;

    let cancelled = false;
    const checkSubscription = async () => {
      try {
        const { user: me } = await fetchMe();
        if (!cancelled) setUser(me);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) {
          const detail = err.message;
          markSessionEnded(
            detail.toLowerCase().includes("subscription") ||
              detail.toLowerCase().includes("locked")
              ? detail
              : "Your supermarket subscription is not active. Please sign in again after your administrator renews it.",
          );
          loginRedirectRef.current = loginPathForRole(
            userRole,
            userSupermarketId,
          );
          clearAccessToken();
          setUser(null);
        }
      }
    };

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void checkSubscription();
    }, 12 * 60 * 60 * 1000);
    const onResume = () => {
      if (document.visibilityState === "visible") void checkSubscription();
    };
    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("focus", onResume);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("focus", onResume);
    };
  }, [loading, userId, userRole, userSupermarketId]);

  React.useEffect(() => {
    if (loading) return;
    if (isPublicPath(pathname)) return;

    if (!user) {
      const nextParam =
        pathname && pathname !== "/"
          ? `?next=${encodeURIComponent(pathname)}`
          : "";
      const target = loginRedirectRef.current ?? loginPathForPath(pathname);
      loginRedirectRef.current = null;
      router.replace(`${target}${nextParam}`);
      return;
    }

    // Keep all Admin pages strictly under `/admin/*` (preserving query params).
    if (isAdminRole(user.role)) {
      const adminTarget = adminCanonicalRedirect(pathname);
      if (adminTarget) {
        const search =
          typeof window !== "undefined" ? window.location.search : "";
        router.replace(`${adminTarget}${search}`);
        return;
      }
    }

    // Keep all Manager pages strictly under `/manager/*` (preserving query params).
    if (isManagerOnlyRole(user.role)) {
      const managerTarget = managerCanonicalRedirect(pathname);
      if (managerTarget) {
        const search =
          typeof window !== "undefined" ? window.location.search : "";
        router.replace(`${managerTarget}${search}`);
        return;
      }
    }

    // Keep all MarketMaster pages strictly under `/market/*` (preserving query params).
    if (isMarketMasterRole(user.role)) {
      const marketTarget = marketCanonicalRedirect(pathname);
      if (marketTarget) {
        const search =
          typeof window !== "undefined" ? window.location.search : "";
        router.replace(`${marketTarget}${search}`);
        return;
      }
    }

    if (!canAccessPath(user.role, pathname)) {
      router.replace("/unauthorized");
    }
  }, [loading, pathname, router, user]);

  const setSession = React.useCallback((accessToken: string, nextUser: AuthUser) => {
    setAccessToken(accessToken);
    setUser(nextUser);
    setLoading(false);
  }, []);

  const refreshUser = React.useCallback(async () => {
    try {
      const { user: me } = await fetchMe();
      setUser(me);
    } catch {
      clearAccessToken();
      setUser(null);
    }
  }, []);

  const logout = React.useCallback(async () => {
    const loginTarget = loginPathForRole(user?.role, user?.supermarket_id);
    await logoutRequest();
    setUser(null);
    router.replace(loginTarget);
  }, [router, user]);

  const value = React.useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      isAuthenticated: Boolean(user),
      setSession,
      refreshUser,
      logout,
    }),
    [user, loading, setSession, refreshUser, logout],
  );

  // Prevent flashing protected UI while checking auth or redirecting.
  const waitingForGuard =
    !isPublicPath(pathname) &&
    (loading ||
      !user ||
      !canAccessPath(user.role, pathname) ||
      (isAdminRole(user.role) && adminCanonicalRedirect(pathname) !== null) ||
      (isManagerOnlyRole(user.role) &&
        managerCanonicalRedirect(pathname) !== null) ||
      (isMarketMasterRole(user.role) &&
        marketCanonicalRedirect(pathname) !== null));

  return (
    <AuthContext.Provider value={value}>
      {waitingForGuard ? <AppLoading /> : children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider />.");
  }
  return ctx;
}
