// Floating 24/7 support button for the public entry pages only: the store
// chooser (`/`) and a store's sign-in page (`/login/<id>`). Opens a small
// panel with WhatsApp chat and call actions for Marketplace platform help
// (+255 711 252 758). Signed-in portals keep the support entry in the
// sidebar instead.

"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { ChatIcon, CloseIcon, PhoneIcon } from "@/components/ui/icons";
import { isStoreLoginPath } from "@/lib/auth/roles";
import {
  SUPPORT_PHONE_LABEL,
  SUPPORT_PHONE_URL,
  SUPPORT_WHATSAPP_CHAT_URL,
} from "@/lib/support";

export function SupportFloat() {
  const pathname = usePathname();
  const [open, setOpen] = React.useState(false);

  if (pathname !== "/" && !isStoreLoginPath(pathname)) return null;

  return (
    <div className="fixed right-4 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] z-40 sm:right-5 sm:bottom-6 print:hidden">
      {open && (
        <>
          <button
            type="button"
            aria-label="Close support options"
            className="fixed inset-0 z-0 cursor-default"
            onClick={() => setOpen(false)}
          />
          <div className="absolute right-0 bottom-full z-10 mb-2 w-64 rounded-2xl border border-white/10 bg-[#2a2a2e] p-3 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-white">
                  Marketplace Support
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-muted">
                  24/7 help with anything about the Marketplace platform.
                  Text or call us on WhatsApp.
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-[#4CAF50] px-2 py-0.5 text-[10px] font-bold text-white">
                24/7
              </span>
            </div>
            <div className="mt-3 space-y-1.5">
              <a
                href={SUPPORT_WHATSAPP_CHAT_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="flex h-9 items-center justify-center gap-1.5 rounded-full bg-[#25D366] px-4 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90"
              >
                <ChatIcon className="h-4 w-4" />
                Chat on WhatsApp
              </a>
              <a
                href={SUPPORT_PHONE_URL}
                className="flex h-9 items-center justify-center gap-1.5 rounded-full border border-white/10 bg-[#38383f] px-4 text-sm font-semibold text-foreground transition-colors hover:border-white/20"
              >
                <PhoneIcon className="h-4 w-4" />
                Call {SUPPORT_PHONE_LABEL}
              </a>
            </div>
          </div>
        </>
      )}
      <button
        type="button"
        aria-label="24/7 Marketplace support — chat or call on WhatsApp"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="relative z-10 flex h-12 w-12 cursor-pointer items-center justify-center rounded-full bg-[#25D366] text-white shadow-lg transition-transform hover:scale-105"
      >
        {open ? (
          <CloseIcon className="h-5 w-5" />
        ) : (
          <ChatIcon className="h-5 w-5" />
        )}
      </button>
    </div>
  );
}
