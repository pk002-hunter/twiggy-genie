import { NextResponse } from "next/server";
import { trackOrder } from "@/server/commerce";
import { requireWebAuth, webErrorResponse } from "@/server/web-auth";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;
  try {
    const { id } = await context.params;
    return NextResponse.json(await trackOrder(auth.user, id));
  } catch (err) {
    return webErrorResponse(err);
  }
}
