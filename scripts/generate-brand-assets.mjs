// Generates every Marketplace Zanzibar brand asset from `marketplace.jpeg`
// in the repo root (the supplied logo artwork on a cream background).
//
// Outputs:
//   public/logo.png                  transparent full lockup (in-app use)
//   public/logo-mark.png             transparent cart mark (tiles/headers)
//   public/icon-192.png              opaque cream app icons (lockup)
//   public/icon-512.png
//   public/icon-maskable-512.png     lockup inside the maskable safe zone
//   public/apple-touch-icon.png      opaque cream cart mark (180x180)
//   public/favicon-16x16.png         opaque cream cart mark (browser tabs)
//   public/favicon-32x32.png
//   app/favicon.ico                  multi-size ICO (16/32/48, PNG entries)
//   app/icon.png                     Next.js icon convention (512 lockup)
//   app/apple-icon.png               Next.js apple icon convention (180 cart)
//   public/manifest.webmanifest      PWA manifest (name, colours, icons)
//
// Re-run with: node scripts/generate-brand-assets.mjs

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = path.join(root, "marketplace.jpeg");

// Artwork background colour sampled from the corners of the source JPEG.
const BG = { r: 252, g: 250, b: 238 };
const BG_CSS = "#FCFAEE";
const THEME_COLOR = "#4CAF50";

function isForeground(r, g, b) {
  return Math.abs(r - BG.r) + Math.abs(g - BG.g) + Math.abs(b - BG.b) > 48;
}

/** Removes the cream background: near-background pixels become transparent,
 *  partial edge pixels are decontaminated so no cream halo survives. */
function keyOutBackground(data, width, height) {
  const out = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const r = data[i * 3];
    const g = data[i * 3 + 1];
    const b = data[i * 3 + 2];
    const d = Math.max(Math.abs(r - BG.r), Math.abs(g - BG.g), Math.abs(b - BG.b));
    let alpha;
    if (d <= 20) alpha = 0;
    else if (d >= 56) alpha = 1;
    else alpha = (d - 20) / 36;

    let outR = r;
    let outG = g;
    let outB = b;
    if (alpha > 0 && alpha < 1) {
      outR = Math.max(0, Math.min(255, (r - (1 - alpha) * BG.r) / alpha));
      outG = Math.max(0, Math.min(255, (g - (1 - alpha) * BG.g) / alpha));
      outB = Math.max(0, Math.min(255, (b - (1 - alpha) * BG.b) / alpha));
    }
    out[i * 4] = Math.round(outR);
    out[i * 4 + 1] = Math.round(outG);
    out[i * 4 + 2] = Math.round(outB);
    out[i * 4 + 3] = Math.round(alpha * 255);
  }
  return out;
}

async function cropRaw(left, top, width, height) {
  const { data, info } = await sharp(sourcePath)
    .extract({ left, top, width, height })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** Opaque cream canvas with `contentPng` centred at `widthRatio` of the size. */
async function creamIcon(contentPng, size, widthRatio) {
  const meta = await sharp(contentPng).metadata();
  const targetWidth = Math.round(size * widthRatio);
  const targetHeight = Math.round((targetWidth * (meta.height ?? 1)) / (meta.width ?? 1));
  const resized =
    targetHeight <= Math.round(size * 0.94)
      ? await sharp(contentPng).resize(targetWidth).png().toBuffer()
      : await sharp(contentPng)
          .resize({ height: Math.round(size * 0.94) })
          .png()
          .toBuffer();
  return sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: { r: BG.r, g: BG.g, b: BG.b, alpha: 1 },
    },
  })
    .composite([{ input: resized, gravity: "center" }])
    .png()
    .toBuffer();
}

/** Minimal ICO writer: PNG-compressed entries (supported since Vista). */
function buildIco(entries) {
  const headerSize = 6;
  const entrySize = 16;
  const totalHeader = headerSize + entrySize * entries.length;
  const header = Buffer.alloc(totalHeader);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  let offset = totalHeader;
  const parts = [header];
  entries.forEach((entry, index) => {
    const base = headerSize + entrySize * index;
    header.writeUInt8(entry.size >= 256 ? 0 : entry.size, base);
    header.writeUInt8(entry.size >= 256 ? 0 : entry.size, base + 1);
    header.writeUInt8(0, base + 2);
    header.writeUInt8(0, base + 3);
    header.writeUInt16LE(1, base + 4);
    header.writeUInt16LE(32, base + 6);
    header.writeUInt32LE(entry.data.length, base + 8);
    header.writeUInt32LE(offset, base + 12);
    offset += entry.data.length;
    parts.push(entry.data);
  });
  return Buffer.concat(parts);
}

async function main() {
  const { data, info } = await sharp(sourcePath).raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;

  // Content bounds of the whole lockup.
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  const rowHasForeground = new Array(height).fill(false);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * channels;
      if (isForeground(data[i], data[i + 1], data[i + 2])) {
        rowHasForeground[y] = true;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) throw new Error(`No logo content found in ${sourcePath}`);

  // The artwork is stacked in horizontal bands separated by empty rows:
  // cart body, cart wheels, then the two wordmark lines. The cart mark is
  // the first two bands (body + wheels).
  const bands = [];
  let bandStart = -1;
  let emptyRun = 0;
  for (let y = minY; y <= maxY; y += 1) {
    if (rowHasForeground[y]) {
      if (bandStart < 0) bandStart = y;
      emptyRun = 0;
    } else {
      emptyRun += 1;
      if (bandStart >= 0 && emptyRun >= 4) {
        bands.push({ start: bandStart, end: y - emptyRun });
        bandStart = -1;
        emptyRun = 0;
      }
    }
  }
  if (bandStart >= 0) bands.push({ start: bandStart, end: maxY });
  const cartBottom = (bands[1] ?? bands[0]).end + 1;
  let cartMinX = width;
  let cartMaxX = -1;
  for (let y = minY; y < cartBottom; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * channels;
      if (isForeground(data[i], data[i + 1], data[i + 2])) {
        if (x < cartMinX) cartMinX = x;
        if (x > cartMaxX) cartMaxX = x;
      }
    }
  }

  const pad = 8;
  const lockupBox = {
    left: Math.max(0, minX - pad),
    top: Math.max(0, minY - pad),
    width: Math.min(width, maxX + pad + 1) - Math.max(0, minX - pad),
    height: Math.min(height, maxY + pad + 1) - Math.max(0, minY - pad),
  };
  const cartBox = {
    left: Math.max(0, cartMinX - pad),
    top: Math.max(0, minY - pad),
    width: Math.min(width, cartMaxX + pad + 1) - Math.max(0, cartMinX - pad),
    height: Math.min(height, cartBottom + pad) - Math.max(0, minY - pad),
  };

  // Transparent lockup at native resolution (source is 533px wide, plenty
  // for in-app display sizes). A light median pass tames JPEG noise before
  // the background is keyed out.
  const lockupRaw = await cropRaw(lockupBox.left, lockupBox.top, lockupBox.width, lockupBox.height);
  const lockupRgba = keyOutBackground(lockupRaw.data, lockupRaw.width, lockupRaw.height);
  const logoPng = await sharp(lockupRgba, {
    raw: { width: lockupRaw.width, height: lockupRaw.height, channels: 4 },
  })
    .median(1)
    .png()
    .toBuffer();

  // Transparent cart mark, normalised to 640px wide.
  const cartRaw = await cropRaw(cartBox.left, cartBox.top, cartBox.width, cartBox.height);
  const cartRgba = keyOutBackground(cartRaw.data, cartRaw.width, cartRaw.height);
  const markPng = await sharp(cartRgba, {
    raw: { width: cartRaw.width, height: cartRaw.height, channels: 4 },
  })
    .median(1)
    .resize({ width: 640 })
    .png()
    .toBuffer();
  const markMeta = await sharp(markPng).metadata();
  const logoMeta = await sharp(logoPng).metadata();

  const icon512 = await creamIcon(logoPng, 512, 0.84);
  const iconMaskable512 = await creamIcon(logoPng, 512, 0.66);
  const icon192 = await creamIcon(logoPng, 192, 0.84);
  const apple180 = await creamIcon(markPng, 180, 0.88);
  const favicon32 = await creamIcon(markPng, 32, 0.92);
  const favicon16 = await creamIcon(markPng, 16, 0.92);
  const favicon48 = await creamIcon(markPng, 48, 0.88);

  await mkdir(path.join(root, "public"), { recursive: true });
  await mkdir(path.join(root, "app"), { recursive: true });

  const writes = [
    ["public/logo.png", logoPng],
    ["public/logo-mark.png", markPng],
    ["public/icon-512.png", icon512],
    ["public/icon-maskable-512.png", iconMaskable512],
    ["public/icon-192.png", icon192],
    ["public/apple-touch-icon.png", apple180],
    ["public/favicon-32x32.png", favicon32],
    ["public/favicon-16x16.png", favicon16],
    ["app/icon.png", icon512],
    ["app/apple-icon.png", apple180],
    [
      "app/favicon.ico",
      buildIco([
        { size: 16, data: favicon16 },
        { size: 32, data: favicon32 },
        { size: 48, data: favicon48 },
      ]),
    ],
  ];
  for (const [relative, contents] of writes) {
    await writeFile(path.join(root, relative), contents);
    console.log(`wrote ${relative} (${contents.length} bytes)`);
  }

  const manifest = {
    name: "Marketplace Zanzibar",
    short_name: "Marketplace",
    description:
      "Marketplace Zanzibar point of sale, 3D store, barcode inventory, and order analytics platform",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: BG_CSS,
    theme_color: THEME_COLOR,
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
  await writeFile(
    path.join(root, "public/manifest.webmanifest"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  console.log("wrote public/manifest.webmanifest");
  console.log(
    JSON.stringify(
      {
        logo: { width: logoMeta.width, height: logoMeta.height },
        mark: { width: markMeta.width, height: markMeta.height },
        lockupBox,
        cartBox,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
