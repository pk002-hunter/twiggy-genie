import dns from "node:dns";
dns.setDefaultResultOrder("ipv4first");
import "dotenv/config";
import next from "next";
import { createExpressApp } from "./app";
import { seedDatabase } from "./seed";
import { startOrderSimulator } from "./simulator";

async function main() {
  const isProdFlag = process.argv.includes("--prod");
  const dev = !isProdFlag && process.env.NODE_ENV !== "production";
  const port = Number(process.env.PORT || 3000);

  await seedDatabase(false);
  startOrderSimulator();

  const nextApp = next({ dev });
  const handle = nextApp.getRequestHandler();
  await nextApp.prepare();

  const app = createExpressApp();

  // Pass all remaining routes to Next.js App Router
  app.use((req, res) => {
    return handle(req, res);
  });

  app.listen(port, "0.0.0.0", () => {
    console.log(`Twiggy Genie server running at http://localhost:${port}`);
    console.log(`MCP Streamable HTTP endpoint: http://localhost:${port}/mcp`);
    console.log(`Eval token endpoint: POST http://localhost:${port}/api/eval/token`);
  });
}

main().catch((err) => {
  console.error("Failed to start Twiggy Genie server:", err);
  process.exit(1);
});
