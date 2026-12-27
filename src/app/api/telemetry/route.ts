import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/server/db";
import { ensureSeeded } from "@/server/seed";
import { requireWebAuth } from "@/server/web-auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;

  await ensureSeeded();

  const [restaurantsCount, dishesCount, ordersCount, groupOrdersCount, assistantMessages] =
    await Promise.all([
      prisma.restaurant.count(),
      prisma.dish.count(),
      prisma.order.count({ where: { userId: auth.user.id } }),
      prisma.groupOrder.count({ where: { hostUserId: auth.user.id } }),
      prisma.chatMessage.findMany({
        where: { role: "assistant", session: { userId: auth.user.id } },
        orderBy: { createdAt: "desc" },
        take: 40,
        select: { toolTrace: true },
      }),
    ]);

  let totalToolCalls = 0;
  let blockedCalls = 0;
  let totalDurationMs = 0;
  const toolCounts: Record<string, number> = {};

  for (const msg of assistantMessages) {
    if (!msg.toolTrace) continue;
    try {
      const trace = JSON.parse(msg.toolTrace) as Array<{
        tool?: string;
        ok?: boolean;
        durationMs?: number;
      }>;
      for (const t of trace) {
        if (!t.tool) continue;
        totalToolCalls += 1;
        toolCounts[t.tool] = (toolCounts[t.tool] ?? 0) + 1;
        if (t.ok === false) blockedCalls += 1;
        if (typeof t.durationMs === "number") totalDurationMs += t.durationMs;
      }
    } catch {
      // ignore invalid JSON
    }
  }

  let evalSummary: Record<string, unknown> | null = null;
  try {
    const resultsPath = path.resolve(process.cwd(), "evals/results.json");
    if (fs.existsSync(resultsPath)) {
      const raw = JSON.parse(fs.readFileSync(resultsPath, "utf-8"));
      evalSummary = {
        engine: raw.engine,
        intentsEvaluated: raw.intentsEvaluated,
        taskSuccessCount: raw.taskSuccessCount,
        taskSuccessRatePct: raw.taskSuccessRatePct,
        constraintViolations: raw.constraintViolations,
        avgToolCalls: raw.avgToolCalls,
        avgLatencyMs: raw.avgLatencyMs,
      };
    }
  } catch {
    // optional in production bundles without evals/results.json
  }

  return NextResponse.json({
    catalog: { restaurants: restaurantsCount, dishes: dishesCount },
    userStats: {
      ordersCount,
      groupOrdersCount,
      totalToolCalls,
      blockedCalls,
      avgToolLatencyMs: totalToolCalls > 0 ? Math.round(totalDurationMs / totalToolCalls) : 0,
      toolCounts,
    },
    evalSummary,
  });
}
