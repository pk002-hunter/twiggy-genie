import { Router } from "express";
import { z } from "zod";
import { AuthenticatedRequest, requireAuth } from "./auth";
import { prisma } from "./db";
import { runGenieTurn } from "./genie";
import { expressRateLimit, LIMITS } from "./security";

export function createChatRouter(): Router {
  const router = Router();

  router.get("/chat/sessions", requireAuth, async (req: AuthenticatedRequest, res) => {
    const sessions = await prisma.chatSession.findMany({
      where: { userId: req.user!.id },
      orderBy: { updatedAt: "desc" },
      take: 20,
      include: {
        messages: {
          orderBy: { createdAt: "asc" },
        },
      },
    });
    res.json({ sessions });
  });

  router.post("/chat/sessions", requireAuth, async (req: AuthenticatedRequest, res) => {
    const title = typeof req.body?.title === "string" && req.body.title.trim()
      ? req.body.title.trim().slice(0, 80)
      : "New Order Chat";
    const session = await prisma.chatSession.create({
      data: { userId: req.user!.id, title },
      include: { messages: true },
    });
    res.status(201).json({ session });
  });

  const chatBodySchema = z.object({
    sessionId: z.string().optional(),
    message: z.string().min(1).max(2000),
    stream: z.boolean().optional(),
  });

  router.post("/chat", requireAuth, async (req: AuthenticatedRequest, res) => {
    if (!expressRateLimit(res, "chat", req.user!.id, LIMITS.chat)) return;
    const parsed = chatBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
      return;
    }

    let sessionId = parsed.data.sessionId;
    if (sessionId) {
      const existing = await prisma.chatSession.findUnique({ where: { id: sessionId } });
      if (!existing || existing.userId !== req.user!.id) {
        res.status(404).json({ error: "SESSION_NOT_FOUND", message: "Chat session not found." });
        return;
      }
    } else {
      const created = await prisma.chatSession.create({
        data: {
          userId: req.user!.id,
          title: parsed.data.message.slice(0, 50),
        },
      });
      sessionId = created.id;
    }

    const wantStream = parsed.data.stream !== false;
    if (!wantStream) {
      try {
        const result = await runGenieTurn({
          user: req.user!,
          bearerToken: req.bearerToken!,
          sessionId,
          message: parsed.data.message,
        });
        res.json({ sessionId, ...result });
      } catch (err) {
        console.error("Chat error:", err);
        res.status(500).json({
          error: "CHAT_ERROR",
          message: "Failed to run Genie agent.",
        });
      }
      return;
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const emit = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    emit("session", { sessionId });

    try {
      await runGenieTurn({
        user: req.user!,
        bearerToken: req.bearerToken!,
        sessionId,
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
      res.end();
    }
  });

  return router;
}
