"use client";

import { useCallback, useEffect, useState } from "react";

// Admin supermarket scope shared across admin pages. The selected id ("all"
// or a supermarket id) is persisted in localStorage so navigating between
// Sales, Products, Barcodes, Stock Movements, Settings, and the admin
// dashboard keeps the same supermarket context.

const STORAGE_KEY = "sz_admin_supermarket_scope";
const SCOPE_EVENT = "sz-supermarket-scope-change";

export function useSupermarketScope(): {
  supermarketId: string;
  setSupermarketId: (value: string) => void;
} {
  const [supermarketId, setSupermarketIdState] = useState("all");

  useEffect(() => {
    const sync = () => {
      try {
        setSupermarketIdState(
          window.localStorage.getItem(STORAGE_KEY) || "all",
        );
      } catch {
        setSupermarketIdState("all");
      }
    };
    sync();
    window.addEventListener("storage", sync);
    window.addEventListener(SCOPE_EVENT, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(SCOPE_EVENT, sync);
    };
  }, []);

  const setSupermarketId = useCallback((value: string) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, value);
    } catch {
      // ignore storage errors
    }
    setSupermarketIdState(value);
    window.dispatchEvent(new Event(SCOPE_EVENT));
  }, []);

  return { supermarketId, setSupermarketId };
}
