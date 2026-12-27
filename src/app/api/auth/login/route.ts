import { NextResponse } from "next/server";
import { ensureSeeded } from "@/server/seed";
import { loginAccount, loginSchema } from "@/server/auth";
import { LIMITS, webClientKey, webRateLimit } from "@/server/security";
import { webErrorResponse } from "@/server/web-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const ipLimit = webRateLimit("login-ip", webClientKey(req), LIMITS.loginIp);
  if (ipLimit) return ipLimit;
  await ensureSeeded();
  const body = await req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const email = parsed.data.email.toLowerCase().trim();
  const accountLimit = webRateLimit("login-account", email, LIMITS.login);
  if (accountLimit) return accountLimit;
  try {
  const result = await loginAccount(email, parsed.data.password);
  if (!result) {
    return NextResponse.json(
      { error: "INVALID_CREDENTIALS", message: "Invalid email or password." },
      { status: 401 }
    );
  }

  return NextResponse.json(result);
  } catch (err) { return webErrorResponse(err); }
}
