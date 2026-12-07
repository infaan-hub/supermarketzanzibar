"use client";

// Background sync for offline POS sales: retries the persisted queue on
// mount, whenever the browser comes back online, every 30 seconds while
// visible, and on tap. Shows a small pill while sales are waiting.

import * as React from "react";
import { useToast } from "@/components/ui/toast";
import {
  OFFLINE_QUEUE_CHANGE_EVENT,
  listQueuedOfflineSales,
  syncOfflineSales,
} from "@/lib/offline-queue";

export function OfflineQueueSync() {
  const toast = useToast();
  const [pending, setPending] = React.useState(0);

  const refreshPending = React.useCallback(() => {
    setPending(listQueuedOfflineSales().length);
  }, []);

  const runSync = React.useCallback(async () => {
    if (listQueuedOfflineSales().length === 0) {
      refreshPending();
      return;
    }
    const result = await syncOfflineSales();
    refreshPending();
    if (result.synced > 0) {
      toast.success(
        result.synced === 1
          ? "Offline sale synced."
          : `${result.synced} offline sales synced.`,
      );
    }
  }, [refreshPending, toast]);

  React.useEffect(() => {
    refreshPending();
    void runSync();

    const onOnline = () => void runSync();
    const onQueueChange = () => refreshPending();
    window.addEventListener("online", onOnline);
    window.addEventListener(OFFLINE_QUEUE_CHANGE_EVENT, onQueueChange);
    const timer = window.setInterval(() => {
      if (
        document.visibilityState === "visible" &&
        listQueuedOfflineSales().length > 0
      ) {
        void runSync();
      }
    }, 30_000);

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener(OFFLINE_QUEUE_CHANGE_EVENT, onQueueChange);
      window.clearInterval(timer);
    };
  }, [refreshPending, runSync]);

  if (pending === 0) return null;

  const firstError = listQueuedOfflineSales()[0]?.lastError;

  return (
    <button
      type="button"
      onClick={() => void runSync()}
      title={
        firstError
          ? `Waiting to sync — last attempt: ${firstError}. Tap to retry now.`
          : "Offline sales waiting to sync — tap to retry now."
      }
      className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-3 z-40 inline-flex cursor-pointer items-center gap-2 rounded-full border border-amber-300/30 bg-[#2a2113]/90 px-3.5 py-2 text-xs font-semibold text-amber-200 shadow-lg backdrop-blur-md transition-colors hover:bg-[#382c18] print:hidden"
    >
      <span className="relative flex h-2 w-2">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-60" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-400" />
      </span>
      {pending} sale{pending === 1 ? "" : "s"} offline — tap to sync
    </button>
  );
}
