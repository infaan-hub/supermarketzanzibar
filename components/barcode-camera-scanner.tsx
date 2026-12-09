// Device-camera barcode scanner.
//
// Uses ZXing through the browser's MediaDevices API. Hardware keyboard-wedge
// scanners keep working through the normal barcode inputs; this component adds
// a camera option for phones, tablets and webcams.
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
import { CameraIcon } from "@/components/ui/icons";
import { cn } from "@/lib/utils";

export interface BarcodeCameraScannerProps {
  /** Called with the normalized text of each decoded barcode. */
  onScan: (barcode: string) => boolean | void | Promise<boolean | void>;
  disabled?: boolean;
  /** Keep the camera open after a successful scan (useful at the POS). */
  continuous?: boolean;
  /** Play a short confirmation beep for every accepted scan. */
  beepOnScan?: boolean;
  /** Play a lower double buzz when `onScan` returns false (duplicate/rejected). */
  rejectBeepOnScan?: boolean;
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
    gain.connect(context.destination);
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

export function BarcodeCameraScanner({
  onScan,
  disabled = false,
  continuous = false,
  beepOnScan = false,
  rejectBeepOnScan = false,
  className,
  startLabel = "Scan with camera",
  activeHint = "Hold the camera 15–20 cm from the barcode.",
}: BarcodeCameraScannerProps) {
  const [status, setStatus] = useState<ScannerStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [lastScan, setLastScan] = useState<string | null>(null);
  const [supported, setSupported] = useState(true);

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

  const onScanRef = useRef(onScan);
  const continuousRef = useRef(continuous);
  const beepOnScanRef = useRef(beepOnScan);
  const rejectBeepOnScanRef = useRef(rejectBeepOnScan);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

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
  }, []);

  const stopCamera = useCallback(() => {
    // Invalidate a permission request that is still resolving.
    runIdRef.current += 1;
    releaseCamera();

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

      const [{ BrowserMultiFormatReader, BarcodeFormat }, { DecodeHintType }] =
        await Promise.all([
          import("@zxing/browser"),
          import("@zxing/library"),
        ]);
      if (runId !== runIdRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      // TRY_HARDER makes ZXing spend extra effort on marginal frames
      // (small, slightly blurred or angled barcodes) that the default
      // single-pass decode often misses.
      const reader = new BrowserMultiFormatReader(
        new Map([[DecodeHintType.TRY_HARDER, true]]),
        {
          delayBetweenScanAttempts: 200,
          delayBetweenScanSuccess: 300,
        },
      );
      reader.possibleFormats = [
        BarcodeFormat.CODE_128,
        BarcodeFormat.CODE_39,
        BarcodeFormat.EAN_13,
        BarcodeFormat.EAN_8,
        BarcodeFormat.UPC_A,
        BarcodeFormat.UPC_E,
        BarcodeFormat.ITF,
        BarcodeFormat.CODABAR,
      ];
      readerRef.current = reader;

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
              lastMissAtRef.current = 0;
            }
          }
          return;
        }

        if (processingRef.current) return;
        const barcode = result.getText().trim();
        if (!barcode) return;
        lastMissAtRef.current = 0;
        if (!armedRef.current && barcode === lastCodeRef.current) return;

        lastCodeRef.current = barcode;
        armedRef.current = false;
        processingRef.current = true;
        setLastScan(barcode);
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
                callbackControls.stop();
              } catch {
                // Already stopped.
              }
              if (controlsRef.current === callbackControls) {
                controlsRef.current = null;
              }
              setStatus("idle");
            }
          });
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
      setStatus("active");
    } catch (cameraError) {
      if (stream && stream !== streamRef.current) {
        stream.getTracks().forEach((track) => track.stop());
      }
      if (runId !== runIdRef.current) return;
      releaseCamera();
      setStatus("idle");
      setError(describeCameraError(cameraError));
    }
  }, [disabled, releaseCamera, status]);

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
            {status === "starting" ? "Requesting camera permission…" : activeHint}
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