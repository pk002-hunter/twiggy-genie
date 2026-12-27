import { NextResponse } from "next/server";
import { z } from "zod";
import { createGroupOrder, listUserGroupOrders } from "@/server/group";
import { requireWebAuth, webErrorResponse } from "@/server/web-auth";

export const dynamic = "force-dynamic";

const createGroupSchema = z.object({
  restaurant_id: z.string().min(1),
  title: z.string().max(80).optional(),
});

export async function GET(req: Request) {
  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;
  try {
    return NextResponse.json({ groups: await listUserGroupOrders(auth.user.id) });
  } catch (err) {
    return webErrorResponse(err);
  }
}

export async function POST(req: Request) {
  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = createGroupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const group = await createGroupOrder(auth.user, parsed.data);
    return NextResponse.json(group, { status: 201 });
  } catch (err) {
    return webErrorResponse(err);
  }
}
