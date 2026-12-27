import { NextResponse } from "next/server";
import { z } from "zod";
import { getGroupOrder, updateGroupItem } from "@/server/group";
import { extractBearerFromWebRequest, webErrorResponse } from "@/server/web-auth";
import { authenticateBearerToken } from "@/server/auth";
import { LIMITS, webRateLimit, webClientKey } from "@/server/security";

export const dynamic = "force-dynamic";

const itemSchema = z.object({
  participant_name: z.string().min(1).max(60),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  allergens: z.array(z.string().max(40)).max(20).optional(),
  dish_id: z.string().min(1),
  quantity: z.number().int().min(1).max(20).optional(),
  action: z.enum(["add", "remove"]).optional(),
});

export async function GET(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const limited = webRateLimit("group-read", webClientKey(req), LIMITS.groupRead);
    if (limited) return limited;
    const { code } = await context.params;
    const token = extractBearerFromWebRequest(req);
    const viewer = token ? await authenticateBearerToken(token) : null;
    return NextResponse.json(await getGroupOrder(code, viewer?.id));
  } catch (err) {
    return webErrorResponse(err);
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  const limited = webRateLimit("group-write", webClientKey(req), LIMITS.groupWrite);
  if (limited) return limited;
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
    const token = extractBearerFromWebRequest(req);
    const viewer = token ? await authenticateBearerToken(token) : null;
    return NextResponse.json(await updateGroupItem(code, parsed.data, viewer?.id));
  } catch (err) {
    return webErrorResponse(err);
  }
}
