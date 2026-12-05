"use client";

import { useEffect, useState } from "react";
import { fetchMySupermarket } from "@/lib/api";
import type { Supermarket } from "@/types/api";

// The supermarket assigned to the signed-in user, fetched once per session.
let cachedSupermarket: Promise<Supermarket | null> | null = null;

export function useMySupermarket(): Supermarket | null {
  const [supermarket, setSupermarket] = useState<Supermarket | null>(null);

  useEffect(() => {
    let cancelled = false;
    cachedSupermarket ??= fetchMySupermarket();
    cachedSupermarket.then((value) => {
      if (!cancelled) setSupermarket(value);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return supermarket;
}
