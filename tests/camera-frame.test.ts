import { describe, expect, it } from "vitest";
import bwipjs from "bwip-js/node";
import {
  BinaryBitmap,
  GlobalHistogramBinarizer,
  HybridBinarizer,
  MultiFormatReader,
  RGBLuminanceSource,
} from "@zxing/library";
import {
  BURST_DELAY_MS,
  BURST_WINDOW_MS,
  centreCrop,
  downscaleSize,
  shouldBurst,
  thresholdLuminance,
  toLuminance,
} from "../lib/camera-frame";

/** Build a greyscale Code 128 image (bars) from bwip-js run widths. */
function syntheticBarcodeLuminance(
  text: string,
  modulePx = 6,
  height = 80,
): { luminance: Uint8ClampedArray; width: number; height: number } {
  const raw = bwipjs.raw({
    bcid: "code128",
    text,
    height: 1,
    includetext: false,
  }) as Array<{ sbs?: number[] }>;
  const runs = raw[0]?.sbs ?? [];
  const width = runs.reduce((total, run) => total + run, 0) * modulePx + 80;
  const quiet = 40;
  const luminance = new Uint8ClampedArray(width * height).fill(255);
  let x = quiet;
  runs.forEach((run, index) => {
    const runWidth = run * modulePx;
    if (index % 2 === 0) {
      for (let column = x; column < x + runWidth; column += 1) {
        for (let row = 0; row < height; row += 1) {
          luminance[row * width + column] = 30;
        }
      }
    }
    x += runWidth;
  });
  return { luminance, width, height };
}

function decodeLuminance(
  luminance: Uint8ClampedArray,
  width: number,
  height: number,
): string | null {
  const source = new RGBLuminanceSource(
    new Uint8ClampedArray(luminance),
    width,
    height,
  );
  for (const Binarizer of [HybridBinarizer, GlobalHistogramBinarizer]) {
    try {
      const bitmap = new BinaryBitmap(new Binarizer(source));
      return new MultiFormatReader().decode(bitmap).getText();
    } catch {
      // Try the next binariser.
    }
  }
  return null;
}

describe("burst timing", () => {
  it("escalates after 1s and targets decode within 3s", () => {
    expect(BURST_DELAY_MS).toBe(1000);
    expect(BURST_WINDOW_MS).toBe(2000);
    expect(BURST_DELAY_MS + BURST_WINDOW_MS).toBeLessThanOrEqual(3000);
  });

  it("only bursts when armed long enough and not already bursting", () => {
    expect(shouldBurst(999, 0, false)).toBe(false);
    expect(shouldBurst(1999, 1000, false)).toBe(false);
    expect(shouldBurst(2000, 1000, false)).toBe(true);
    expect(shouldBurst(5000, 1000, true)).toBe(false);
    expect(shouldBurst(5000, 4500, false)).toBe(false);
  });
});

describe("frame helpers", () => {
  it("centres the crop and keeps it inside the frame", () => {
    expect(centreCrop(1000, 500)).toEqual({ sx: 140, sy: 70, sw: 720, sh: 360 });
    expect(centreCrop(100, 100, 1)).toEqual({ sx: 0, sy: 0, sw: 100, sh: 100 });
  });

  it("downscales only when wider than the maximum", () => {
    expect(downscaleSize(2560, 1440, 1280)).toEqual({ width: 1280, height: 720 });
    expect(downscaleSize(800, 600, 1280)).toEqual({ width: 800, height: 600 });
  });

  it("converts RGBA to luminance", () => {
    const rgba = [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255];
    expect(Array.from(toLuminance(rgba, 4, 1))).toEqual([76, 150, 29, 255]);
  });

  it("thresholds a noisy barcode back to clean bars that still decode", () => {
    const text = "900000000001";
    const { luminance, width, height } = syntheticBarcodeLuminance(text);
    // Add deterministic noise/uneven lighting like a phone capture.
    const noisy = new Uint8ClampedArray(luminance.length);
    for (let i = 0; i < luminance.length; i += 1) {
      const column = i % width;
      const shading = Math.round((column / width) * 60);
      const jitter = ((i * 37) % 41) - 20;
      noisy[i] = Math.max(0, Math.min(255, luminance[i] + shading + jitter));
    }

    const thresholded = thresholdLuminance(noisy);
    expect(decodeLuminance(thresholded, width, height)).toBe(text);
  });
});
