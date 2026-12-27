import { NextResponse } from "next/server";
import { z } from "zod";
import { listOrders, placeOrder } from "@/server/commerce";
import { requireWebAuth, webErrorResponse } from "@/server/web-auth";

export const dynamic = "force-dynamic";

const placeOrderSchema = z.object({
  confirmation_id: z.string().min(1),
  high_value_confirmed: z.boolean().optional(),
});

export async function GET(req: Request) {
  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;
  try {
    const orders = await listOrders(auth.user);
    return NextResponse.json({ orders });
  } catch (err) {
    return webErrorResponse(err);
  }
}

export async function POST(req: Request) {
  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = placeOrderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const order = await placeOrder(auth.user, parsed.data);
    return NextResponse.json(order, { status: 201 });
  } catch (err) {
    return webErrorResponse(err);
  }
}
