import { NextResponse } from "next/server";
import { authenticateBearerToken } from "./auth";
import { AuthenticatedUser, CommerceError } from "./commerce";
import { isBearerToken } from "../lib/auth-crypto";

export function extractBearerFromWebRequest(req: Request): string | null {
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer /i.test(auth)) return null;
  const token = auth.slice(7).trim();
  return isBearerToken(token) ? token : null;
}

export async function requireWebAuth(
  req: Request
): Promise<{ user: AuthenticatedUser; token: string } | { error: NextResponse }> {
  const token = extractBearerFromWebRequest(req);
  if (!token) {
    return {
      error: NextResponse.json(
        { error: "UNAUTHORIZED", message: "Missing Authorization: Bearer <token> header." },
        { status: 401 }
      ),
    };
  }
  const user = await authenticateBearerToken(token);
  if (!user) {
    return {
      error: NextResponse.json(
        { error: "UNAUTHORIZED", message: "Invalid or expired bearer token." },
        { status: 401 }
      ),
    };
  }
  return { user, token };
}

export function webErrorResponse(err: unknown): NextResponse {
  if (err instanceof CommerceError) {
    return NextResponse.json(
      {
        error: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
      { status: err.status }
    );
  }
  console.error("API error:", err);
  return NextResponse.json(
    {
      error: "INTERNAL_ERROR",
      message: "Internal server error",
    },
    { status: 500 }
  );
}
