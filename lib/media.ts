// Media helpers: convert stored bytes into data URLs and generate the
// Code128 payment barcode that the original serializer produced.

import bwipjs from "bwip-js/node";

export interface Code128SvgOptions {
  /** Bar module width multiplier (1-10). */
  scale?: number;
  /** Bar height in millimetres (4-40). */
  height?: number;
  /** Print the human-readable value under the bars. */
  includeText?: boolean;
  /** Human-readable text size in points. */
  textSize?: number;
}

/**
 * Generate a Code 128 SVG for product/shelf labels. Unlike payment barcodes,
 * the raw value is encoded: Code 128 supports letters, digits and symbols.
 */
export function code128Svg(value: string, options: Code128SvgOptions = {}): string {
  const text = (value ?? "").trim();
  const printable =
    text.length > 0 &&
    text.length <= 200 &&
    [...text].every((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint >= 32 && codePoint <= 126;
    });
  if (!printable) {
    throw new Error(
      `Code 128 labels require 1-200 printable ASCII characters (received ${text.length}).`,
    );
  }

  const scale = Math.min(Math.max(Math.floor(options.scale ?? 3), 1), 10);
  const height = Math.min(Math.max(options.height ?? 12, 4), 40);
  const textSize = Math.min(Math.max(options.textSize ?? 8, 4), 24);

  return bwipjs.toSVG({
    bcid: "code128",
    text,
    scale,
    height,
    includetext: options.includeText ?? true,
    textxalign: "center",
    textsize: textSize,
    paddingwidth: 2,
    paddingheight: 2,
  });
}

/** Generate a clean SVG QR code (used for Express POS Pickup Basket codes). */
export function qrCodeSvg(value: string, scale = 4): string {
  const text = (value ?? "").trim();
  if (!text || text.length > 512) {
    throw new Error("QR code value must be between 1 and 512 characters.");
  }
  return bwipjs.toSVG({
    bcid: "qrcode",
    text,
    scale: Math.min(Math.max(Math.floor(scale), 2), 8),
    eclevel: "M",
    paddingwidth: 2,
    paddingheight: 2,
  } as Parameters<typeof bwipjs.toSVG>[0]);
}
