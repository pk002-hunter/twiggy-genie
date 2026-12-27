import { NextResponse } from "next/server";
import { searchRestaurants } from "@/server/commerce";
import { requireWebAuth, webErrorResponse } from "@/server/web-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;

  try {
    const sp = new URL(req.url).searchParams;
    const result = await searchRestaurants(auth.user, {
      city: sp.get("city") ?? undefined,
      cuisine: sp.get("cuisine") ?? undefined,
      query: sp.get("query") ?? undefined,
      veg_only: sp.get("veg_only") === "true",
      max_price: sp.get("max_price") ? Number(sp.get("max_price")) : undefined,
      min_rating: sp.get("min_rating") ? Number(sp.get("min_rating")) : undefined,
      max_eta_minutes: sp.get("max_eta_minutes") ? Number(sp.get("max_eta_minutes")) : undefined,
      min_spice: sp.get("min_spice") ? Number(sp.get("min_spice")) : undefined,
      max_spice: sp.get("max_spice") ? Number(sp.get("max_spice")) : undefined,
      max_calories: sp.get("max_calories") ? Number(sp.get("max_calories")) : undefined,
      min_protein_g: sp.get("min_protein_g") ? Number(sp.get("min_protein_g")) : undefined,
      healthy_only: sp.get("healthy_only") === "true",
      open_only: sp.get("open_only") === "true",
      limit: sp.get("limit") ? Number(sp.get("limit")) : undefined,
    });
    return NextResponse.json(result);
  } catch (err) {
    return webErrorResponse(err);
  }
}
