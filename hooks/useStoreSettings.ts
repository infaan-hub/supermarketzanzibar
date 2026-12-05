"use client";

import { useEffect, useState } from "react";
import {
  DEFAULT_STORE_SETTINGS,
  SETTINGS_EVENT,
  readStoreSettings,
  resetStoreSettings,
  saveStoreSettings,
  type StoreSettings,
} from "@/lib/store-settings";
import { useAuth } from "@/components/auth/auth-provider";

/**
 * Store settings for the current scope. Explicit `scopeId` wins; otherwise
 * the signed-in user's supermarket settings are used (global as fallback),
 * and admins can pass the admin supermarket scope from the settings page.
 */
export function useStoreSettings(scopeId?: string | null) {
  const { user } = useAuth();
  const effectiveScopeId =
    scopeId !== undefined ? scopeId : user?.supermarket_id ?? null;

  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_STORE_SETTINGS);

  useEffect(() => {
    const sync = () => setSettings(readStoreSettings(effectiveScopeId));
    sync();
    window.addEventListener("storage", sync);
    window.addEventListener(SETTINGS_EVENT, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(SETTINGS_EVENT, sync);
    };
  }, [effectiveScopeId]);

  const update = (next: Partial<StoreSettings>) => {
    const saved = saveStoreSettings(next, effectiveScopeId);
    setSettings(saved);
    return saved;
  };

  const reset = () => {
    const restored = resetStoreSettings(effectiveScopeId);
    setSettings(restored);
    return restored;
  };

  return { settings, update, reset };
}
