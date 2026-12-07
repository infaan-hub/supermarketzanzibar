"use client";

// Glassy bottom navigation bar shown only when the app runs installed
// (standalone PWA on Android/iOS) at phone/tablet widths: Home, POS,
// Products, and Profile (with the signed-in user's photo). In a normal
// browser tab it never renders — the sidebar/header remain the navigation.

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import { HomeIcon, MonitorIcon, PackageIcon } from "@/components/ui/icons";
import { canAccessPath, portalHref } from "@/lib/auth/roles";
import { isStandaloneDisplay } from "@/lib/push-client";
import { cn } from "@/lib/utils";

/** True in installed-app (standalone) mode at phone/tablet widths. */
export function useAppNavBarShown(): boolean {
  const [shown, setShown] = React.useState(false);

  React.useEffect(() => {
    const standaloneQuery = window.matchMedia("(display-mode: standalone)");
    const mobileQuery = window.matchMedia("(max-width: 1023px)");
    const sync = () =>
      setShown(
        (standaloneQuery.matches || isStandaloneDisplay()) &&
          mobileQuery.matches,
      );
    sync();
    standaloneQuery.addEventListener("change", sync);
    mobileQuery.addEventListener("change", sync);
    return () => {
      standaloneQuery.removeEventListener("change", sync);
      mobileQuery.removeEventListener("change", sync);
    };
  }, []);

  return shown;
}

type NavBarKind = "home" | "pos" | "products" | "profile";

interface NavBarItem {
  href: string;
  label: string;
  kind: NavBarKind;
  exact?: boolean;
}

export function AppNavBar({ onNavigate }: { onNavigate?: () => void }) {
  const shown = useAppNavBarShown();
  const pathname = usePathname();
  const { user } = useAuth();

  if (!shown || !user) return null;

  const homeHref = portalHref(user.role, "/dashboard");
  const posHref = portalHref(user.role, "/pos");
  const productsHref = portalHref(user.role, "/products");
  const profileHref = portalHref(user.role, "/profile");
  const initials = (user.full_name || user.username).slice(0, 2).toUpperCase();

  const items: NavBarItem[] = [
    { href: homeHref, label: "Home", kind: "home", exact: true },
    ...(canAccessPath(user.role, "/pos")
      ? [{ href: posHref, label: "POS", kind: "pos" as const }]
      : []),
    { href: productsHref, label: "Products", kind: "products" },
    { href: profileHref, label: "Profile", kind: "profile" },
  ];

  const isActive = (item: NavBarItem) =>
    item.exact
      ? pathname === item.href
      : pathname === item.href || pathname.startsWith(`${item.href}/`);

  const renderIcon = (item: NavBarItem, active: boolean) => {
    switch (item.kind) {
      case "home":
        return <HomeIcon className="h-6 w-6" />;
      case "pos":
        return <MonitorIcon className="h-6 w-6" />;
      case "products":
        return <PackageIcon className="h-6 w-6" />;
      case "profile":
        return user.profile_image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={user.profile_image_url}
            alt=""
            className={cn(
              "h-6 w-6 rounded-full object-cover ring-2",
              active ? "ring-[#4CAF50]" : "ring-white/25",
            )}
          />
        ) : (
          <span
            className={cn(
              "flex h-6 w-6 items-center justify-center rounded-full bg-[#4CAF50] text-[9px] font-bold text-white ring-2",
              active ? "ring-[#4CAF50]" : "ring-white/25",
            )}
          >
            {initials}
          </span>
        );
    }
  };

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 print:hidden">
      <nav
        aria-label="App navigation"
        className="border-t border-white/10 bg-[#141416]/70 shadow-[0_-8px_30px_rgba(0,0,0,0.35)] backdrop-blur-xl backdrop-saturate-150"
      >
        <div className="mx-auto flex w-full max-w-md items-stretch justify-around px-2 pb-[env(safe-area-inset-bottom)]">
          {items.map((item) => {
            const active = isActive(item);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-w-16 flex-col items-center gap-0.5 px-3 pt-2 pb-1.5 text-[10px] transition-colors",
                  active
                    ? "font-semibold text-[#4CAF50]"
                    : "text-white/60 hover:text-white",
                )}
              >
                <span className="flex h-6 items-center justify-center">
                  {renderIcon(item, active)}
                </span>
                {item.label}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
