import { NextResponse } from "next/server";
import { getMenu } from "@/server/commerce";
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
    const sp = new URL(req.url).searchParams;
    const result = await getMenu(auth.user, {
      restaurant_id: id,
      query: sp.get("query") ?? undefined,
      max_price: sp.get("max_price") ? Number(sp.get("max_price")) : undefined,
      max_eta_minutes: sp.get("max_eta_minutes") ? Number(sp.get("max_eta_minutes")) : undefined,
      min_spice: sp.get("min_spice") ? Number(sp.get("min_spice")) : undefined,
      max_spice: sp.get("max_spice") ? Number(sp.get("max_spice")) : undefined,
      max_calories: sp.get("max_calories") ? Number(sp.get("max_calories")) : undefined,
      min_protein_g: sp.get("min_protein_g") ? Number(sp.get("min_protein_g")) : undefined,
      healthy_only: sp.get("healthy_only") === "true",
      veg_only: sp.get("veg_only") === "true",
    });
    return NextResponse.json(result);
  } catch (err) {
    return webErrorResponse(err);
  }
}
