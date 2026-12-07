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
import { BellIcon, CloseIcon } from "@/components/ui/icons";
import type { AppNotification } from "@/types/api";

const POLL_MS = 30_000;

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
 * Global header bell: persisted per-user notifications created by business
 * events (stock levels, pending payments, account/supermarket changes,
 * security alerts). Polls for new items and marks them read on open/click.
 */
export function NotificationsMenu() {
  const { user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = React.useState(false);
  const [items, setItems] = React.useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [loading, setLoading] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const panelId = React.useId();

  const load = React.useCallback(async () => {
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
      return;
    }
    setLoading(true);
    void load().finally(() => setLoading(false));
    const timer = window.setInterval(() => void load(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [load, pathname, user]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  if (!user) return null;

  async function handleItemClick(item: AppNotification) {
    setOpen(false);
    if (!item.isRead) {
      setItems((current) =>
        current.map((entry) =>
          entry.id === item.id ? { ...entry, isRead: true } : entry,
        ),
      );
      setUnreadCount((count) => Math.max(0, count - 1));
      await markNotificationRead(item.id).catch(() => undefined);
    }
    if (item.linkPath) {
      router.push(portalHref(user?.role, item.linkPath));
    }
  }

  async function handleMarkAllRead() {
    setItems((current) => current.map((entry) => ({ ...entry, isRead: true })));
    setUnreadCount(0);
    await markAllNotificationsRead().catch(() => undefined);
  }

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-[#2a2a2e] text-muted transition-colors hover:bg-[#38383f] hover:text-white cursor-pointer"
        aria-label={
          unreadCount > 0
            ? `Notifications, ${unreadCount} unread`
            : "Notifications"
        }
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-haspopup="dialog"
        onClick={() => {
          setOpen((value) => !value);
          if (!open) void load();
        }}
      >
        <BellIcon className="h-4.5 w-4.5" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold text-white tabular-nums">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open ? (
        <>
          <button
            type="button"
            className="fixed inset-0 z-40 cursor-default"
            aria-label="Close notifications"
            tabIndex={-1}
            onClick={() => setOpen(false)}
          />
          <div
            id={panelId}
            role="dialog"
            aria-label="Notifications"
            className="absolute right-0 z-50 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-lg border border-border bg-white shadow-[var(--shadow-popover)]"
          >
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
              <h2 className="text-sm font-semibold text-foreground">
                Notifications
              </h2>
              <div className="flex items-center gap-1">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleMarkAllRead()}
                    className="cursor-pointer rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-surface-subtle"
                  >
                    Mark all read
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Close notifications"
                  onClick={() => {
                    setOpen(false);
                    triggerRef.current?.focus();
                  }}
                  className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-muted transition-colors hover:bg-surface-subtle hover:text-foreground"
                >
                  <CloseIcon className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="max-h-[60vh] overflow-y-auto">
              {loading && items.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-muted">
                  Loading…
                </p>
              ) : items.length === 0 ? (
                <div className="px-4 py-6 text-center">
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
        </>
      ) : null}
    </div>
  );
}
