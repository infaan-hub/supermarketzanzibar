// Builds the 1200×630 supermarket gateway artwork as SVG: circular photo,
// supermarket name, "SCAN HERE", QR code, tagline, and location/phone line.
// Rendered to PNG server-side (sharp) as the per-supermarket Open Graph
// image for `/login/<id>`, so WhatsApp/link previews show the gateway card.

export interface SupermarketGatewayImageInput {
  name: string;
  tagline: string;
  /** Optional second line, e.g. "Stone town, Zanzibar · 0711252758". */
  detailLine?: string;
  /** Supermarket photo as a data URL, or null for the initials fallback. */
  photoDataUrl: string | null;
  /** QR code image as a data URL (PNG or SVG). */
  qrDataUrl: string;
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  return words
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");
}

export function buildSupermarketGatewaySvg(
  input: SupermarketGatewayImageInput,
): string {
  const rawName = input.name.trim() || "Supermarket";
  const name = escapeXml(rawName);
  const tagline = escapeXml(input.tagline.trim());
  const detailLine = escapeXml((input.detailLine ?? "").trim());
  const nameFontSize =
    rawName.length <= 16 ? 58 : rawName.length <= 24 ? 50 : 42;
  const font = "DejaVu Sans, Arial, Helvetica, sans-serif";

  const photoBlock = input.photoDataUrl
    ? [
        `<clipPath id="photo"><circle cx="600" cy="118" r="78"/></clipPath>`,
        `<image href="${input.photoDataUrl}" x="522" y="40" width="156" height="156" clip-path="url(#photo)" preserveAspectRatio="xMidYMid slice"/>`,
        `<circle cx="600" cy="118" r="78" fill="none" stroke="#4CAF50" stroke-width="5"/>`,
      ].join("")
    : [
        `<circle cx="600" cy="118" r="78" fill="#E8F5E9"/>`,
        `<text x="600" y="136" text-anchor="middle" font-family="${font}" font-size="46" font-weight="700" fill="#2E7D32">${escapeXml(initialsOf(rawName))}</text>`,
        `<circle cx="600" cy="118" r="78" fill="none" stroke="#4CAF50" stroke-width="5"/>`,
      ].join("");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">`,
    `<rect x="0" y="0" width="1200" height="630" fill="#ffffff"/>`,
    photoBlock,
    `<text x="600" y="254" text-anchor="middle" font-family="${font}" font-size="${nameFontSize}" font-weight="700" fill="#111827">${name}</text>`,
    `<text x="600" y="294" text-anchor="middle" font-family="${font}" font-size="24" font-weight="600" letter-spacing="8" fill="#6b7280">SCAN HERE</text>`,
    `<image href="${input.qrDataUrl}" x="510" y="310" width="180" height="180"/>`,
    tagline
      ? `<text x="600" y="536" text-anchor="middle" font-family="${font}" font-size="28" fill="#374151">${tagline}</text>`
      : "",
    detailLine
      ? `<text x="600" y="574" text-anchor="middle" font-family="${font}" font-size="22" fill="#6b7280">${detailLine}</text>`
      : "",
    `</svg>`,
  ].join("");
}
