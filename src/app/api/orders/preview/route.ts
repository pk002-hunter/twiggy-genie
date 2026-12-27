import { NextResponse } from "next/server";
import { previewOrder } from "@/server/commerce";
import { requireWebAuth, webErrorResponse } from "@/server/web-auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;
  try {
    return NextResponse.json(await previewOrder(auth.user));
  } catch (err) {
    return webErrorResponse(err);
  }
}
