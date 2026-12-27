import { NextResponse } from "next/server";
import { z } from "zod";
import { getGroupOrder, updateGroupItem } from "@/server/group";
import { webErrorResponse } from "@/server/web-auth";

export const dynamic = "force-dynamic";

const itemSchema = z.object({
  participant_name: z.string().min(1).max(60),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  allergens: z.array(z.string()).optional(),
  dish_id: z.string().min(1),
  quantity: z.number().int().min(1).max(20).optional(),
  action: z.enum(["add", "remove"]).optional(),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    return NextResponse.json(await getGroupOrder(code));
  } catch (err) {
    return webErrorResponse(err);
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  const body = await req.json().catch(() => null);
  const parsed = itemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const { code } = await context.params;
    return NextResponse.json(await updateGroupItem(code, parsed.data));
  } catch (err) {
    return webErrorResponse(err);
  }
}
