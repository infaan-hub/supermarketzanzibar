// Pure helpers for captured camera frames used by the burst decoder.
//
// The POS camera normally decodes the live video stream. When a barcode has
// not decoded within BURST_DELAY_MS, the scanner captures still frames and
// tries centre-crop / downscaled / thresholded variants in the background
// for up to BURST_WINDOW_MS, so a hard label decodes within ~3s while the
// cashier keeps working.

export const BURST_DELAY_MS = 1000;
export const BURST_WINDOW_MS = 2000;
export const BURST_INTERVAL_MS = 120;

export interface CropBounds {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/** Centre crop of a frame (the barcode area the scanner overlay frames). */
export function centreCrop(
  width: number,
  height: number,
  scale = 0.72,
): CropBounds {
  const fraction = Math.min(1, Math.max(0.1, scale));
  const sw = Math.max(1, Math.round(width * fraction));
  const sh = Math.max(1, Math.round(height * fraction));
  return {
    sx: Math.round((width - sw) / 2),
    sy: Math.round((height - sh) / 2),
    sw,
    sh,
  };
}

/** Output size when a frame is downscaled to at most `maxWidth` px wide. */
export function downscaleSize(
  width: number,
  height: number,
  maxWidth: number,
): { width: number; height: number } {
  if (width <= maxWidth || width <= 0) return { width, height };
  return {
    width: maxWidth,
    height: Math.max(1, Math.round((height * maxWidth) / width)),
  };
}

/** Convert RGBA pixel data to a single-channel luminance array. */
export function toLuminance(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
): Uint8ClampedArray {
  const luminance = new Uint8ClampedArray(width * height);
  for (let i = 0, p = 0; i < luminance.length; i += 1, p += 4) {
    luminance[i] = Math.round(
      rgba[p] * 0.299 + rgba[p + 1] * 0.587 + rgba[p + 2] * 0.114,
    );
  }
  return luminance;
}

/** Binarise luminance with an Otsu threshold (0 = bar, 255 = space). */
export function thresholdLuminance(
  luminance: ArrayLike<number>,
): Uint8ClampedArray {
  const histogram = new Array<number>(256).fill(0);
  for (let i = 0; i < luminance.length; i += 1) {
    histogram[Math.max(0, Math.min(255, luminance[i] | 0))] += 1;
  }

  const total = luminance.length;
  let sum = 0;
  for (let i = 0; i < 256; i += 1) sum += i * histogram[i];

  let sumBackground = 0;
  let weightBackground = 0;
  let maxVariance = -1;
  let threshold = 128;
  for (let i = 0; i < 256; i += 1) {
    weightBackground += histogram[i];
    if (weightBackground === 0) continue;
    const weightForeground = total - weightBackground;
    if (weightForeground === 0) break;
    sumBackground += i * histogram[i];
    const meanBackground = sumBackground / weightBackground;
    const meanForeground = (sum - sumBackground) / weightForeground;
    const variance =
      weightBackground *
      weightForeground *
      (meanBackground - meanForeground) *
      (meanBackground - meanForeground);
    if (variance > maxVariance) {
      maxVariance = variance;
      threshold = i;
    }
  }

  const result = new Uint8ClampedArray(luminance.length);
  for (let i = 0; i < luminance.length; i += 1) {
    result[i] = luminance[i] <= threshold ? 0 : 255;
  }
  return result;
}

/** True when the scanner has waited long enough to escalate to burst mode. */
export function shouldBurst(
  now: number,
  armedAt: number,
  bursting: boolean,
): boolean {
  return !bursting && armedAt > 0 && now - armedAt >= BURST_DELAY_MS;
}
