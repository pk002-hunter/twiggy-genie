import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { ensureSeeded } from "@/server/seed";
import { generateBearerToken, hashPassword } from "@/lib/auth-crypto";
import { getCityMeta, normalizeCity } from "@/lib/geo";
import { normalizeDiet, parseAllergens } from "@/lib/guardrails";
import { toAuthenticatedUser } from "@/server/commerce";

export const dynamic = "force-dynamic";

const evalTokenSchema = z.object({
  diet: z.string().optional(),
  allergens: z.array(z.string()).optional(),
  city: z.string().optional(),
  budget: z.number().int().min(1).max(100000).optional(),
  name: z.string().optional(),
  address: z.string().optional(),
});

export async function POST(req: Request) {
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
  const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const user = await prisma.user.create({
    data: {
      email: `eval_${suffix}@twiggy.local`,
      passwordHash: hashPassword(`eval_${suffix}`),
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

  const token = generateBearerToken();
  await prisma.authToken.create({
    data: { token, userId: user.id },
  });

  return NextResponse.json({
    token,
    user: toAuthenticatedUser(user),
  });
}
