import { NextResponse } from "next/server";
import { profileUpdateSchema, updateAccountProfile } from "@/server/auth";
import { requireWebAuth } from "@/server/web-auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({ user: auth.user });
}

export async function PUT(req: Request) {
  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = profileUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  return NextResponse.json({ user: await updateAccountProfile(auth.user, parsed.data) });
}
