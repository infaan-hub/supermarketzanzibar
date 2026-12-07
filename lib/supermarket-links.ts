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
): string {
  const text = `Sign in to ${supermarketName} here: ${loginUrl}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
