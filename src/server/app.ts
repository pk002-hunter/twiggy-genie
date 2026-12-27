import express from "express";
import cors from "cors";
import { createAuthRouter } from "./auth";
import { createCommerceRouter } from "./routes";
import { createMcpRouter } from "./mcp";
import { createChatRouter } from "./chat-routes";

export function createExpressApp() {
  const app = express();

  app.use(
    cors({
      origin: true,
      credentials: true,
      exposedHeaders: ["mcp-session-id"],
    })
  );

  app.get("/health", (_req, res) => {
    res.json({
      ok: true,
      service: "twiggy-genie",
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
      model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
      timestamp: new Date().toISOString(),
    });
  });

  app.use("/api", express.json({ limit: "2mb" }));
  app.use("/mcp", express.json({ limit: "2mb" }));

  app.use("/api", createAuthRouter());
  app.use("/api", createCommerceRouter());
  app.use("/api", createChatRouter());
  app.use("/", createMcpRouter());

  return app;
}
