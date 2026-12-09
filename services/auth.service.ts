// Authentication service for Supermarket Zanzibar.
//
// Handles PBKDF2-SHA256 verification (compatible with migrated Django users),
// JWT access + rotating refresh tokens persisted in `refresh_token` (with
// graceful stateless fallback if that table is not migrated yet), scoped
// sign-in (administrators at the admin login; managers/marketmasters only at
// their own supermarket's login; viewers cannot sign in), and
// profile/password updates.

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  hashPassword,
  isUsablePassword,
  verifyPassword,
} from "@/lib/auth/password";
import {
  normalizeSessionClientKind,
  randomJti,
  refreshSessionDeadline,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  type SessionClientKind,
} from "@/lib/auth/jwt";
import {
  ALL_ROLES,
  canSignInAtAdminLogin,
  canSignInAtStoreLogin,
  normalizeRole,
} from "@/lib/auth/roles";
import { supermarketSeatError } from "@/services/supermarket.service";
import { storeAssignmentError } from "@/lib/supermarket-access";
import {
  clearFailedLoginAttempts,
  createNotification,
  notifyAdmins,
  recordFailedLoginAttempt,
  sweepDailyLowStockDigest,
  sweepDailySalesDigest,
  sweepEndedSubscriptionAdminAlerts,
  sweepSubscriptionExpiry,
  sweepWeeklyAdminDigest,
} from "@/lib/notifications";
import {
  ACCOUNT_LOCKOUT_MAX_FAILURES,
  checkLoginRateLimit,
  clearLoginFailures,
  recordLoginFailure,
} from "@/lib/rate-limit";
import { formatBusinessDateTime } from "@/lib/format";
import {
  effectiveSubscriptionEnd,
  subscriptionStatus,
} from "@/lib/subscription";
export class AuthError extends Error {
  constructor(
    message: string,
    public status: number,
    public code:
      | "invalid_credentials"
      | "forbidden"
      | "not_found"
      | "conflict"
      | "rate_limited"
      | "bad_request" = "bad_request",
  ) {
    super(message);
    this.name = "AuthError";
  }
}

export interface AuthUserDTO {
  id: string;
  username: string;
  email: string;
  full_name: string;
  phone: string;
  address: string;
  role: string;
  is_active: boolean;
  last_login: string | null;
  created_at: string;
  profile_image_available?: boolean;
  profile_image_url?: string | null;
  supermarket_id?: string | null;
}

export function toAuthUserDTO(user: {
  id: bigint;
  username: string;
  email: string;
  fullName: string;
  phone: string;
  address: string | null;
  role: string;
  isActive: boolean;
  lastLogin: Date | null;
  createdAt: Date;
  updatedAt?: Date;
  profileImageName?: string;
  profileImageContentType?: string;
  profileImageData?: Uint8Array | Buffer | null;
  supermarketId?: bigint | null;
}): AuthUserDTO {
  const hasProfileImage = Boolean(
    user.profileImageName ||
      user.profileImageContentType ||
      user.profileImageData,
  );
  const versionTs = user.updatedAt
    ? user.updatedAt.getTime()
    : user.createdAt.getTime();

  return {
    id: user.id.toString(),
    username: user.username,
    email: user.email,
    full_name: user.fullName,
    phone: user.phone,
    address: user.address ?? "",
    role: user.role,
    is_active: user.isActive,
    last_login: user.lastLogin ? user.lastLogin.toISOString() : null,
    created_at: user.createdAt.toISOString(),
    profile_image_available: hasProfileImage,
    profile_image_url: hasProfileImage
      ? `/api/auth/me/image?u=${user.id.toString()}&v=${versionTs}`
      : null,
    supermarket_id: user.supermarketId ? user.supermarketId.toString() : null,
  };
}

function isMissingRefreshTable(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    (error.code === "P2021" || error.code === "P2022")
  );
}

export async function issueTokenPair(
  user: {
    id: bigint;
    role: string;
    username: string;
  },
  clientKind: SessionClientKind = "browser",
) {
  const access = await signAccessToken(user);
  const jti = randomJti();
  const nowSeconds = Math.floor(Date.now() / 1000);
  const deadlineSeconds = refreshSessionDeadline(clientKind, nowSeconds);
  const refresh = await signRefreshToken(user, jti, {
    clientKind,
    expiresAtSeconds: deadlineSeconds,
  });

  try {
    await prisma.refreshToken.create({
      data: {
        jti,
        userId: user.id,
        expiresAt: new Date(deadlineSeconds * 1000),
      },
    });
  } catch (error) {
    if (!isMissingRefreshTable(error)) throw error;
  }

  return {
    access,
    refresh,
    clientKind,
    refreshMaxAgeSeconds: Math.max(0, deadlineSeconds - nowSeconds),
  };
}

export interface LoginScope {
  /** Store login: only managers/marketmasters assigned to this supermarket. */
  supermarketId?: bigint | null;
  /** Administrator login: only `admin` accounts. */
  adminOnly?: boolean;
  /** Client IP for per-IP rate limiting (from proxy headers). */
  ip?: string | null;
  /** Stable per-browser device id (new-device sign-in alerts). */
  deviceId?: string | null;
  /** Declared client kind ("app" installed PWA vs "browser"); decides the
   *  refresh-session lifetime. Anything else is treated as browser. */
  clientKind?: string | null;
}

/** Login denial message when the supermarket subscription window is not
 *  active (not started yet, or ended including bonus days); null allows. */
async function subscriptionBlockMessage(
  supermarketId: bigint,
): Promise<string | null> {
  const supermarket = await prisma.supermarket.findUnique({
    where: { id: supermarketId },
    select: {
      subscriptionStartAt: true,
      subscriptionEndAt: true,
      subscriptionBonusDays: true,
    },
  });
  if (!supermarket) return null;

  const window = {
    startAt: supermarket.subscriptionStartAt,
    endAt: supermarket.subscriptionEndAt,
    bonusDays: supermarket.subscriptionBonusDays,
  };
  const status = subscriptionStatus(window);
  if (status === "not-set") {
    return "This store has no active subscription. Contact your administrator to subscribe before signing in.";
  }
  if (status === "scheduled" && window.startAt) {
    return `This store subscription has not started yet. It starts on ${formatBusinessDateTime(window.startAt)}.`;
  }
  if (status === "ended") {
    const effectiveEnd = effectiveSubscriptionEnd(
      window.endAt,
      window.bonusDays,
    );
    return `Subscription ended${effectiveEnd ? ` on ${formatBusinessDateTime(effectiveEnd)}` : ""}. This account cannot sign in until an administrator renews the subscription.`;
  }
  return null;
}

export async function loginUser(
  identifierRaw: string,
  passwordRaw: string,
  scope: LoginScope = {},
) {
  const identifier = (identifierRaw ?? "").trim();
  const password = passwordRaw ?? "";

  if (!identifier || !password) {
    throw new AuthError("Username and password are required.", 400, "bad_request");
  }

  // Rate limit before any credential work: too many recent failures for
  // this identifier/IP blocks further attempts until the window passes.
  const rateLimit = checkLoginRateLimit(scope.ip ?? null);
  if (rateLimit.blocked) {
    const minutes = Math.max(1, Math.ceil(rateLimit.retryAfterSeconds / 60));
    throw new AuthError(
      `Too many failed sign-in attempts. Please try again in ${minutes} minute(s).`,
      429,
      "rate_limited",
    );
  }

  const user = await prisma.user.findFirst({
    where: {
      OR: [
        { username: { equals: identifier, mode: "insensitive" } },
        { email: { equals: identifier, mode: "insensitive" } },
      ],
    },
  });

  if (
    !user ||
    !isUsablePassword(user.password) ||
    !verifyPassword(password, user.password)
  ) {
    recordLoginFailure(scope.ip ?? null);
    // Persistent account lockout: existing accounts lock after
    // ACCOUNT_LOCKOUT_MAX_FAILURES failures until an admin unblocks.
    if (user) {
      const attempts = user.failedLoginAttempts + 1;
      const lockNow =
        !user.loginLockedAt && attempts >= ACCOUNT_LOCKOUT_MAX_FAILURES;
      await prisma.user
        .update({
          where: { id: user.id },
          data: {
            failedLoginAttempts: attempts,
            ...(lockNow ? { loginLockedAt: new Date() } : {}),
          },
        })
        .catch(() => undefined);
      if (lockNow) {
        await notifyAdmins({
          type: "ACCOUNT_LOCKED",
          severity: "critical",
          title: "Account locked after failed sign-ins",
          body: `@${user.username} was locked after ${attempts} failed sign-in attempts. Unblock it from the Users page.`,
          linkPath: "/users",
          entityType: "USER",
          entityId: user.id.toString(),
          supermarketId: user.supermarketId,
        }).catch(() => undefined);
      }
    }
    if (recordFailedLoginAttempt(identifier)) {
      await notifyAdmins({
        type: "FAILED_LOGIN_BURST",
        severity: "critical",
        title: "Repeated failed logins",
        body: `"${identifier}" failed to sign in 5 times within 10 minutes.`,
        linkPath: "/users",
        entityType: "USER",
        entityId: identifier,
      });
    }
    throw new AuthError("Invalid credentials.", 401, "invalid_credentials");
  }

  if (!user.isActive) {
    throw new AuthError("This account is disabled.", 403, "forbidden");
  }

  if (user.loginLockedAt) {
    throw new AuthError(
      "This account is locked after too many failed sign-in attempts. Ask an administrator to unblock it.",
      403,
      "forbidden",
    );
  }

  // Scoped sign-in gates (checked only after the password matches, so they
  // never leak account existence to unauthenticated callers):
  // - administrator login: `admin` accounts only;
  // - supermarket login: managers/marketmasters assigned to that supermarket
  //   only (admins and viewers are rejected there);
  // - viewer accounts can sign in nowhere.
  if (scope.adminOnly) {
    if (!canSignInAtAdminLogin(user.role)) {
      recordLoginFailure(scope.ip ?? null);
      if (recordFailedLoginAttempt(identifier)) {
        await notifyAdmins({
          type: "WRONG_LOGIN_PAGE",
          severity: "warning",
          title: "Repeated wrong-login attempts",
          body: `"${identifier}" repeatedly tried to sign in at the administrator login page.`,
          linkPath: "/users",
          entityType: "USER",
          entityId: identifier,
        });
      }
      throw new AuthError(
        "This account is not an administrator. Use your supermarket login page.",
        403,
        "forbidden",
      );
    }
  } else if (scope.supermarketId) {
    if (
      !canSignInAtStoreLogin(user.role, user.supermarketId, scope.supermarketId)
    ) {
      recordLoginFailure(scope.ip ?? null);
      if (recordFailedLoginAttempt(identifier)) {
        await notifyAdmins({
          type: "WRONG_LOGIN_PAGE",
          severity: "warning",
          title: "Repeated wrong-login attempts",
          body: `"${identifier}" repeatedly tried to sign in at a supermarket login page that does not belong to their account.`,
          linkPath: "/users",
          entityType: "USER",
          entityId: identifier,
        });
      }
      throw new AuthError(
        "This account is not assigned to this store.",
        403,
        "forbidden",
      );
    }

    const blockMessage = await subscriptionBlockMessage(scope.supermarketId);
    if (blockMessage) {
      // Records the ended notice once (deduped) so it waits in the inbox
      // after renewal; scheduled windows record nothing.
      await sweepSubscriptionExpiry(user).catch(() => undefined);
      throw new AuthError(blockMessage, 403, "forbidden");
    }
  } else {
    throw new AuthError(
      "Select your supermarket or administrator login to sign in.",
      400,
      "bad_request",
    );
  }

  clearFailedLoginAttempts(identifier);
  clearLoginFailures(scope.ip ?? null);
  if (user.failedLoginAttempts > 0) {
    await prisma.user
      .update({ where: { id: user.id }, data: { failedLoginAttempts: 0 } })
      .catch(() => undefined);
  }

  // Surface any due subscription expiry notice in the inbox right away.
  await sweepSubscriptionExpiry(user).catch(() => undefined);
  await sweepDailySalesDigest(user).catch(() => undefined);
  await sweepDailyLowStockDigest(user).catch(() => undefined);
  await sweepWeeklyAdminDigest(user).catch(() => undefined);
  await sweepEndedSubscriptionAdminAlerts(user).catch(() => undefined);

  // New-device sign-in alert: the first time this browser/device id is
  // seen for the account (a different one was recorded), warn the account
  // holder once; always remember the latest device/IP.
  const deviceId = scope.deviceId?.trim()
    ? scope.deviceId.trim().slice(0, 80)
    : null;
  if (
    deviceId &&
    user.lastLoginDeviceId &&
    user.lastLoginDeviceId !== deviceId
  ) {
    await createNotification({
      recipientId: user.id,
      supermarketId: user.supermarketId,
      type: "NEW_DEVICE_SIGNIN",
      severity: "warning",
      title: "New sign-in on a new device",
      body: `Your account just signed in from a new device${scope.ip ? ` (IP ${scope.ip})` : ""}. If this wasn't you, ask an administrator to secure the account.`,
      linkPath: "/profile",
      entityType: "USER",
      entityId: user.id.toString(),
      dedupeKey: `NEW_DEVICE_SIGNIN:${user.id.toString()}:${deviceId}`,
      dedupeOnce: true,
    }).catch(() => undefined);
  }

  await prisma.user
    .update({
      where: { id: user.id },
      data: {
        lastLogin: new Date(),
        ...(deviceId ? { lastLoginDeviceId: deviceId } : {}),
        ...(scope.ip ? { lastLoginIp: scope.ip.slice(0, 64) } : {}),
      },
    })
    .catch(() => undefined);

  const tokens = await issueTokenPair(
    user,
    normalizeSessionClientKind(scope.clientKind),
  );
  return { ...tokens, user: toAuthUserDTO(user) };
}

export async function refreshTokens(
  refreshToken: string,
  clientKindHint?: string | null,
) {
  let claims;
  try {
    claims = await verifyRefreshToken(refreshToken);
  } catch {
    throw new AuthError(
      "Session expired. Please sign in again.",
      401,
      "invalid_credentials",
    );
  }

  let userId: bigint;
  try {
    userId = BigInt(claims.sub);
  } catch {
    throw new AuthError("Invalid refresh token.", 401, "invalid_credentials");
  }

  let trackTable = true;
  try {
    const record = await prisma.refreshToken.findUnique({
      where: { jti: claims.jti },
    });

    if (record) {
      if (
        record.revokedAt ||
        record.replacedBy ||
        record.expiresAt.getTime() <= Date.now()
      ) {
        throw new AuthError(
          "Session expired. Please sign in again.",
          401,
          "invalid_credentials",
        );
      }
      userId = record.userId;
    }
  } catch (error) {
    if (error instanceof AuthError) throw error;
    if (isMissingRefreshTable(error)) {
      trackTable = false;
    } else {
      throw error;
    }
  }

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.isActive) {
    throw new AuthError(
      "Account not found or disabled.",
      401,
      "invalid_credentials",
    );
  }
  // Viewer accounts cannot sign in, so they cannot refresh a session either.
  if (normalizeRole(user.role) === "viewer") {
    throw new AuthError(
      "Viewer accounts cannot sign in.",
      401,
      "invalid_credentials",
    );
  }
  if (user.loginLockedAt) {
    throw new AuthError(
      "This account is locked after too many failed sign-in attempts. Ask an administrator to unblock it.",
      401,
      "invalid_credentials",
    );
  }
  // Role changed since the token was issued: end the session so the user
  // signs in again with the new role's pages and permissions.
  if (normalizeRole(claims.role) !== normalizeRole(user.role)) {
    throw new AuthError(
      "Your account role has changed. Please sign in again.",
      401,
      "invalid_credentials",
    );
  }

  const refreshedRole = normalizeRole(user.role);
  if (
    (refreshedRole === "manager" || refreshedRole === "marketmaster") &&
    user.supermarketId
  ) {
    const blockMessage = await subscriptionBlockMessage(user.supermarketId);
    if (blockMessage) {
      await sweepSubscriptionExpiry(user).catch(() => undefined);
      throw new AuthError(
        "Your store subscription is not active. Please sign in again after your administrator renews it.",
        401,
        "invalid_credentials",
      );
    }
  }

  // Session-kind lifetime: the kind captured at sign-in (refresh claims)
  // wins; the client's current hint only upgrades legacy tokens that carry
  // no kind yet. Browser deadlines never move; app deadlines slide.
  const clientKind = normalizeSessionClientKind(
    claims.client_kind ?? clientKindHint,
  );
  const nowSeconds = Math.floor(Date.now() / 1000);
  const deadlineSeconds = refreshSessionDeadline(
    clientKind,
    nowSeconds,
    typeof claims.session_exp === "number" ? claims.session_exp : undefined,
  );
  if (deadlineSeconds <= nowSeconds) {
    throw new AuthError(
      "Session expired. Please sign in again.",
      401,
      "invalid_credentials",
    );
  }

  const newJti = randomJti();
  if (trackTable) {
    try {
      await prisma.$transaction([
        prisma.refreshToken.updateMany({
          where: { jti: claims.jti, revokedAt: null },
          data: { revokedAt: new Date(), replacedBy: newJti },
        }),
        prisma.refreshToken.create({
          data: {
            jti: newJti,
            userId: user.id,
            expiresAt: new Date(deadlineSeconds * 1000),
          },
        }),
      ]);
    } catch (error) {
      if (!isMissingRefreshTable(error)) throw error;
    }
  }

  const access = await signAccessToken(user);
  const refresh = await signRefreshToken(user, newJti, {
    clientKind,
    expiresAtSeconds: deadlineSeconds,
  });
  return {
    access,
    refresh,
    user: toAuthUserDTO(user),
    clientKind,
    refreshMaxAgeSeconds: Math.max(0, deadlineSeconds - nowSeconds),
  };
}

export async function logoutUser(
  refreshToken: string | undefined,
): Promise<void> {
  if (!refreshToken) return;
  try {
    const claims = await verifyRefreshToken(refreshToken);
    await prisma.refreshToken.updateMany({
      where: { jti: claims.jti, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  } catch {
    // Ignore invalid/expired tokens or missing table on sign-out.
  }
}

export interface RegisterInput {
  username: string;
  email: string;
  fullName: string;
  phone: string;
  address?: string | null;
  password: string;
  passwordConfirm?: string;
  role?: string;
  supermarketId?: bigint | null;
}

async function ensureUniqueUserFields(
  username: string,
  email: string,
  phone: string,
  excludeUserId?: bigint,
) {
  const notSelf = excludeUserId ? { id: { not: excludeUserId } } : {};

  if (
    await prisma.user.findFirst({
      where: { username: { equals: username, mode: "insensitive" }, ...notSelf },
      select: { id: true },
    })
  ) {
    throw new AuthError("A user with that username already exists.", 400, "bad_request");
  }

  if (
    await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" }, ...notSelf },
      select: { id: true },
    })
  ) {
    throw new AuthError("A user with that email already exists.", 400, "bad_request");
  }

  if (
    await prisma.user.findFirst({
      where: { phone, ...notSelf },
      select: { id: true },
    })
  ) {
    throw new AuthError("A user with that phone already exists.", 400, "bad_request");
  }
}

/** Admin-only account creation supporting all application roles. */
export async function adminCreateUser(input: RegisterInput, requestedRole: string) {
  const role = normalizeRole(requestedRole);
  if (!(ALL_ROLES as readonly string[]).includes(role)) {
    throw new AuthError(
      `Role must be one of: ${ALL_ROLES.join(", ")}.`,
      400,
      "bad_request",
    );
  }

  await ensureUniqueUserFields(input.username, input.email, input.phone);

  // Supermarket assignment is mandatory for store staff: every manager and
  // marketmaster belongs to exactly one supermarket, and no other role may
  // carry an assignment. Seats are capped at 2 managers and 3
  // marketmasters per supermarket.
  const supermarketId = input.supermarketId ?? null;
  const assignmentError = storeAssignmentError(role, supermarketId);
  if (assignmentError) {
    throw new AuthError(assignmentError, 400, "bad_request");
  }
  if (supermarketId !== null) {
    const supermarket = await prisma.supermarket.findUnique({
      where: { id: supermarketId },
      select: { id: true },
    });
    if (!supermarket) {
      throw new AuthError("Supermarket not found.", 404, "not_found");
    }
    const seatError = await supermarketSeatError(supermarketId, role);
    if (seatError) {
      throw new AuthError(seatError, 400, "bad_request");
    }
  }

  const user = await prisma.user.create({
    data: {
      username: input.username,
      email: input.email.toLowerCase(),
      fullName: input.fullName,
      phone: input.phone,
      address: input.address || "",
      role,
      isActive: true,
      isStaff: role === "admin" || role === "manager" || role === "marketmaster",
      isSuperuser: role === "admin",
      password: hashPassword(input.password),
      supermarketId,
    },
  });

  return toAuthUserDTO(user);
}

export async function updateUserProfile(
  userId: bigint,
  input: {
    fullName?: string;
    email?: string;
    phone?: string;
    address?: string;
    currentPassword?: string;
    newPassword?: string;
  },
) {
  const existing = await prisma.user.findUnique({ where: { id: userId } });
  if (!existing) {
    throw new AuthError("User not found.", 404, "not_found");
  }

  const nextEmail = input.email?.trim().toLowerCase() ?? existing.email;
  const nextPhone = input.phone?.trim() ?? existing.phone;
  const nextFullName = input.fullName?.trim() || existing.fullName;
  const nextAddress =
    input.address !== undefined ? input.address.trim() : (existing.address ?? "");

  if (nextEmail !== existing.email || nextPhone !== existing.phone) {
    await ensureUniqueUserFields(existing.username, nextEmail, nextPhone, userId);
  }

  let nextPasswordHash: string | undefined;
  if (input.newPassword) {
    if (input.newPassword.length < 8) {
      throw new AuthError(
        "New password must be at least 8 characters.",
        400,
        "bad_request",
      );
    }
    if (
      !input.currentPassword ||
      !verifyPassword(input.currentPassword, existing.password)
    ) {
      throw new AuthError(
        "Current password is incorrect.",
        400,
        "bad_request",
      );
    }
    nextPasswordHash = hashPassword(input.newPassword);
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      fullName: nextFullName,
      email: nextEmail,
      phone: nextPhone,
      address: nextAddress,
      ...(nextPasswordHash ? { password: nextPasswordHash } : {}),
    },
  });

  return toAuthUserDTO(updated);
}
