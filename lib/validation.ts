// Lightweight request validation helpers producing DRF-style error shapes.
// The frontend and external consumers expect `{ field: ["message", ...] }`
// for validation errors, so these helpers build that shape.

export class ValidationFailed extends Error {
  constructor(public fields: Record<string, string[]>) {
    super("Validation failed.");
    this.name = "ValidationFailed";
  }
}

export function fail(field: string, message: string): never {
  throw new ValidationFailed({ [field]: [message] });
}

// Extract a trimmed text string from a value.
export function text(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  const s = String(value).trim();
  return s === "" ? undefined : s;
}

// Validate an email address.
export function isEmailValid(value: unknown): boolean {
  if (typeof value !== "string") return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}
