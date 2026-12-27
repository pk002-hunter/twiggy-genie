import { NextResponse } from "next/server";
import { clearCart, viewCart } from "@/server/commerce";
import { requireWebAuth, webErrorResponse } from "@/server/web-auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;
  try {
    return NextResponse.json(await viewCart(auth.user));
  } catch (err) {
    return webErrorResponse(err);
  }
}

export async function DELETE(req: Request) {
  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;
  try {
    await clearCart(auth.user.id);
    return NextResponse.json(await viewCart(auth.user));
  } catch (err) {
    return webErrorResponse(err);
  }
}
