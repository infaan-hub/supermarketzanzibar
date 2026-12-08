// Per-supermarket sign-in links: the public URL each supermarket's staff
// use (`/login/<id>`), the QR/share builders around it, and the WhatsApp
// deep link that opens a ready-to-send message containing that URL.

export function supermarketLoginPath(supermarketId: string): string {
  return `/login/${supermarketId}`;
}

/** Absolute sign-in URL for one supermarket on the given origin. */
export function supermarketLoginUrl(
  origin: string,
  supermarketId: string,
): string {
  return `${origin.replace(/\/+$/, "")}${supermarketLoginPath(supermarketId)}`;
}

/** Ready-to-send WhatsApp message (link preview uses the login page's
 *  per-supermarket Open Graph tags). */
export function whatsappShareUrl(
  loginUrl: string,
  supermarketName: string,
  description?: string,
): string {
  const text = description
    ? `${description}
Sign in to ${supermarketName} here: ${loginUrl}`
    : `Sign in to ${supermarketName} here: ${loginUrl}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/** localStorage key for the supermarket gateway last opened on this device. */
export const LAST_SUPERMARKET_GATEWAY_KEY = "sz-last-supermarket-gateway";

/**
 * Remember the supermarket gateway (`/login/<id>`) opened on this device,
 * so the installed app launching at `/` can go straight back to it.
 */
export function rememberSupermarketGateway(supermarketId: string): void {
  if (typeof window === "undefined") return;
  if (!/^\d+$/.test(supermarketId)) return;
  try {
    window.localStorage.setItem(LAST_SUPERMARKET_GATEWAY_KEY, supermarketId);
  } catch {
    // Storage unavailable (private mode) — redirect fallback just skips.
  }
}

/** The last supermarket gateway opened here, or null when none/unknown. */
export function recallLastSupermarketGateway(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const value = window.localStorage.getItem(LAST_SUPERMARKET_GATEWAY_KEY);
    return value && /^\d+$/.test(value) ? value : null;
  } catch {
    return null;
  }
}
