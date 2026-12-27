import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { ensureSeeded } from "@/server/seed";
import { generateBearerToken, hashPassword } from "@/lib/auth-crypto";
import { getCityMeta, normalizeCity } from "@/lib/geo";
import { normalizeDiet, parseAllergens } from "@/lib/guardrails";
import { toAuthenticatedUser } from "@/server/commerce";

export const dynamic = "force-dynamic";

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(1).max(80),
  address: z.string().min(3).max(200).optional(),
  city: z.string().optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg", "non-veg"]).optional(),
  allergens: z.array(z.string()).optional(),
  defaultBudget: z.number().int().min(50).max(50000).optional(),
});

export async function POST(req: Request) {
  await ensureSeeded();
  const body = await req.json().catch(() => null);
  const parsed = signupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", details: parsed.error.flatten() },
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

  const token = generateBearerToken();
  await prisma.authToken.create({ data: { token, userId: user.id } });

  return NextResponse.json({ token, user: toAuthenticatedUser(user) }, { status: 201 });
}
