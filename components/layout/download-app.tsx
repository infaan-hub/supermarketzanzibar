"use client";

// Sidebar "Download App" entry and its install bottom sheet.
//
// Android/desktop (Chrome/Edge): a "Download App" button fires the
// browser's native install prompt captured from `beforeinstallprompt`.
// Browsers without that prompt get the manual menu steps instead.
// iPhone/iPad: Safari has no install prompt, so the sheet shows the
// Share → Add to Home Screen guide. Already-installed (standalone)
// devices get a short confirmation. The sheet renders through a portal
// because the sidebar <aside> is inert while closed on mobile.

import * as React from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import {
  CheckIcon,
  DownloadIcon,
  ShareIcon,
} from "@/components/ui/icons";
import {
  isAndroidDevice,
  isIosDevice,
  isStandaloneDisplay,
} from "@/lib/push-client";
import { cn } from "@/lib/utils";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

type InstallMode = "installed" | "ios-guide" | "prompt" | "manual";

interface InstallPlatform {
  ios: boolean;
  android: boolean;
  standalone: boolean;
}

const IOS_STEPS = [
  "Tap the Share button in the Safari toolbar.",
  'Scroll down and tap "Add to Home Screen".',
  'Tap "Add" — Marketplace Zanzibar will appear on your home screen.',
];

const ANDROID_STEPS = [
  "Tap the menu button (three dots) at the top right of your browser.",
  'Tap "Install app" (or "Add to Home screen").',
  'Tap "Install" to download the app.',
];

const DESKTOP_STEPS = [
  "Look for the install icon at the right end of the address bar, or open the browser menu.",
  'Choose "Install app" (or "Add to Home screen").',
  'Confirm "Install" to download the app.',
];

export function DownloadAppButton({
  onNavigate,
}: {
  onNavigate: () => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [deferred, setDeferred] =
    React.useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = React.useState(false);
  const [platform, setPlatform] = React.useState<InstallPlatform>({
    ios: false,
    android: false,
    standalone: false,
  });

  React.useEffect(() => {
    const onBeforeInstallPrompt = (event: Event) => {
      // We show our own install sheet instead of the browser mini-prompt.
      event.preventDefault();
      setDeferred(event as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setDeferred(null);
      setInstalled(true);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      window.removeEventListener(
        "beforeinstallprompt",
        onBeforeInstallPrompt,
      );
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  const mode: InstallMode =
    installed || platform.standalone
      ? "installed"
      : platform.ios
        ? "ios-guide"
        : deferred
          ? "prompt"
          : "manual";

  function handleOpen() {
    setPlatform({
      ios: isIosDevice(),
      android: isAndroidDevice(),
      standalone: isStandaloneDisplay(),
    });
    onNavigate();
    setOpen(true);
  }

  async function handleInstallPrompt() {
    if (!deferred) return;
    try {
      await deferred.prompt();
      const choice = await deferred.userChoice;
      setDeferred(null);
      if (choice.outcome === "accepted") setOpen(false);
    } catch {
      setDeferred(null);
    }
  }

  return (
    <>
      <div className="pt-1">
        <button
          type="button"
          onClick={handleOpen}
          className="group relative flex w-full cursor-pointer items-center py-1.5 text-[13px] font-medium text-[#a1a1aa] transition-colors hover:text-[#4CAF50]"
          aria-label="Download App"
        >
          <span className="flex w-[60px] shrink-0 items-center justify-center">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl text-white/90 transition-all group-hover:bg-white/10 group-hover:text-[#4CAF50]">
              <DownloadIcon className="h-4 w-4" />
            </span>
          </span>
          <span className="ml-3.5 flex-1 truncate text-left">
            Download App
          </span>
        </button>
      </div>

      {open &&
        createPortal(
          <InstallAppSheet
            mode={mode}
            android={platform.android}
            onClose={() => setOpen(false)}
            onInstall={() => void handleInstallPrompt()}
          />,
          document.body,
        )}
    </>
  );
}

function InstallAppSheet({
  mode,
  android,
  onClose,
  onInstall,
}: {
  mode: InstallMode;
  android: boolean;
  onClose: () => void;
  onInstall: () => void;
}) {
  const [visible, setVisible] = React.useState(false);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  const title =
    mode === "installed"
      ? "App already installed"
      : mode === "ios-guide"
        ? "Install on iPhone"
        : "Download the app";
  const description =
    mode === "installed"
      ? "You're using the installed Marketplace Zanzibar app on this device."
      : mode === "ios-guide"
        ? "iPhone doesn't allow direct downloads, but you can add Marketplace Zanzibar to your home screen in under a minute:"
        : mode === "prompt"
          ? "Install Marketplace Zanzibar on this device for full-screen access, quick home-screen opening, and instant alerts even when the browser is closed."
          : "This browser doesn't offer one-tap install here — follow these steps to download the app:";
  const steps =
    mode === "ios-guide"
      ? IOS_STEPS
      : mode === "manual"
        ? android
          ? ANDROID_STEPS
          : DESKTOP_STEPS
        : null;

  return (
    <div
      className="fixed inset-0 z-[95] print:hidden"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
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
            {mode === "installed" ? (
              <CheckIcon className="h-6 w-6" />
            ) : (
              <DownloadIcon className="h-6 w-6" />
            )}
          </span>
          <h2 className="mt-3 text-base font-semibold text-foreground">
            {title}
          </h2>
          <p className="mt-1 max-w-sm text-sm text-muted">{description}</p>

          {steps && (
            <ol className="mt-4 w-full max-w-sm space-y-2.5 text-left">
              {steps.map((step, index) => (
                <li key={step} className="flex items-start gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-bold text-primary">
                    {index + 1}
                  </span>
                  <span className="pt-0.5 text-sm leading-relaxed text-muted">
                    {mode === "ios-guide" && index === 0 ? (
                      <>
                        Tap the{" "}
                        <ShareIcon className="inline h-4 w-4 align-[-2px] text-foreground" />{" "}
                        Share button in the Safari toolbar.
                      </>
                    ) : (
                      step
                    )}
                  </span>
                </li>
              ))}
            </ol>
          )}

          <div className="mt-5 flex w-full max-w-sm flex-col gap-2">
            {mode === "prompt" ? (
              <>
                <Button size="lg" className="w-full" onClick={onInstall}>
                  <DownloadIcon className="h-4 w-4" />
                  Download App
                </Button>
                <Button
                  size="lg"
                  variant="secondary"
                  className="w-full"
                  onClick={onClose}
                >
                  Not now
                </Button>
              </>
            ) : (
              <Button size="lg" className="w-full" onClick={onClose}>
                Got it
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
