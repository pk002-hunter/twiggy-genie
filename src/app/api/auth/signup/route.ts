import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { ensureSeeded } from "@/server/seed";
import { hashPassword } from "@/lib/auth-crypto";
import { issueBearerToken, signupSchema } from "@/server/auth";
import { LIMITS, webClientKey, webRateLimit } from "@/server/security";
import { getCityMeta, normalizeCity } from "@/lib/geo";
import { normalizeDiet, parseAllergens } from "@/lib/guardrails";
import { toAuthenticatedUser } from "@/server/commerce";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const limited = webRateLimit("signup", webClientKey(req), LIMITS.signup);
  if (limited) return limited;
  await ensureSeeded();
  const body = await req.json().catch(() => null);
  const parsed = signupSchema.safeParse(body);
  if (!parsed.success) {
    const flat = parsed.error.flatten();
    const firstField = Object.entries(flat.fieldErrors).find(
      ([, msgs]) => Array.isArray(msgs) && msgs.length > 0
    );
    const message = firstField
      ? `${firstField[0]}: ${firstField[1]![0]}`
      : "Please check your sign up details and try again.";
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message, details: flat },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const email = data.email.toLowerCase().trim();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return NextResponse.json(
      { error: "EMAIL_EXISTS", message: "An account with this email already exists." },
      { status: 409 }
    );
  }

  const city = normalizeCity(data.city);
  const meta = getCityMeta(city);
  const user = await prisma.user.create({
    data: {
      email,
      passwordHash: hashPassword(data.password),
      name: data.name.trim(),
      city,
      address: data.address?.trim() || meta.defaultAddress,
      lat: meta.lat,
      lng: meta.lng,
      diet: normalizeDiet(data.diet),
      allergens: JSON.stringify(parseAllergens(data.allergens ?? [])),
      defaultBudget: data.defaultBudget ?? 500,
    },
  });

  const token = await issueBearerToken(user.id);

  return NextResponse.json({ token, user: toAuthenticatedUser(user) }, { status: 201 });
}
