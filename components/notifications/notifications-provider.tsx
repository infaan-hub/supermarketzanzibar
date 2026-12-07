"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import {
  clearAllNotifications as clearAllNotificationsRequest,
  deleteNotification as deleteNotificationRequest,
  fetchNotifications,
  fetchPushStatus,
  markAllNotificationsRead,
  markNotificationRead,
  subscribePushDevice,
} from "@/lib/api";
import {
  PUSH_PROMPT_COOLDOWN_MS,
  PUSH_PROMPT_DISMISSED_KEY,
  isIosDevice,
  isPushSupported,
  isStandaloneDisplay,
  subscribeDeviceToPush,
} from "@/lib/push-client";
import { portalHref } from "@/lib/auth/roles";
import { formatRelativeDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { BellIcon, CloseIcon, TrashIcon } from "@/components/ui/icons";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import type { AppNotification, PushStatusResponse } from "@/types/api";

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
  deleteNotification: (id: string) => Promise<void>;
  clearAllNotifications: () => Promise<void>;
  pushStatus: PushStatusResponse | null;
  requestDeviceNotifications: () => Promise<boolean>;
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
  const toast = useToast();
  const pathname = usePathname();
  const [items, setItems] = React.useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [loading, setLoading] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const [pushStatus, setPushStatus] =
    React.useState<PushStatusResponse | null>(null);
  const [pushPromptMode, setPushPromptMode] =
    React.useState<"prompt" | "blocked" | "ios-install" | "unsupported" | null>(
      null,
    );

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

  const deleteNotification = React.useCallback(
    async (id: string) => {
      const target = items.find((entry) => entry.id === id);
      setItems((current) =>
        current.filter((entry) => entry.id !== id),
      );
      if (target && !target.isRead) {
        setUnreadCount((count) => Math.max(0, count - 1));
      }
      await deleteNotificationRequest(id).catch(() => undefined);
    },
    [items],
  );

  const clearAllNotifications = React.useCallback(async () => {
    setItems([]);
    setUnreadCount(0);
    await clearAllNotificationsRequest().catch(() => undefined);
  }, []);

  const requestDeviceNotifications = React.useCallback(async (): Promise<boolean> => {
    if (!pushStatus?.enabled || !pushStatus.publicKey) return false;
    if (typeof Notification === "undefined") return false;
    const permission = await Notification.requestPermission();
    if (permission !== "granted") return false;
    const subscription = await subscribeDeviceToPush(pushStatus.publicKey);
    if (!subscription) return false;
    await subscribePushDevice(subscription);
    setPushStatus((current) =>
      current ? { ...current, subscribed: true } : current,
    );
    return true;
  }, [pushStatus]);

  // Automatic device detection: reconcile THIS device's browser push state
  // with the server on sign-in.
  // - permission granted -> subscribe silently (heals missing/expired
  //   browser or server subscriptions without prompting);
  // - permission not asked -> instantly show the bottom-sheet opt-in;
  // - permission blocked -> instantly show the blocked bottom sheet with
  //   recovery instructions. Both sheets respect a dismissal cooldown.
  const reconcileDevicePush = React.useCallback(async (): Promise<boolean> => {
    try {
      const status = await fetchPushStatus();
      setPushStatus(status);
      if (!status.enabled || !status.publicKey) {
        setPushPromptMode(null);
        return false;
      }
      // iPhone/iPad Safari tabs cannot receive Web Push at all — iOS only
      // delivers to Home-Screen-installed apps. Guide the user to install
      // first (same 12-hour dismissal cooldown as the permission sheet).
      if (isIosDevice() && !isStandaloneDisplay()) {
        const dismissedAt = Number(
          window.localStorage.getItem(PUSH_PROMPT_DISMISSED_KEY) ?? 0,
        );
        if (Date.now() - dismissedAt < PUSH_PROMPT_COOLDOWN_MS) return false;
        setPushPromptMode("ios-install");
        return false;
      }
      if (!isPushSupported()) {
        // Unsupported browser (in-app webviews, very old Safari, ...):
        // surface guidance instead of silently doing nothing.
        const dismissedAt = Number(
          window.localStorage.getItem(PUSH_PROMPT_DISMISSED_KEY) ?? 0,
        );
        if (Date.now() - dismissedAt < PUSH_PROMPT_COOLDOWN_MS) return false;
        setPushPromptMode("unsupported");
        return false;
      }

      let browserSubscription: PushSubscription | null = null;
      try {
        const registration = await navigator.serviceWorker.register("/sw.js");
        const ready = await navigator.serviceWorker.ready;
        browserSubscription = await (
          ready ?? registration
        ).pushManager.getSubscription();
      } catch {
        return false;
      }

      const permission = Notification.permission;

      if (permission === "granted" || browserSubscription) {
        const plainSubscription = browserSubscription
          ? browserSubscription.toJSON()
          : await subscribeDeviceToPush(status.publicKey);
        if (
          !plainSubscription?.endpoint ||
          !plainSubscription.keys?.p256dh ||
          !plainSubscription.keys?.auth
        ) {
          return false;
        }
        await subscribePushDevice({
          endpoint: plainSubscription.endpoint,
          keys: {
            p256dh: plainSubscription.keys.p256dh,
            auth: plainSubscription.keys.auth,
          },
        }).catch(() => undefined);
        setPushStatus((current) =>
          current ? { ...current, subscribed: true } : current,
        );
        setPushPromptMode(null);
        return true;
      }

      const dismissedAt = Number(
        window.localStorage.getItem(PUSH_PROMPT_DISMISSED_KEY) ?? 0,
      );
      if (Date.now() - dismissedAt < PUSH_PROMPT_COOLDOWN_MS) return false;
      setPushPromptMode(permission === "denied" ? "blocked" : "prompt");
      return false;
    } catch {
      // Push unavailable — bell notifications still work.
      return false;
    }
  }, []);

  React.useEffect(() => {
    if (!user) {
      setPushStatus(null);
      setPushPromptMode(null);
      return;
    }
    void reconcileDevicePush();
  }, [reconcileDevicePush, user]);

  const dismissPushPrompt = React.useCallback(
    (recordDismissal: boolean = true) => {
      setPushPromptMode(null);
      if (!recordDismissal) return;
      try {
        window.localStorage.setItem(
          PUSH_PROMPT_DISMISSED_KEY,
          String(Date.now()),
        );
      } catch {
        // ignore storage failures
      }
    },
    [],
  );

  const pushStatusRef = React.useRef(pushStatus);
  React.useEffect(() => {
    pushStatusRef.current = pushStatus;
  }, [pushStatus]);

  // Keep watching this device while signed in: when the 12-hour dismissal
  // cooldown expires the sheet asks again, and if the user revokes/block
  // notifications in browser settings the blocked sheet shows up again —
  // until the device is allowed and subscribed.
  React.useEffect(() => {
    if (!user) return;

    const check = () => {
      const status = pushStatusRef.current;
      if (!status?.enabled) return;
      if (status.subscribed) {
        setPushPromptMode(null);
        return;
      }
      let dismissedAt = 0;
      try {
        dismissedAt = Number(
          window.localStorage.getItem(PUSH_PROMPT_DISMISSED_KEY) ?? 0,
        );
      } catch {
        dismissedAt = 0;
      }
      const cooldownActive =
        Date.now() - dismissedAt < PUSH_PROMPT_COOLDOWN_MS;

      // iPhone Safari tab: guide to Home Screen install (checked before the
      // Notification API, which does not exist there).
      if (isIosDevice() && !isStandaloneDisplay()) {
        if (!cooldownActive) setPushPromptMode("ios-install");
        return;
      }
      if (!isPushSupported()) {
        if (!cooldownActive) setPushPromptMode("unsupported");
        return;
      }
      if (typeof Notification === "undefined") return;
      const permission = Notification.permission;
      if (permission === "granted") {
        void reconcileDevicePush();
        return;
      }
      if (cooldownActive) return;
      setPushPromptMode(permission === "denied" ? "blocked" : "prompt");
    };

    const timer = window.setInterval(check, 60_000);
    let permissionStatus: PermissionStatus | null = null;
    const onPermissionChange = () => check();
    try {
      navigator.permissions
        ?.query({ name: "notifications" })
        .then((status) => {
          permissionStatus = status;
          status.addEventListener?.("change", onPermissionChange);
        })
        .catch(() => undefined);
    } catch {
      // Permissions API unavailable — the interval check still covers us.
    }

    return () => {
      window.clearInterval(timer);
      try {
        permissionStatus?.removeEventListener?.("change", onPermissionChange);
      } catch {
        // ignore
      }
    };
  }, [reconcileDevicePush, user]);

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
      deleteNotification,
      clearAllNotifications,
      pushStatus,
      requestDeviceNotifications,
    }),
    [
      clearAllNotifications,
      deleteNotification,
      items,
      loading,
      markAllRead,
      markRead,
      open,
      pushStatus,
      refresh,
      requestDeviceNotifications,
      unreadCount,
    ],
  );

  return (
    <NotificationsContext.Provider value={value}>
      {children}
      <NotificationSheet />
      {pushPromptMode && (
        <PushPermissionSheet
          mode={pushPromptMode}
          onDismiss={dismissPushPrompt}
          onAllow={async () => {
            const ok = await requestDeviceNotifications();
            if (ok) {
              // Device allowed + subscribed: sheet disappears for good
              // (until/unless the device is later unsubscribed or blocked).
              dismissPushPrompt(false);
              toast.success("Device notifications enabled.");
              return;
            }
            if (typeof Notification !== "undefined") {
              if (Notification.permission === "denied") {
                // Blocked in the browser dialog: switch straight to the
                // blocked guidance sheet instead of cooling down.
                setPushPromptMode("blocked");
                return;
              }
              if (Notification.permission === "granted") {
                toast.error(
                  "Couldn't finish enabling notifications. Please try again.",
                );
                return;
              }
            }
            // Browser dialog dismissed without a choice: ask again in 12h.
            dismissPushPrompt();
          }}
          onCheckAgain={async () => {
            const ok = await reconcileDevicePush();
            if (ok) toast.success("Device notifications enabled.");
          }}
        />
      )}
    </NotificationsContext.Provider>
  );
}

function NotificationSheet() {
  const { user } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const {
    items,
    unreadCount,
    loading,
    open,
    setOpen,
    refresh,
    markRead,
    markAllRead,
    deleteNotification,
    clearAllNotifications,
    pushStatus,
    requestDeviceNotifications,
  } = useNotifications();
  const [visible, setVisible] = React.useState(false);
  const [permission, setPermission] = React.useState<
    NotificationPermission | undefined
  >(() =>
    typeof Notification !== "undefined" ? Notification.permission : undefined,
  );
  const iosInstallNeeded = isIosDevice() && !isStandaloneDisplay();
  const pushUnsupported = Boolean(
    pushStatus?.enabled &&
      !pushStatus.subscribed &&
      !iosInstallNeeded &&
      !isPushSupported(),
  );

  React.useEffect(() => {
    if (!open) {
      setVisible(false);
      return;
    }
    void refresh();
    setPermission(
      typeof Notification !== "undefined" ? Notification.permission : undefined,
    );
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
            {items.length > 0 && (
              <button
                type="button"
                onClick={() => void clearAllNotifications()}
                className="cursor-pointer rounded-md px-2 py-1 text-xs font-medium text-danger hover:bg-danger/10"
              >
                Clear all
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
                <div
                  key={item.id}
                  className={cn(
                    "flex items-start",
                    !item.isRead && "bg-primary-soft/40",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => void handleItemClick(item)}
                    className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-subtle"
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
                  <button
                    type="button"
                    aria-label={`Delete notification: ${item.title}`}
                    title="Delete notification"
                    onClick={() => void deleteNotification(item.id)}
                    className="mr-2 mt-3 shrink-0 cursor-pointer rounded-md p-1.5 text-muted transition-colors hover:bg-danger/10 hover:text-danger"
                  >
                    <TrashIcon className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {pushStatus?.enabled && !pushStatus.subscribed && (
          <div className="border-t border-border px-4 py-3">
            {iosInstallNeeded ? (
              <p className="text-xs text-muted">
                On iPhone, add this site to your Home Screen (Share → Add to
                Home Screen), then open it from there to enable device
                notifications.
              </p>
            ) : pushUnsupported ? (
              <p className="text-xs text-muted">
                This browser doesn't support device notifications. Open this
                site in Chrome, Edge, Firefox or Safari to enable them —
                alerts still appear here in your inbox.
              </p>
            ) : permission === "denied" ? (
              <p className="text-xs text-muted">
                Device notifications are blocked in this browser. Enable them
                in your browser site settings to receive instant alerts.
              </p>
            ) : (
              <Button
                size="md"
                className="w-full"
                onClick={async () => {
                  const ok = await requestDeviceNotifications();
                  setPermission(
                    typeof Notification !== "undefined"
                      ? Notification.permission
                      : undefined,
                  );
                  if (ok) toast.success("Device notifications enabled.");
                }}
              >
                Enable device notifications
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Instant permission prompt shown as a bottom sheet as soon as a signed-in
 * user is on a device without a push subscription. Tapping Allow triggers
 * the browser's own permission dialog and subscribes this device.
 */
function PushPermissionSheet({
  mode,
  onDismiss,
  onAllow,
  onCheckAgain,
}: {
  mode: "prompt" | "blocked" | "ios-install" | "unsupported";
  onDismiss: () => void;
  onAllow: () => Promise<void>;
  onCheckAgain: () => Promise<void>;
}) {
  const [visible, setVisible] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const blocked = mode === "blocked";
  const iosInstall = mode === "ios-install";
  const unsupported = mode === "unsupported";

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div
      className="fixed inset-0 z-[95] print:hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Enable device notifications"
    >
      <button
        type="button"
        aria-label="Dismiss"
        onClick={onDismiss}
        className={cn(
          "absolute inset-0 cursor-default bg-black/50 transition-opacity duration-200",
          visible ? "opacity-100" : "opacity-0",
        )}
      />
      <div
        className={cn(
          "absolute inset-x-0 bottom-0 mx-auto w-full max-w-2xl rounded-t-2xl bg-white px-5 pt-2 pb-6 shadow-2xl transition-transform duration-200",
          visible ? "translate-y-0" : "translate-y-full",
        )}
      >
        <div className="flex justify-center pb-3" aria-hidden="true">
          <span className="h-1.5 w-10 rounded-full bg-border" />
        </div>
        <div className="flex flex-col items-center text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary-soft text-primary">
            <BellIcon className="h-6 w-6" />
          </span>
          <h2 className="mt-3 text-base font-semibold text-foreground">
            {blocked
              ? "Notifications are blocked on this device"
              : iosInstall
                ? "Add to Home Screen for notifications"
                : unsupported
                  ? "Notifications aren't supported in this browser"
                  : "Enable device notifications"}
          </h2>
          <p className="mt-1 max-w-sm text-sm text-muted">
            {blocked
              ? "This browser is blocking notifications from Marketplace Zanzibar, so instant alerts cannot reach this device. Allow notifications in your browser's site settings, then tap Check again."
              : iosInstall
                ? "iPhone only delivers notifications to installed apps, not Safari tabs. Tap Share, choose Add to Home Screen, then open Marketplace Zanzibar from your home screen and tap Allow notifications."
                : unsupported
                  ? "This browser can't receive device notifications. Open Marketplace Zanzibar in Chrome, Edge, Firefox or Safari to enable them. You'll still get alerts in the notifications inbox."
                  : "Get instant alerts for low stock, pending payments, and other important updates — even when this tab is closed."}
          </p>
          <div className="mt-5 flex w-full max-w-sm flex-col gap-2">
            <Button
              size="lg"
              className="w-full"
              isLoading={busy}
              onClick={async () => {
                if (iosInstall || unsupported) {
                  onDismiss();
                  return;
                }
                setBusy(true);
                try {
                  if (blocked) {
                    await onCheckAgain();
                  } else {
                    await onAllow();
                  }
                } finally {
                  setBusy(false);
                }
              }}
            >
              {blocked
                ? "Check again"
                : iosInstall || unsupported
                  ? "Got it"
                  : "Allow notifications"}
            </Button>
            {!iosInstall && !unsupported && (
              <Button
                size="lg"
                variant="secondary"
                className="w-full"
                onClick={onDismiss}
              >
                Not now
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
