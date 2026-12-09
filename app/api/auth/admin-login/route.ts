// POST /api/auth/admin-login - Administrator sign-in (the
// `/admin-admin/login` page). Only `admin` accounts may sign in here;
// managers, marketmasters, and viewers are rejected.

import type { NextRequest } from "next/server";
import { json } from "@/lib/http";
import { AuthError, loginUser } from "@/services/auth.service";
import { env } from "@/lib/env";
import { extractClientIp } from "@/lib/rate-limit";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => null)) as {
      username?: string;
      password?: string;
      deviceId?: string;
      clientKind?: string;
    } | null;

    if (!body || typeof body !== "object") {
      return json({ detail: "Username and password are required." }, { status: 400 });
    }

    const result = await loginUser(body.username ?? "", body.password ?? "", {
      adminOnly: true,
      ip: extractClientIp(request),
      deviceId: typeof body.deviceId === "string" ? body.deviceId : null,
      clientKind: typeof body.clientKind === "string" ? body.clientKind : null,
    });

    const res = json({
      access: result.access,
      refresh: result.refresh,
      user: result.user,
    });

    res.cookies.set("refresh_token", result.refresh, {
      httpOnly: true,
      secure: env.isProduction,
      sameSite: "lax",
      maxAge: result.refreshMaxAgeSeconds,
      path: "/",
    });

    return res;
  } catch (error) {
    if (error instanceof AuthError) {
      return json({ detail: error.message }, { status: error.status });
    }
    console.error("Admin login failed:", error);
    return json({ detail: "An unexpected error occurred." }, { status: 500 });
  }
}

