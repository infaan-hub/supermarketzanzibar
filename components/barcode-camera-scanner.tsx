// Device-camera barcode scanner.
//
// Uses ZXing through the browser's MediaDevices API. Hardware keyboard-wedge
// scanners keep working through the normal barcode inputs; this component adds
// a camera option for phones, tablets and webcams.
//
// Two modes:
// - Legacy (default): a decode is reported through `onScan` and the caller
//   is awaited before the next scan; beeps play after the caller settles.
// - Optimistic (`optimistic`): a valid decode beeps immediately and the
//   caller adds the scan provisionally (`onOptimisticScan`), then verifies
//   it in the background through `onScan`. A verification that returns
//   false plays the decline buzz. If no barcode has decoded within 1s, the
//   scanner captures still frames and burst-decodes centre-crop / downscaled
//   / thresholded variants in the background for up to 2s, so hard labels
//   normally decode within 3s while the cashier keeps working.
//
// The component asks for camera permission only when the user starts it, stops
// the media tracks when it is closed or unmounted, and reports common camera
// failures (permission denied, no camera, insecure origin, ...) in plain text.

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  BrowserMultiFormatReader as BrowserMultiFormatReaderType,
  IScannerControls,
} from "@zxing/browser";
import { Button } from "@/components/ui/button";
import { CameraIcon, CloseIcon } from "@/components/ui/icons";
import { cn } from "@/lib/utils";
import {
  BURST_INTERVAL_MS,
  BURST_WINDOW_MS,
  centreCrop,
  downscaleSize,
  shouldBurst,
  thresholdLuminance,
  toLuminance,
} from "@/lib/camera-frame";

export interface BarcodeCameraScannerProps {
  /** Called with the normalized text of each decoded barcode. In optimistic
   *  mode this is the background verification: it settles the provisional
   *  scan and returns false to trigger the decline buzz + rollback. */
  onScan: (barcode: string) => boolean | void | Promise<boolean | void>;
  /** Synchronous provisional handling on decode (optimistic mode only).
   *  Return false when the barcode is already known locally (duplicate) so
   *  the scanner buzzes the decline immediately and skips verification. */
  onOptimisticScan?: (barcode: string) => boolean | void;
  /** Enable instant accept beep + background verification + 1s burst mode. */
  optimistic?: boolean;
  disabled?: boolean;
  /** Keep the camera open after a successful scan (useful at the POS). */
  continuous?: boolean;
  /** Play a short confirmation beep for every accepted scan. */
  beepOnScan?: boolean;
  /** Play a lower double buzz when `onScan` returns false (duplicate/rejected). */
  rejectBeepOnScan?: boolean;
  /** Render style. "compact" (default) is the small inline block used on the
   *  general POS and stock screens. "card" is the full scanner card used on
   *  the camera-first POS pages: header with close, 4:3 preview with corner
   *  brackets and a scanline, a "Checking…" banner while a scan verifies,
   *  the last code as a chip, helper text, the hint and a stop button. */
  variant?: "compact" | "card";
  /** Card header title (card variant only). */
  title?: string;
  /** Called after the close button stops the camera (card variant only). */
  onClose?: () => void;
  /** Helper text shown under the preview (card variant only). */
  helperText?: string;
  className?: string;
  startLabel?: string;
  /** Text shown under the live camera preview. */
  activeHint?: string;
}

type ScannerStatus = "idle" | "starting" | "active";

// A repeated code is only accepted again after it has been out of view for a
// moment. This makes one physical presentation count once while still allowing
// the same product to be scanned repeatedly for stock counting.
const CODE_REARM_MS = 1000;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => window.setTimeout(resolve, ms));

function playBeep(context: AudioContext | null): void {
  if (!context) return;

  try {
    if (context.state === "suspended") void context.resume();

    const start = context.currentTime;
    const oscillator = context.createOscillator();
    const gain = context.createGain();

    oscillator.type = "square";
    oscillator.frequency.setValueAtTime(1200, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.16, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.12);

    oscillator.connect(gain);
    oscillator.connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.14);
  } catch {
    // Audio is a nicety; scanning must keep working without it.
  }

  try {
    navigator.vibrate?.(60);
  } catch {
    // Vibration is optional.
  }
}

function playRejectBeep(context: AudioContext | null): void {
  if (!context) return;

  try {
    if (context.state === "suspended") void context.resume();

    const start = context.currentTime;
    const first = context.createOscillator();
    const firstGain = context.createGain();
    first.type = "square";
    first.frequency.setValueAtTime(220, start);
    firstGain.gain.setValueAtTime(0.0001, start);
    firstGain.gain.exponentialRampToValueAtTime(0.15, start + 0.01);
    firstGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.12);
    first.connect(firstGain);
    firstGain.connect(context.destination);
    first.start(start);
    first.stop(start + 0.13);

    const second = context.createOscillator();
    const secondGain = context.createGain();
    second.type = "square";
    second.frequency.setValueAtTime(170, start + 0.16);
    secondGain.gain.setValueAtTime(0.0001, start + 0.16);
    secondGain.gain.exponentialRampToValueAtTime(0.14, start + 0.17);
    secondGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.3);
    second.connect(secondGain);
    secondGain.connect(context.destination);
    second.start(start + 0.16);
    second.stop(start + 0.32);
  } catch {
    // Audio is a nicety; scanning must keep working without it.
  }

  try {
    navigator.vibrate?.([70, 50, 70]);
  } catch {
    // Vibration is optional.
  }
}

function describeCameraError(error: unknown): string {
  const name =
    error instanceof DOMException
      ? error.name
      : typeof error === "object" && error !== null && "name" in error
        ? String((error as { name: unknown }).name)
        : "";

  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
      return "Camera permission was denied. Allow camera access in your browser settings and try again.";
    case "NotFoundError":
    case "DevicesNotFoundError":
      return "No camera was found on this device.";
    case "NotReadableError":
    case "TrackStartError":
      return "The camera is already in use by another application.";
    case "OverconstrainedError":
    case "ConstraintNotSatisfiedError":
      return "This camera does not support the requested video mode.";
    case "SecurityError":
      return "Camera access requires HTTPS or localhost.";
    case "NotSupportedError":
      return "This browser does not support camera barcode scanning.";
    default:
      return error instanceof Error
        ? error.message
        : "Unable to start the camera.";
  }
}

function cameraIsSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

type FoundOutcome = "handled" | "ignored";

export function BarcodeCameraScanner({
  onScan,
  onOptimisticScan,
  optimistic = false,
  disabled = false,
  continuous = false,
  beepOnScan = false,
  rejectBeepOnScan = false,
  variant = "compact",
  title = "Camera scanner",
  onClose,
  helperText,
  className,
  startLabel = "Scan with camera",
  activeHint = "Hold the camera 15–20 cm from the barcode.",
}: BarcodeCameraScannerProps) {
  const [status, setStatus] = useState<ScannerStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [lastScan, setLastScan] = useState<string | null>(null);
  const [supported, setSupported] = useState(true);
  const [bursting, setBursting] = useState(false);
  // Number of optimistic scans still verifying in the background (card mode
  // shows a "Checking…" banner while this is above zero).
  const [checkingCount, setCheckingCount] = useState(0);

  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const readerRef = useRef<BrowserMultiFormatReaderType | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const runIdRef = useRef(0);
  const processingRef = useRef(false);
  const lastCodeRef = useRef<string | null>(null);
  const lastMissAtRef = useRef(0);
  const armedRef = useRef(true);
  // Optimistic mode state.
  const inFlightRef = useRef<Set<string>>(new Set());
  const armedAtRef = useRef(0);
  const burstActiveRef = useRef(false);
  const burstRunRef = useRef(0);
  const burstDecodeRef = useRef<((canvas: HTMLCanvasElement) => string | null) | null>(null);
  const burstStarterRef = useRef<(() => void) | null>(null);

  const onScanRef = useRef(onScan);
  const onOptimisticScanRef = useRef(onOptimisticScan);
  const optimisticRef = useRef(optimistic);
  const continuousRef = useRef(continuous);
  const beepOnScanRef = useRef(beepOnScan);
  const rejectBeepOnScanRef = useRef(rejectBeepOnScan);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    onOptimisticScanRef.current = onOptimisticScan;
  }, [onOptimisticScan]);

  useEffect(() => {
    optimisticRef.current = optimistic;
  }, [optimistic]);

  useEffect(() => {
    continuousRef.current = continuous;
  }, [continuous]);

  useEffect(() => {
    beepOnScanRef.current = beepOnScan;
  }, [beepOnScan]);

  useEffect(() => {
    rejectBeepOnScanRef.current = rejectBeepOnScan;
  }, [rejectBeepOnScan]);

  useEffect(() => {
    setSupported(cameraIsSupported());
  }, []);

  const releaseCamera = useCallback(() => {
    burstRunRef.current += 1;
    burstActiveRef.current = false;
    inFlightRef.current.clear();

    const controls = controlsRef.current;
    controlsRef.current = null;
    try {
      controls?.stop();
    } catch {
      // The browser may already have stopped the stream.
    }

    const stream = streamRef.current;
    streamRef.current = null;
    stream?.getTracks().forEach((track) => track.stop());

    const video = videoRef.current;
    if (video) video.srcObject = null;

    readerRef.current = null;
    burstDecodeRef.current = null;
    burstStarterRef.current = null;
  }, []);

  const stopCamera = useCallback(() => {
    // Invalidate a permission request that is still resolving.
    runIdRef.current += 1;
    releaseCamera();
    setBursting(false);
    setCheckingCount(0);

    const audio = audioContextRef.current;
    audioContextRef.current = null;
    if (audio) void audio.close().catch(() => undefined);

    setStatus("idle");
  }, [releaseCamera]);

  const startCamera = useCallback(async () => {
    if (disabled || status === "starting" || status === "active") return;
    setError(null);

    if (!window.isSecureContext) {
      setError("Camera access requires HTTPS or localhost.");
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setSupported(false);
      setError("Camera scanning is not supported in this browser.");
      return;
    }

    // Request camera access directly inside the button gesture. Delaying this
    // call until an effect or dynamic import breaks camera startup on mobile
    // browsers that require a live user activation.
    const runId = ++runIdRef.current;
    setStatus("starting");
    processingRef.current = false;
    lastCodeRef.current = null;
    lastMissAtRef.current = 0;
    armedRef.current = true;
    armedAtRef.current = 0;
    inFlightRef.current.clear();
    setCheckingCount(0);

    if (!audioContextRef.current) {
      try {
        audioContextRef.current = new AudioContext();
        void audioContextRef.current.resume().catch(() => undefined);
      } catch {
        audioContextRef.current = null;
      }
    }

    let stream: MediaStream | null = null;
    try {
      try {
        // Prefer 1440p: on the 49mm sheet cards a 1080p frame gives only
        // ~1.4px per barcode module at 25cm, which ZXing often misses;
        // 1440p raises that to ~1.9px and decodes reliably. Devices that
        // cap out lower negotiate the next best size because these are
        // ideal constraints.
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 2560 },
            height: { ideal: 1440 },
          },
        });
      } catch (cameraError) {
        const name =
          typeof cameraError === "object" && cameraError !== null && "name" in cameraError
            ? String((cameraError as { name: unknown }).name)
            : "";
        if (name !== "OverconstrainedError" && name !== "NotFoundError") {
          throw cameraError;
        }
        // Retry with browser defaults if the rear camera or requested size
        // is unavailable on this device.
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: true,
        });
      }

      if (runId !== runIdRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) throw new Error("The camera preview could not be created.");
      video.srcObject = stream;
      video.muted = true;
      video.playsInline = true;
      await video.play();

      const [
        { BrowserMultiFormatReader, BarcodeFormat },
        {
          DecodeHintType,
          RGBLuminanceSource,
          BinaryBitmap,
          HybridBinarizer,
          GlobalHistogramBinarizer,
          MultiFormatReader,
        },
      ] = await Promise.all([
        import("@zxing/browser"),
        import("@zxing/library"),
      ]);
      if (runId !== runIdRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      const hints = new Map([[DecodeHintType.TRY_HARDER, true]]);
      const formats = [
        BarcodeFormat.CODE_128,
        BarcodeFormat.CODE_39,
        BarcodeFormat.EAN_13,
        BarcodeFormat.EAN_8,
        BarcodeFormat.UPC_A,
        BarcodeFormat.UPC_E,
        BarcodeFormat.ITF,
        BarcodeFormat.CODABAR,
      ];

      // TRY_HARDER makes ZXing spend extra effort on marginal frames
      // (small, slightly blurred or angled barcodes) that the default
      // single-pass decode often misses. Optimistic mode polls faster
      // because verification no longer blocks the next label.
      const reader = new BrowserMultiFormatReader(hints, {
        delayBetweenScanAttempts: optimisticRef.current ? 80 : 200,
        delayBetweenScanSuccess: 300,
      });
      reader.possibleFormats = formats;
      readerRef.current = reader;

      // Burst decoder for captured still frames (optimistic mode). Runs one
      // variant at a time with yields between attempts so the page stays
      // responsive while the workflow continues.
      const burstReader = new MultiFormatReader();
      const burstHints = new Map(hints);
      (burstHints as Map<unknown, unknown>).set(
        DecodeHintType.POSSIBLE_FORMATS,
        formats,
      );
      burstDecodeRef.current = (canvas: HTMLCanvasElement): string | null => {
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context || canvas.width === 0 || canvas.height === 0) return null;
        let imageData: ImageData;
        try {
          imageData = context.getImageData(0, 0, canvas.width, canvas.height);
        } catch {
          return null;
        }
        const luminance = toLuminance(
          imageData.data,
          canvas.width,
          canvas.height,
        );
        for (const Binarizer of [HybridBinarizer, GlobalHistogramBinarizer]) {
          try {
            const source = new RGBLuminanceSource(
              new Uint8ClampedArray(luminance),
              canvas.width,
              canvas.height,
            );
            const bitmap = new BinaryBitmap(new Binarizer(source));
            const result = burstReader.decode(bitmap, burstHints);
            const text = result.getText().trim();
            if (text) return text;
          } catch {
            // Try the next binariser / variant.
          }
        }
        return null;
      };

      const grabFrame = (variant: 0 | 1 | 2): HTMLCanvasElement | null => {
        const currentVideo = videoRef.current;
        if (!currentVideo || currentVideo.videoWidth === 0) return null;
        const vw = currentVideo.videoWidth;
        const vh = currentVideo.videoHeight;
        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) return null;

        if (variant === 1) {
          const size = downscaleSize(vw, vh, 1280);
          canvas.width = size.width;
          canvas.height = size.height;
          context.drawImage(currentVideo, 0, 0, vw, vh, 0, 0, size.width, size.height);
        } else {
          const crop = centreCrop(vw, vh, 0.72);
          const size = downscaleSize(crop.sw, crop.sh, 1600);
          canvas.width = size.width;
          canvas.height = size.height;
          context.drawImage(
            currentVideo,
            crop.sx,
            crop.sy,
            crop.sw,
            crop.sh,
            0,
            0,
            size.width,
            size.height,
          );
        }

        if (variant === 2) {
          try {
            const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
            const binary = thresholdLuminance(
              toLuminance(imageData.data, canvas.width, canvas.height),
            );
            for (let i = 0; i < binary.length; i += 1) {
              const offset = i * 4;
              imageData.data[offset] = binary[i];
              imageData.data[offset + 1] = binary[i];
              imageData.data[offset + 2] = binary[i];
              imageData.data[offset + 3] = 255;
            }
            context.putImageData(imageData, 0, 0);
          } catch {
            // Fall back to the unthresholded crop.
          }
        }
        return canvas;
      };

      // Unified handling for a decoded barcode, from either the live stream
      // or a burst-captured frame.
      const handleFound = (rawBarcode: string): FoundOutcome => {
        const barcode = rawBarcode.trim();
        if (!barcode) return "ignored";
        lastMissAtRef.current = 0;
        if (!armedRef.current && barcode === lastCodeRef.current) {
          return "handled";
        }
        if (inFlightRef.current.has(barcode)) return "handled";

        lastCodeRef.current = barcode;
        armedRef.current = false;
        armedAtRef.current = Date.now();
        setLastScan(barcode);

        if (optimisticRef.current) {
          let locallyAccepted = true;
          const optimisticHandler = onOptimisticScanRef.current;
          if (optimisticHandler) {
            try {
              locallyAccepted = optimisticHandler(barcode) !== false;
            } catch {
              locallyAccepted = false;
            }
          }
          if (!locallyAccepted) {
            if (rejectBeepOnScanRef.current) {
              playRejectBeep(audioContextRef.current);
            }
            return "handled";
          }

          inFlightRef.current.add(barcode);
          setCheckingCount(inFlightRef.current.size);
          if (beepOnScanRef.current) playBeep(audioContextRef.current);
          setError(null);

          void Promise.resolve(onScanRef.current(barcode))
            .then((accepted) => {
              if (accepted === false && rejectBeepOnScanRef.current) {
                playRejectBeep(audioContextRef.current);
              }
            })
            .catch((scanError: unknown) => {
              setError(
                scanError instanceof Error
                  ? scanError.message
                  : "The barcode could not be processed.",
              );
              if (rejectBeepOnScanRef.current) {
                playRejectBeep(audioContextRef.current);
              }
            })
            .finally(() => {
              inFlightRef.current.delete(barcode);
              setCheckingCount(inFlightRef.current.size);
            });
          return "handled";
        }

        if (processingRef.current) return "ignored";
        processingRef.current = true;
        setError(null);

        void Promise.resolve(onScanRef.current(barcode))
          .then((accepted) => {
            if (accepted === false) {
              if (rejectBeepOnScanRef.current) {
                playRejectBeep(audioContextRef.current);
              }
            } else if (beepOnScanRef.current) {
              playBeep(audioContextRef.current);
            }
          })
          .catch((scanError: unknown) => {
            setError(
              scanError instanceof Error
                ? scanError.message
                : "The barcode could not be processed.",
            );
          })
          .finally(() => {
            processingRef.current = false;
            if (!continuousRef.current) {
              try {
                controlsRef.current?.stop();
              } catch {
                // Already stopped.
              }
              controlsRef.current = null;
              setStatus("idle");
            }
          });
        return "handled";
      };

      // Burst escalation: capture still frames and decode variants in the
      // background until the window expires or a barcode decodes.
      const runBurst = async (): Promise<void> => {
        if (burstActiveRef.current) return;
        burstActiveRef.current = true;
        setBursting(true);
        const token = ++burstRunRef.current;
        const deadline = Date.now() + BURST_WINDOW_MS;
        let decoded = false;
        try {
          while (
            Date.now() < deadline &&
            burstRunRef.current === token &&
            armedRef.current &&
            runIdRef.current === runId
          ) {
            for (const variant of [0, 1, 2] as const) {
              if (
                burstRunRef.current !== token ||
                !armedRef.current ||
                Date.now() >= deadline
              ) {
                break;
              }
              const canvas = grabFrame(variant);
              const decode = burstDecodeRef.current;
              if (canvas && decode) {
                const text = decode(canvas);
                if (text && handleFound(text) === "handled") {
                  decoded = true;
                  break;
                }
              }
              await sleep(30);
            }
            if (decoded) break;
            await sleep(BURST_INTERVAL_MS);
          }
        } finally {
          if (burstRunRef.current === token) {
            burstActiveRef.current = false;
            setBursting(false);
            if (armedRef.current) armedAtRef.current = Date.now();
          }
        }
      };
      burstStarterRef.current = () => void runBurst();

      const handleDecode: Parameters<BrowserMultiFormatReaderType["decodeFromStream"]>[2] = (
        result,
        decodeError,
        callbackControls,
      ) => {
        if (!result) {
          if (!armedRef.current && decodeError) {
            if (lastMissAtRef.current === 0) {
              lastMissAtRef.current = Date.now();
            } else if (Date.now() - lastMissAtRef.current >= CODE_REARM_MS) {
              armedRef.current = true;
              armedAtRef.current = Date.now();
              lastMissAtRef.current = 0;
            }
          }
          return;
        }

        const outcome = handleFound(result.getText());
        if (outcome === "handled" && !continuousRef.current && !optimisticRef.current) {
          try {
            callbackControls.stop();
          } catch {
            // Already stopped.
          }
          if (controlsRef.current === callbackControls) {
            controlsRef.current = null;
          }
          setStatus("idle");
        }
      };

      const controls = await reader.decodeFromStream(
        stream,
        video,
        handleDecode,
      );
      if (runId !== runIdRef.current) {
        controls.stop();
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      controlsRef.current = controls;
      armedAtRef.current = Date.now();
      setStatus("active");
    } catch (cameraError) {
      if (stream && stream !== streamRef.current) {
        stream.getTracks().forEach((track) => track.stop());
      }
      if (runId !== runIdRef.current) return;
      releaseCamera();
      setBursting(false);
      setStatus("idle");
      setError(describeCameraError(cameraError));
    }
  }, [disabled, releaseCamera, status]);

  // Escalate to burst capture when a label has sat in view undecided for 1s.
  useEffect(() => {
    if (status !== "active" || !optimistic) return;
    const timer = window.setInterval(() => {
      if (
        armedRef.current &&
        shouldBurst(Date.now(), armedAtRef.current, burstActiveRef.current)
      ) {
        burstStarterRef.current?.();
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [status, optimistic]);

  useEffect(() => {
    if (disabled && status !== "idle") stopCamera();
  }, [disabled, status, stopCamera]);

  useEffect(() => {
    return () => {
      runIdRef.current += 1;
      releaseCamera();
      const audio = audioContextRef.current;
      audioContextRef.current = null;
      if (audio) void audio.close().catch(() => undefined);
    };
  }, [releaseCamera]);

  if (variant === "card") {
    return (
      <div className={cn("space-y-3", className)}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <CameraIcon className="h-4 w-4 shrink-0 text-primary" />
            <p className="truncate text-[13px] font-semibold text-white sm:text-sm">
              {title}
            </p>
            {status === "active" && (
              <span className="rounded-md bg-[#4CAF50]/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.14em] text-[#7ed784]">
                Live
              </span>
            )}
          </div>
          <button
            type="button"
            aria-label="Close scanner"
            onClick={() => {
              stopCamera();
              onClose?.();
            }}
            className="rounded-lg p-1.5 text-muted transition-colors hover:bg-white/[0.07] hover:text-white"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        </div>

        {status === "idle" && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => void startCamera()}
            disabled={disabled}
            className="w-full"
          >
            <CameraIcon className="h-5 w-5" />
            {startLabel}
          </Button>
        )}

        {/* Always mounted (hidden when idle) so the video ref exists the
            moment the start button requests the camera. */}
        <div
          className={
            status === "idle"
              ? "hidden"
              : "overflow-hidden rounded-2xl border border-border bg-black"
          }
        >
          <div className="relative">
            <video
              ref={videoRef}
              className="aspect-[4/3] w-full object-cover"
              autoPlay
              muted
              playsInline
            />
            {status === "active" && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
              >
                <div className="absolute inset-x-8 top-1/2 h-[58%] -translate-y-1/2 sm:inset-x-12">
                  <span className="absolute left-0 top-0 h-8 w-8 rounded-tl-xl border-l-[3px] border-t-[3px] border-white/85 sm:h-9 sm:w-9" />
                  <span className="absolute right-0 top-0 h-8 w-8 rounded-tr-xl border-r-[3px] border-t-[3px] border-white/85 sm:h-9 sm:w-9" />
                  <span className="absolute bottom-0 left-0 h-8 w-8 rounded-bl-xl border-b-[3px] border-l-[3px] border-white/85 sm:h-9 sm:w-9" />
                  <span className="absolute bottom-0 right-0 h-8 w-8 rounded-br-xl border-b-[3px] border-r-[3px] border-white/85 sm:h-9 sm:w-9" />
                  <span className="scanner-scanline absolute left-2 right-2 top-2 h-0.5 rounded-full bg-primary shadow-[0_0_12px_rgba(76,175,80,0.9)]" />
                </div>
              </div>
            )}
            {checkingCount > 0 && (
              <div className="absolute inset-x-0 top-0 bg-primary/90 px-3 py-1.5 text-center text-xs font-bold text-canvas">
                Checking…
              </div>
            )}
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-border bg-background p-2 sm:p-3">
            <p className="text-[10px] text-muted sm:text-xs" aria-live="polite">
              {status === "starting"
                ? "Requesting camera permission…"
                : bursting
                  ? "Hard barcode — capturing frames…"
                  : activeHint}
            </p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={stopCamera}
            >
              Stop camera
            </Button>
          </div>
        </div>

        {lastScan && (
          <p className="inline-flex max-w-full items-center gap-2 rounded-full bg-primary/10 px-3 py-1 text-xs">
            <span className="shrink-0 text-muted">Last scan</span>
            <span className="truncate font-mono text-foreground">{lastScan}</span>
          </p>
        )}

        {helperText && <p className="text-xs text-muted">{helperText}</p>}

        {!supported && status === "idle" && (
          <p className="text-xs text-muted">
            Camera scanning needs a supported browser on HTTPS or localhost.
          </p>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-md border border-danger/20 bg-danger/10 p-2 text-xs text-danger sm:p-2.5 sm:text-sm"
          >
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className={cn("space-y-2", className)}>
      {status === "idle" && (
        <Button
          type="button"
          variant="secondary"
          onClick={() => void startCamera()}
          disabled={disabled}
        >
          <CameraIcon className="h-5 w-5" />
          {startLabel}
        </Button>
      )}
      <div className={status === "idle" ? "hidden" : "overflow-hidden rounded-lg border border-border bg-black"}>
        <div className="relative">
          <video
            ref={videoRef}
            className="h-40 w-full object-cover sm:h-56 lg:h-64"
            autoPlay
            muted
            playsInline
          />
          {status === "active" && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center p-5 sm:p-8"
            >
              <div className="h-full w-full rounded-lg border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
            </div>
          )}
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-border bg-background p-2 sm:p-3">
          <p className="text-[10px] text-muted sm:text-xs" aria-live="polite">
            {status === "starting"
              ? "Requesting camera permission…"
              : bursting
                ? "Hard barcode — capturing frames…"
                : activeHint}
          </p>
          <Button type="button" variant="secondary" size="sm" onClick={stopCamera}>
            Stop camera
          </Button>
        </div>
      </div>

      {!supported && status === "idle" && (
        <p className="text-xs text-muted">
          Camera scanning needs a supported browser on HTTPS or localhost.
        </p>
      )}

      {lastScan && (
        <p className="text-xs text-muted">
          Last camera scan: <span className="font-mono text-foreground">{lastScan}</span>
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-md border border-danger/20 bg-danger/10 p-2 text-xs text-danger sm:p-2.5 sm:text-sm"
        >
          {error}
        </p>
      )}
    </div>
  );
}
