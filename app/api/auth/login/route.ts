// POST /api/auth/login - Supermarket-scoped sign-in. Only managers and
// marketmasters assigned to the given supermarket may sign in here; the
// supermarket is identified by `supermarketId` (the `/login/<id>` page).

import type { NextRequest } from "next/server";
import { json } from "@/lib/http";
import { AuthError, loginUser } from "@/services/auth.service";
import { parseSupermarketId } from "@/services/supermarket.service";
import { REFRESH_TOKEN_TTL_SECONDS, env } from "@/lib/env";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => null)) as {
      username?: string;
      password?: string;
      supermarketId?: string | null;
    } | null;

    if (!body || typeof body !== "object") {
      return json({ detail: "Username and password are required." }, { status: 400 });
    }

    const supermarketId = parseSupermarketId(body.supermarketId);
    if (supermarketId === undefined) {
      return json({ detail: "Invalid supermarket id." }, { status: 400 });
    }
    if (supermarketId === null) {
      return json(
        { detail: "Select your supermarket to sign in." },
        { status: 400 },
      );
    }

    const result = await loginUser(body.username ?? "", body.password ?? "", {
      supermarketId,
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
      maxAge: REFRESH_TOKEN_TTL_SECONDS,
      path: "/",
    });

    return res;
  } catch (error) {
    if (error instanceof AuthError) {
      return json({ detail: error.message }, { status: error.status });
    }
    console.error("Login failed:", error);
    return json({ detail: "An unexpected error occurred." }, { status: 500 });
  }
}

export async function GET() {
  return json({ detail: "Use POST to log in." }, { status: 405 });
}
