"use client";

// iOS in-app-browser guard: when the link is opened inside WhatsApp /
// Instagram / Chrome-on-iOS (or another WKWebView wrapper), a home-screen
// shortcut added from here keeps Safari's browser buttons instead of
// running as the chromeless installed app. This sheet—shown once per
// session in those browsers—guides the user to open the link in Safari
// and add it from there. It never appears in Safari itself or in the
// installed app.

import * as React from "react";
import { Button } from "@/components/ui/button";
import { CloseIcon, LinkIcon, ShareIcon } from "@/components/ui/icons";
import {
  isInAppBrowser,
  isIosDevice,
  isStandaloneDisplay,
} from "@/lib/push-client";
import { cn } from "@/lib/utils";

const DISMISSED_KEY = "sz-ios-install-dismissed";

export function IosInstallGuard() {
  const [show, setShow] = React.useState(false);
  const [visible, setVisible] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const copyTimer = React.useRef<number | null>(null);

  React.useEffect(() => {
    if (isStandaloneDisplay() || !isIosDevice() || !isInAppBrowser()) {
      return;
    }
    try {
      if (window.sessionStorage.getItem(DISMISSED_KEY) === "1") return;
    } catch {
      // Storage unavailable — still show the guidance once.
    }
    setShow(true);
  }, []);

  React.useEffect(() => {
    if (!show) return;
    const frame = requestAnimationFrame(() => setVisible(true));
    return () => {
      cancelAnimationFrame(frame);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    };
  }, [show]);

  if (!show) return null;

  const dismiss = () => {
    try {
      window.sessionStorage.setItem(DISMISSED_KEY, "1");
    } catch {
      // ignore storage failures
    }
    setShow(false);
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable — the user can copy from the address bar.
    }
  };

  return (
    <div
      className="fixed inset-0 z-[96] print:hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Open in Safari for the full-screen app"
    >
      <button
        type="button"
        aria-label="Dismiss"
        onClick={dismiss}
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
        <div className="relative flex flex-col items-center text-center">
          <button
            type="button"
            aria-label="Close"
            onClick={dismiss}
            className="absolute top-0 right-0 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-muted transition-colors hover:bg-surface-subtle hover:text-foreground"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
          <h2 className="mt-1 text-base font-semibold text-foreground">
            For the full-screen app, open in Safari
          </h2>
          <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted">
            You&rsquo;re viewing this page inside another app&rsquo;s
            browser, so a home-screen shortcut added from here keeps
            Safari&rsquo;s browser buttons. Open this link in{" "}
            <strong className="font-semibold text-foreground">Safari</strong>{" "}
            instead, then tap{" "}
            <ShareIcon className="inline h-4 w-4 align-[-2px] text-foreground" />{" "}
            Share → <strong className="font-semibold text-foreground">Add to Home Screen</strong>{" "}
            — the app then opens full-screen with no browser buttons.
          </p>
          <div className="mt-5 flex w-full max-w-sm flex-col gap-2">
            <Button
              size="lg"
              variant="secondary"
              className="w-full"
              onClick={() => void copyLink()}
            >
              <LinkIcon className="h-4 w-4" />
              {copied ? "Link copied — paste it in Safari" : "Copy this link"}
            </Button>
            <Button size="lg" className="w-full" onClick={dismiss}>
              Got it
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
