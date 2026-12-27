import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { getCityMeta, normalizeCity } from "@/lib/geo";
import { normalizeDiet, parseAllergens } from "@/lib/guardrails";
import { toAuthenticatedUser } from "@/server/commerce";
import { requireWebAuth } from "@/server/web-auth";

export const dynamic = "force-dynamic";

const profileUpdateSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  address: z.string().min(3).max(200).optional(),
  city: z.string().optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg", "non-veg"]).optional(),
  allergens: z.array(z.string()).optional(),
  defaultBudget: z.number().int().min(50).max(50000).optional(),
});

export async function GET(req: Request) {
  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({ user: auth.user });
}

export async function PUT(req: Request) {
  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = profileUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const nextCity = data.city ? normalizeCity(data.city) : auth.user.city;
  const cityMeta = getCityMeta(nextCity);
  const cityChanged = nextCity !== auth.user.city;

  const updated = await prisma.user.update({
    where: { id: auth.user.id },
    data: {
      ...(data.name ? { name: data.name.trim() } : {}),
      ...(data.address
        ? { address: data.address.trim() }
        : cityChanged
          ? { address: cityMeta.defaultAddress }
          : {}),
      ...(data.city ? { city: nextCity, lat: cityMeta.lat, lng: cityMeta.lng } : {}),
      ...(data.diet ? { diet: normalizeDiet(data.diet) } : {}),
      ...(data.allergens ? { allergens: JSON.stringify(parseAllergens(data.allergens)) } : {}),
      ...(data.defaultBudget !== undefined ? { defaultBudget: data.defaultBudget } : {}),
    },
  });

  return NextResponse.json({ user: toAuthenticatedUser(updated) });
}
