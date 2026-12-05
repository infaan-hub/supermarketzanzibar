// Short POS audio cues used by manual barcode entry and the camera page.
//
// The camera scanner owns its own AudioContext and plays these same tones
// internally; this module covers keyboard-wedge/manual scans.

let sharedContext: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) return null;
    if (!sharedContext) sharedContext = new Ctor();
    if (sharedContext.state === "suspended") {
      void sharedContext.resume().catch(() => undefined);
    }
    return sharedContext;
  } catch {
    return null;
  }
}

function tone(
  context: AudioContext,
  frequency: number,
  startOffset: number,
  duration: number,
  gainValue = 0.14,
): void {
  const start = context.currentTime + startOffset;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = "square";
  oscillator.frequency.setValueAtTime(frequency, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(gainValue, start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.02);
}

/** High single chirp for an accepted scan. */
export function playAcceptBeep(): void {
  const context = getContext();
  if (!context) return;
  tone(context, 1180, 0, 0.11, 0.16);
  try {
    navigator.vibrate?.(45);
  } catch {
    // Vibration is optional.
  }
}

/** Low double buzz for a duplicate, sold, or unknown barcode. */
export function playRejectBeep(): void {
  const context = getContext();
  if (!context) return;
  tone(context, 220, 0, 0.12, 0.16);
  tone(context, 180, 0.16, 0.16, 0.14);
  try {
    navigator.vibrate?.([70, 50, 70]);
  } catch {
    // Vibration is optional.
  }
}
