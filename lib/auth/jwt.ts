// JWT access/refresh token issuing and verification.
//
// Contract:
//   - Authorization: Bearer <access>
//   - Access token lifetime: 30 minutes
//   - Refresh token rotation (HttpOnly cookie + jti) with a session kind:
//     browser sessions expire absolutely after 3 hours; installed-app
//     sessions use a long sliding window renewed on every refresh.

import { jwtVerify, SignJWT, type JWTPayload } from "jose";
import {
  ACCESS_TOKEN_TTL_SECONDS,
  APP_REFRESH_TOKEN_TTL_SECONDS,
  BROWSER_SESSION_TTL_SECONDS,
  REFRESH_TOKEN_TTL_SECONDS,
  env,
} from "@/lib/env";

/** Where the session lives: installed app (standalone PWA) or web browser. */
export type SessionClientKind = "app" | "browser";

/** Normalize an untrusted client-supplied session kind; anything not
 *  explicitly an installed app is treated as a (short-lived) browser. */
export function normalizeSessionClientKind(
  value: unknown,
): SessionClientKind {
  return value === "app" ? "app" : "browser";
}

/**
 * Absolute expiry (epoch seconds) for a refresh token of the given kind.
 * Browser: the sign-in deadline is preserved across rotations
 * (`previousSessionExp` wins; only brand-new/legacy sessions start a fresh
 * 3-hour window). App: sliding — every issuance extends the window.
 */
export function refreshSessionDeadline(
  kind: SessionClientKind,
  nowSeconds: number,
  previousSessionExp?: number | null,
): number {
  if (kind === "app") {
    return nowSeconds + APP_REFRESH_TOKEN_TTL_SECONDS;
  }
  if (typeof previousSessionExp === "number" && Number.isFinite(previousSessionExp)) {
    return previousSessionExp;
  }
  return nowSeconds + BROWSER_SESSION_TTL_SECONDS;
}

export type Role =
  | "admin"
  | "manager"
  | "marketmaster"
  | "viewer"
  | string;

export interface AccessTokenClaims extends JWTPayload {
  sub: string;
  token_type: "access";
  role: Role;
  username: string;
}

export interface RefreshTokenClaims extends JWTPayload {
  sub: string;
  token_type: "refresh";
  jti: string;
  role: Role;
  username: string;
  /** Session kind captured at sign-in ("app" | "browser"); absent on legacy tokens. */
  client_kind?: string;
  /** Absolute session deadline (epoch seconds); equals `exp` on new tokens. */
  session_exp?: number;
}

const encoder = new TextEncoder();

function getSecret(): Uint8Array {
  return encoder.encode(env.jwtSecret);
}

export function randomJti(): string {
  return (
    Date.now().toString(36) +
    "-" +
    Math.random().toString(36).slice(2, 10) +
    "-" +
    Math.random().toString(36).slice(2, 10)
  );
}

export async function signAccessToken(user: {
  id: bigint;
  role: string;
  username: string;
}): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    token_type: "access",
    role: user.role,
    username: user.username,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(user.id.toString())
    .setIssuedAt(now)
    .setExpirationTime(now + ACCESS_TOKEN_TTL_SECONDS)
    .sign(getSecret());
}

export async function signRefreshToken(
  user: {
    id: bigint;
    role: string;
    username: string;
  },
  jti: string = randomJti(),
  options?: {
    clientKind?: SessionClientKind;
    /** Absolute expiry (epoch seconds); defaults to the legacy 7-day TTL. */
    expiresAtSeconds?: number;
  },
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const expiresAtSeconds =
    options?.expiresAtSeconds ?? now + REFRESH_TOKEN_TTL_SECONDS;
  return new SignJWT({
    token_type: "refresh",
    jti,
    role: user.role,
    username: user.username,
    ...(options?.clientKind
      ? { client_kind: options.clientKind, session_exp: expiresAtSeconds }
      : {}),
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(user.id.toString())
    .setJti(jti)
    .setIssuedAt(now)
    .setExpirationTime(expiresAtSeconds)
    .sign(getSecret());
}

export class TokenError extends Error {
  constructor(
    message: string,
    public code: "invalid" | "expired" = "invalid",
  ) {
    super(message);
    this.name = "TokenError";
  }
}

async function verify(token: string): Promise<JWTPayload> {
  try {
    const { payload } = await jwtVerify(token, getSecret(), {
      algorithms: ["HS256"],
    });
    return payload;
  } catch (error) {
    const expired =
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: string }).code === "ERR_JWT_EXPIRED";
    throw new TokenError(
      expired ? "Token has expired." : "Token is invalid.",
      expired ? "expired" : "invalid",
    );
  }
}

export async function verifyAccessToken(
  token: string,
): Promise<AccessTokenClaims> {
  const payload = await verify(token);
  if (payload.token_type !== "access") {
    throw new TokenError("Wrong token type.");
  }
  return payload as AccessTokenClaims;
}

export async function verifyRefreshToken(
  token: string,
): Promise<RefreshTokenClaims> {
  const payload = await verify(token);
  if (payload.token_type !== "refresh") {
    throw new TokenError("Wrong token type.");
  }
  return payload as RefreshTokenClaims;
}
