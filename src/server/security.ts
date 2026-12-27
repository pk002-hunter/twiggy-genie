import { createHash } from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { NextResponse } from "next/server";

// Bounded, process-local throttles. Use a shared Redis/WAF rate limiter for multi-instance production.
type Bucket = { count: number; until: number };
const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 12_000;
let lastSweep = 0;
export const LIMITS = {
  login: { count: 12, window: 300_000 },
  loginIp: { count: 90, window: 300_000 },
  signup: { count: 30, window: 60_000 },
  eval: { count: 180, window: 60_000 }, // preserve the public Round 2 grader contract
  chat: { count: 40, window: 60_000 },
  mcp: { count: 300, window: 60_000 },
  groupRead: { count: 180, window: 60_000 },
  groupWrite: { count: 50, window: 60_000 },
} as const;

export function consumeRateLimit(scope: string, identity: string, limit: number, windowMs: number, now = Date.now()) {
  if (now - lastSweep > 30_000 || buckets.size >= MAX_BUCKETS) {
    for (const [k, b] of buckets) if (b.until <= now) buckets.delete(k);
    lastSweep = now;
  }
  // Hash identifiers to avoid retaining raw account emails or bearer credentials.
  const key = scope + ":" + createHash("sha256").update(identity.slice(0, 512)).digest("hex");
  let bucket = buckets.get(key);
  if (!bucket || bucket.until <= now) {
    if (buckets.size >= MAX_BUCKETS) return { allowed: false, retryAfter: 60 };
    bucket = { count: 0, until: now + windowMs };
    buckets.set(key, bucket);
  }
  if (bucket.count >= limit) return { allowed: false, retryAfter: Math.max(1, Math.ceil((bucket.until - now) / 1000)) };
  bucket.count++;
  return { allowed: true, retryAfter: 0 };
}

type Rate = { readonly count: number; readonly window: number };
const rateBody = { error: "RATE_LIMITED", message: "Too many requests. Please wait and try again." };
export function webRateLimit(scope: string, identity: string, rate: Rate): NextResponse | null {
  const r = consumeRateLimit(scope, identity, rate.count, rate.window);
  return r.allowed ? null : NextResponse.json(rateBody, { status: 429, headers: { "Retry-After": String(r.retryAfter), "Cache-Control": "no-store" } });
}
export function expressRateLimit(res: Response, scope: string, identity: string, rate: Rate): boolean {
  const r = consumeRateLimit(scope, identity, rate.count, rate.window);
  if (r.allowed) return true;
  res.setHeader("Retry-After", String(r.retryAfter));
  res.status(429).json(rateBody);
  return false;
}
export function expressClientKey(req: Request) {
  return req.ip || req.socket.remoteAddress || "unknown";
}
export function webClientKey(req: globalThis.Request) {
  // Only use a forwarded client address on the explicitly configured trusted deployment.
  const forwarded = process.env.VERCEL === "1" ? req.headers.get("x-vercel-forwarded-for") :
    process.env.TRUST_PROXY === "true" ? req.headers.get("x-forwarded-for") : null;
  return forwarded?.split(",")[0].trim().slice(0, 80) || "anonymous";
}
export function isAllowedMcpOrigin(origin: string | null, ownOrigin?: string) {
  if (!origin) return true; // native MCP clients do not supply a browser Origin
  const allowed = (process.env.MCP_ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
  if (ownOrigin) allowed.push(ownOrigin);
  if (process.env.APP_ORIGIN) allowed.push(process.env.APP_ORIGIN);
  for (const host of [process.env.VERCEL_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL]) if (host) allowed.push(`https://${host}`);
  if (process.env.NODE_ENV !== "production") {
    const port = process.env.PORT || "3000";
    allowed.push(`http://localhost:${port}`, `http://127.0.0.1:${port}`);
  }
  return allowed.includes(origin);
}
export const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), geolocation=(), microphone=(self)",
  "Content-Security-Policy": "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
};
export function securityHeaders(req: Request, res: Response, next: NextFunction) {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
  if (req.path.startsWith("/api/") || req.path === "/mcp") res.setHeader("Cache-Control", "no-store");
  next();
}
