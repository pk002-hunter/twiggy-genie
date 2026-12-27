import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { runGenieTurn } from "@/server/genie";
import { requireWebAuth } from "@/server/web-auth";
import { webRateLimit, LIMITS } from "@/server/security";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const chatBodySchema = z.object({
  sessionId: z.string().optional(),
  message: z.string().min(1).max(2000),
  stream: z.boolean().optional(),
});

export async function POST(req: Request) {
  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;
  const limited = webRateLimit("chat", auth.user.id, LIMITS.chat);
  if (limited) return limited;

  const body = await req.json().catch(() => null);
  const parsed = chatBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  let sessionId = parsed.data.sessionId;
  if (sessionId) {
    const existing = await prisma.chatSession.findUnique({ where: { id: sessionId } });
    if (!existing || existing.userId !== auth.user.id) {
      return NextResponse.json(
        { error: "SESSION_NOT_FOUND", message: "Chat session not found." },
        { status: 404 }
      );
    }
  } else {
    const created = await prisma.chatSession.create({
      data: {
        userId: auth.user.id,
        title: parsed.data.message.slice(0, 50),
      },
    });
    sessionId = created.id;
  }

  const wantStream = parsed.data.stream !== false;

  if (!wantStream) {
    try {
      const result = await runGenieTurn({
        user: auth.user,
        bearerToken: auth.token,
        sessionId,
        message: parsed.data.message,
      });
      return NextResponse.json({ sessionId, ...result });
    } catch (err) {
      console.error("Chat error:", err);
      return NextResponse.json(
        {
          error: "CHAT_ERROR",
          message: "Failed to run Genie agent.",
        },
        { status: 500 }
      );
    }
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (event: string, data: unknown) => {
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        } catch {
          // stream closed
        }
      };

      emit("session", { sessionId });

      try {
        await runGenieTurn({
          user: auth.user,
          bearerToken: auth.token,
          sessionId: sessionId!,
          message: parsed.data.message,
          emit,
        });
      } catch (err) {
        console.error("Chat stream error:", err);
        emit("error", {
          error: "CHAT_ERROR",
          message: "Failed to run Genie agent.",
        });
      } finally {
        try {
          controller.close();
        } catch {
          // already closed
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
