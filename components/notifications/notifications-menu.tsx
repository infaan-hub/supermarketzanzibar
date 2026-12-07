"use client";

import { useNotifications } from "@/components/notifications/notifications-provider";
import { BellIcon } from "@/components/ui/icons";

/**
 * Header bell button. Opens the shared bottom-sheet notifications panel
 * (rendered by NotificationsProvider). Rendered by the header only on the
 * exact portal home pages (/admin, /manager, /market).
 */
export function NotificationsBellButton() {
  const { unreadCount, open, setOpen } = useNotifications();

  return (
    <button
      type="button"
      className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-[#2a2a2e] text-muted transition-colors hover:bg-[#38383f] hover:text-white cursor-pointer"
      aria-label={
        unreadCount > 0
          ? `Notifications, ${unreadCount} unread`
          : "Notifications"
      }
      aria-expanded={open}
      aria-haspopup="dialog"
      onClick={() => setOpen(true)}
    >
      <BellIcon className="h-4.5 w-4.5" />
      {unreadCount > 0 && (
        <span className="absolute -top-1 -right-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold text-white tabular-nums">
          {unreadCount > 99 ? "99+" : unreadCount}
        </span>
      )}
    </button>
  );
}
