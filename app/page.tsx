"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import { AppLoading } from "@/components/ui/app-loading";
import { defaultHomeForRole } from "@/lib/auth/roles";

/**
 * Root entry: signed-in staff land on their portal home; guests go to
 * login. (The public shopping storefront was removed with the customer
 * feature; `/` is a redirector only.)
 */
export default function HomePage() {
  const router = useRouter();
  const { user, loading } = useAuth();

  useEffect(() => {
    if (loading) return;
    if (user) {
      router.replace(defaultHomeForRole(user.role));
    } else {
      router.replace("/login");
    }
  }, [loading, router, user]);

  return <AppLoading />;
}
