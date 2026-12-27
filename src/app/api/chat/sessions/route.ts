import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { requireWebAuth } from "@/server/web-auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;

  const sessions = await prisma.chatSession.findMany({
    where: { userId: auth.user.id },
    orderBy: { updatedAt: "desc" },
    take: 20,
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });
  return NextResponse.json({ sessions });
}

export async function POST(req: Request) {
  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;

  const body = (await req.json().catch(() => ({}))) as { title?: string };
  const title =
    typeof body.title === "string" && body.title.trim()
      ? body.title.trim().slice(0, 80)
      : "New Order Chat";

  const session = await prisma.chatSession.create({
    data: { userId: auth.user.id, title },
    include: { messages: true },
  });
  return NextResponse.json({ session }, { status: 201 });
}
