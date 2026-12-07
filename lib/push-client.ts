// Client-side Web Push helpers: service-worker registration and device
// subscription against the server's VAPID public key.

import { subscribePushDevice } from "@/lib/api";

/** localStorage key recording when the permission sheet was last dismissed. */
export const PUSH_PROMPT_DISMISSED_KEY = "sz-push-prompt-dismissed-at";

/** After "Not now", the permission sheet asks again after this long. */
export const PUSH_PROMPT_COOLDOWN_MS = 12 * 60 * 60 * 1000;

/**
 * iPhone/iPad detection. iOS Safari only exposes Web Push (Notification +
 * PushManager) to sites installed to the Home Screen (iOS 16.4+); in a
 * regular Safari tab both APIs are absent, so the app must guide the user
 * to install first instead of asking for permission.
 */
export function isIosDevice(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  return (
    /iphone|ipad|ipod/i.test(ua) ||
    (window.navigator.platform === "MacIntel" &&
      window.navigator.maxTouchPoints > 1)
  );
}

/** Android detection (for install guidance tailored to Android browsers). */
export function isAndroidDevice(): boolean {
  if (typeof window === "undefined") return false;
  return /android/i.test(window.navigator.userAgent);
}

/**
 * In-app browsers on iOS (WhatsApp, Instagram, Facebook, Chrome/Firefox
 * on iOS, WKWebView wrappers): home-screen shortcuts added from these
 * keep Safari/browser buttons instead of running chromeless — only
 * Safari's own Add to Home Screen creates a true standalone app.
 */
export function isInAppBrowser(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  if (
    /whatsapp|fban|fbav|instagram|line\/|twitter|musical_ly|tiktok|snapchat/i.test(
      ua,
    )
  ) {
    return true;
  }
  if (!isIosDevice()) return false;
  if (/crios|fxios|edgios/i.test(ua)) return true;
  // WKWebView wrappers usually lack Safari's version token.
  return !/version\/[\d.]+.*safari/i.test(ua) && !/safari/i.test(ua);
}

/** True when running as an installed PWA (Home Screen / standalone display). */
export function isStandaloneDisplay(): boolean {
  if (typeof window === "undefined") return false;
  if (window.matchMedia?.("(display-mode: standalone)").matches) return true;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true;
}

export function isPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "Notification" in window &&
    "serviceWorker" in navigator &&
    "PushManager" in window
  );
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding)
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(new ArrayBuffer(rawData.length));

  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export interface DevicePushSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/**
 * Subscribe this device to Web Push (registering /sw.js first) and return
 * the subscription in the shape the API expects. Returns null when push is
 * unsupported or permission was not granted.
 */
export async function subscribeDeviceToPush(
  publicKey: string,
): Promise<DevicePushSubscription | null> {
  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window)
  ) {
    return null;
  }

  const registration = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;

  const existing = await registration.pushManager.getSubscription();
  let subscription = existing;
  if (existing) {
    // A subscription created under a previous VAPID keypair can never be
    // delivered to with the current key — replace it with a fresh one.
    const currentKey = urlBase64ToUint8Array(publicKey);
    const existingKey = existing.options.applicationServerKey;
    const mismatch =
      !existingKey ||
      existingKey.byteLength !== currentKey.byteLength ||
      Array.from(new Uint8Array(existingKey)).some(
        (byte, index) => byte !== currentKey[index],
      );
    if (mismatch) {
      await existing.unsubscribe().catch(() => undefined);
      subscription = null;
    }
  }
  subscription ??= await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicKey),
  });

  // Fresh subscription: show an immediate on-device confirmation so the
  // user can instantly verify notifications reach this device's
  // notification bar (especially important on iOS installed apps).
  if (!existing) {
    await registration
      .showNotification("Notifications enabled", {
        body: "You'll receive instant alerts on this device.",
        icon: "/icon-192.png",
        badge: "/icon-192.png",
        tag: "push-enabled",
      })
      .catch(() => undefined);
  }

  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    return null;
  }
  return {
    endpoint: json.endpoint,
    keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
  };
}

export async function unsubscribeDeviceFromPush(): Promise<string | null> {
  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window)
  ) {
    return null;
  }
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return null;
  const endpoint = subscription.endpoint;
  await subscription.unsubscribe();
  return endpoint;
}

/** This browser's existing push subscription, if any (no registration). */
export async function getExistingDeviceSubscription(): Promise<DevicePushSubscription | null> {
  if (!isPushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) return null;
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return null;
  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return null;
  return {
    endpoint: json.endpoint,
    keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
  };
}

/**
 * Full opt-in used by buttons (profile page, sheet): ask the browser for
 * permission, subscribe this device, and register it with the server.
 * Returns false when permission is denied/dismissed or push is unsupported.
 */
export async function enableDeviceNotifications(
  publicKey: string,
): Promise<boolean> {
  if (!isPushSupported()) return false;
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return false;
  const subscription = await subscribeDeviceToPush(publicKey);
  if (!subscription) return false;
  await subscribePushDevice(subscription);
  return true;
}
