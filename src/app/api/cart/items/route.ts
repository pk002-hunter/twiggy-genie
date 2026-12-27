import { NextResponse } from "next/server";
import { z } from "zod";
import { addToCart } from "@/server/commerce";
import { requireWebAuth, webErrorResponse } from "@/server/web-auth";

export const dynamic = "force-dynamic";

const cartItemSchema = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().min(0).max(50).optional(),
  mode: z.enum(["add", "set", "remove"]).optional(),
  replace_restaurant: z.boolean().optional(),
});

export async function POST(req: Request) {
  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = cartItemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    return NextResponse.json(await addToCart(auth.user, parsed.data));
  } catch (err) {
    return webErrorResponse(err);
  }
}
