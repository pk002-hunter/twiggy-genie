import { NextResponse } from "next/server";
import { getContextualSuggestions } from "@/lib/context";
import { getUserPreferenceSummary } from "@/server/commerce";
import { requireWebAuth, webErrorResponse } from "@/server/web-auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;

  try {
    const sp = new URL(req.url).searchParams;
    const city = sp.get("city") ?? auth.user.city;
    const context = getContextualSuggestions(city);
    const preferences = await getUserPreferenceSummary(auth.user.id);
    return NextResponse.json({ context, preferences });
  } catch (err) {
    return webErrorResponse(err);
  }
}
