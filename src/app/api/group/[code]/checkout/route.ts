import { NextResponse } from "next/server";
import { z } from "zod";
import { checkoutGroupOrder } from "@/server/group";
import { requireWebAuth, webErrorResponse } from "@/server/web-auth";

export const dynamic = "force-dynamic";

const checkoutSchema = z.object({
  high_value_confirmed: z.boolean().optional(),
  expected_total: z.number().finite().nonnegative(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = checkoutSchema.safeParse(body ?? {});
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const { code } = await context.params;
    return NextResponse.json(await checkoutGroupOrder(auth.user, code, parsed.data), {
      status: 201,
    });
  } catch (err) {
    return webErrorResponse(err);
  }
}
