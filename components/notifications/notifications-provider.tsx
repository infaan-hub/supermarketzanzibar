"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/api";
import { portalHref } from "@/lib/auth/roles";
import { formatRelativeDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CloseIcon } from "@/components/ui/icons";
import type { AppNotification } from "@/types/api";

const POLL_MS = 30_000;

interface NotificationsContextValue {
  items: AppNotification[];
  unreadCount: number;
  loading: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
  refresh: () => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
}

const NotificationsContext =
  React.createContext<NotificationsContextValue | null>(null);

export function useNotifications(): NotificationsContextValue {
  const ctx = React.useContext(NotificationsContext);
  if (!ctx) {
    throw new Error(
      "useNotifications must be used inside <NotificationsProvider />.",
    );
  }
  return ctx;
}

function severityDot(severity: string): string {
  switch (severity) {
    case "critical":
      return "bg-danger";
    case "warning":
      return "bg-warning";
    case "success":
      return "bg-success";
    default:
      return "bg-primary";
  }
}

/**
 * Single poller + bottom-sheet host for persisted notifications. The header
 * bell and the sidebar button are thin triggers over this context; the
 * sheet itself is rendered once here on every page.
 */
export function NotificationsProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user } = useAuth();
  const pathname = usePathname();
  const [items, setItems] = React.useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [loading, setLoading] = React.useState(false);
  const [open, setOpen] = React.useState(false);

  const refresh = React.useCallback(async () => {
    if (!user) return;
    try {
      const res = await fetchNotifications(30);
      setItems(res.notifications);
      setUnreadCount(res.unreadCount);
    } catch {
      // Keep showing the last known list; polling will retry.
    }
  }, [user]);

  React.useEffect(() => {
    if (!user) {
      setItems([]);
      setUnreadCount(0);
      setOpen(false);
      return;
    }
    setLoading(true);
    void refresh().finally(() => setLoading(false));
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [refresh, pathname, user]);

  const markRead = React.useCallback(async (id: string) => {
    setItems((current) =>
      current.map((entry) =>
        entry.id === id ? { ...entry, isRead: true } : entry,
      ),
    );
    setUnreadCount((count) => Math.max(0, count - 1));
    await markNotificationRead(id).catch(() => undefined);
  }, []);

  const markAllRead = React.useCallback(async () => {
    setItems((current) =>
      current.map((entry) => ({ ...entry, isRead: true })),
    );
    setUnreadCount(0);
    await markAllNotificationsRead().catch(() => undefined);
  }, []);

  const value = React.useMemo<NotificationsContextValue>(
    () => ({
      items,
      unreadCount,
      loading,
      open,
      setOpen,
      refresh,
      markRead,
      markAllRead,
    }),
    [items, loading, markAllRead, markRead, open, refresh, unreadCount],
  );

  return (
    <NotificationsContext.Provider value={value}>
      {children}
      <NotificationSheet />
    </NotificationsContext.Provider>
  );
}

function NotificationSheet() {
  const { user } = useAuth();
  const router = useRouter();
  const { items, unreadCount, loading, open, setOpen, refresh, markRead, markAllRead } =
    useNotifications();
  const [visible, setVisible] = React.useState(false);

  React.useEffect(() => {
    if (!open) {
      setVisible(false);
      return;
    }
    void refresh();
    const frame = requestAnimationFrame(() => setVisible(true));
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, refresh, setOpen]);

  if (!open || !user) return null;

  async function handleItemClick(item: AppNotification) {
    setOpen(false);
    if (!item.isRead) await markRead(item.id);
    if (item.linkPath) {
      router.push(portalHref(user?.role, item.linkPath));
    }
  }

  return (
    <div className="fixed inset-0 z-[90] print:hidden" role="dialog" aria-modal="true" aria-label="Notifications">
      <button
        type="button"
        aria-label="Close notifications"
        onClick={() => setOpen(false)}
        className={cn(
          "absolute inset-0 cursor-default bg-black/50 transition-opacity duration-200",
          visible ? "opacity-100" : "opacity-0",
        )}
      />
      <div
        className={cn(
          "absolute inset-x-0 bottom-0 mx-auto flex max-h-[85dvh] w-full max-w-2xl flex-col rounded-t-2xl bg-white shadow-2xl transition-transform duration-200",
          visible ? "translate-y-0" : "translate-y-full",
        )}
      >
        <div className="flex justify-center pt-2 pb-1" aria-hidden="true">
          <span className="h-1.5 w-10 rounded-full bg-border" />
        </div>
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold text-foreground">
            Notifications
            {unreadCount > 0 && (
              <span className="ml-2 rounded-full bg-danger px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                {unreadCount > 99 ? "99+" : unreadCount} unread
              </span>
            )}
          </h2>
          <div className="flex items-center gap-1">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void markAllRead()}
                className="cursor-pointer rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-surface-subtle"
              >
                Mark all read
              </button>
            )}
            <button
              type="button"
              aria-label="Close notifications"
              onClick={() => setOpen(false)}
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-muted transition-colors hover:bg-surface-subtle hover:text-foreground"
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto">
          {loading && items.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted">
              Loading…
            </p>
          ) : items.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <p className="text-sm font-medium text-foreground">
                No notifications
              </p>
              <p className="mt-1 text-xs text-muted">
                Stock, payment, and account alerts will appear here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void handleItemClick(item)}
                  className={cn(
                    "flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-subtle",
                    !item.isRead && "bg-primary-soft/40",
                  )}
                >
                  <span
                    className={cn(
                      "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                      severityDot(item.severity),
                    )}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        "block text-sm text-foreground",
                        !item.isRead ? "font-semibold" : "font-medium",
                      )}
                    >
                      {item.title}
                    </span>
                    {item.body && (
                      <span className="mt-0.5 block text-xs leading-relaxed text-muted">
                        {item.body}
                      </span>
                    )}
                    <span className="mt-1 block text-[11px] text-muted">
                      {formatRelativeDateTime(item.createdAt)}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
