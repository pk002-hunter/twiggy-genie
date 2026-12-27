import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { ensureSeeded } from "@/server/seed";
import { hashPassword } from "@/lib/auth-crypto";
import { randomBytes, randomUUID } from "node:crypto";
import { evalTokenSchema, issueBearerToken } from "@/server/auth";
import { LIMITS, webClientKey, webRateLimit } from "@/server/security";
import { getCityMeta, normalizeCity } from "@/lib/geo";
import { normalizeDiet, parseAllergens } from "@/lib/guardrails";
import { toAuthenticatedUser } from "@/server/commerce";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const limited = webRateLimit("eval", webClientKey(req), LIMITS.eval);
  if (limited) return limited;
  await ensureSeeded();
  let body: unknown = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const parsed = evalTokenSchema.safeParse(body ?? {});
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const city = normalizeCity(data.city);
  const meta = getCityMeta(city);
  const diet = normalizeDiet(data.diet);
  const allergens = parseAllergens(data.allergens ?? []);
  const budget = data.budget ?? 500;
  const suffix = randomUUID();

  const user = await prisma.user.create({
    data: {
      email: `eval_${suffix}@twiggy.local`,
      passwordHash: hashPassword(randomBytes(32).toString("hex")),
      name: data.name?.trim() || `Eval User (${city})`,
      address: data.address?.trim() || meta.defaultAddress,
      city,
      lat: meta.lat,
      lng: meta.lng,
      diet,
      allergens: JSON.stringify(allergens),
      defaultBudget: budget,
      isEvalUser: true,
    },
  });

  const token = await issueBearerToken(user.id, true);

  return NextResponse.json({
    token,
    user: toAuthenticatedUser(user),
  });
}
