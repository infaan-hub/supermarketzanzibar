"use client";

import { useCallback, useEffect, useState } from "react";

// Admin supermarket scope shared across admin pages. Admin pages default to
// the all-supermarkets summary ("all"); an admin may narrow a page to one
// supermarket with the scope selector, which resets on the next page load
// rather than persisting a single-supermarket view.

const SCOPE_EVENT = "sz-supermarket-scope-change";

export function useSupermarketScope(): {
  supermarketId: string;
  setSupermarketId: (value: string) => void;
} {
  const [supermarketId, setSupermarketIdState] = useState("all");

  useEffect(() => {
    const sync = () => {
      // Selection resets to "all" whenever a page (re)mounts the hook from a
      // storage event payload is not used; keep the in-memory value synced
      // across components on the same page via the custom event detail.
      const detail = (window as unknown as { __szSupermarketScope?: string })
        .__szSupermarketScope;
      if (detail) setSupermarketIdState(detail);
    };
    window.addEventListener(SCOPE_EVENT, sync);
    return () => {
      window.removeEventListener(SCOPE_EVENT, sync);
    };
  }, []);

  const setSupermarketId = useCallback((value: string) => {
    (window as unknown as { __szSupermarketScope?: string }).__szSupermarketScope =
      value;
    setSupermarketIdState(value);
    window.dispatchEvent(new Event(SCOPE_EVENT));
  }, []);

  return { supermarketId, setSupermarketId };
}
