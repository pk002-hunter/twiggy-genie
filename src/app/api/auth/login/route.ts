import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { ensureSeeded } from "@/server/seed";
import { generateBearerToken, verifyPassword } from "@/lib/auth-crypto";
import { toAuthenticatedUser } from "@/server/commerce";

export const dynamic = "force-dynamic";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(req: Request) {
  await ensureSeeded();
  const body = await req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const email = parsed.data.email.toLowerCase().trim();
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
    return NextResponse.json(
      { error: "INVALID_CREDENTIALS", message: "Invalid email or password." },
      { status: 401 }
    );
  }

  const token = generateBearerToken();
  await prisma.authToken.create({ data: { token, userId: user.id } });

  return NextResponse.json({ token, user: toAuthenticatedUser(user) });
}
