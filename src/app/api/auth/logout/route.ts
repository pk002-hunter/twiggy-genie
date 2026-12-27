import { NextResponse } from "next/server";
import { requireWebAuth } from "@/server/web-auth";
import { revokeBearerToken } from "@/server/auth";

export async function POST(req: Request) {
  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;
  await revokeBearerToken(auth.token, auth.user.id);
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
