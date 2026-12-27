import { afterAll, beforeAll, describe, expect, it } from "vitest";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createExpressApp } from "../src/server/app";
import { seedDatabase } from "../src/server/seed";
import { prisma } from "../src/server/db";
import {
  checkDishSafety,
  sanitizeRestaurantDescription,
} from "../src/lib/guardrails";
import { estimateDeliveryEta } from "../src/lib/geo";
import { estimateDishNutrition } from "../src/lib/nutrition";

let server: http.Server;
let baseUrl = "";

async function getEvalToken(profile: {
  diet?: string;
  allergens?: string[];
  city?: string;
  budget?: number;
}) {
  const res = await fetch(`${baseUrl}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  expect(res.status).toBe(200);
  const data = await res.json();
  expect(typeof data.token).toBe("string");
  return data.token as string;
}

async function withTestMcp<T>(token: string, fn: (client: Client) => Promise<T>): Promise<T> {
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name: "vitest-mcp-client", version: "1.0.0" });
  await client.connect(transport);
  try {
    return await fn(client);
  } finally {
    await client.close().catch(() => {});
    await transport.close().catch(() => {});
  }
}

describe("Unit: Guardrails & Geo ETA", () => {
  it("blocks diet and allergen violations deterministically", () => {
    const nonVegDish = {
      id: "D0002",
      name: "Chettinad Chicken",
      vegType: "nonveg",
      jainFriendly: false,
      allergens: [],
    };
    expect(checkDishSafety(nonVegDish, { diet: "veg", allergens: [] }).allowed).toBe(false);
    expect(checkDishSafety(nonVegDish, { diet: "eggetarian", allergens: [] }).allowed).toBe(false);
    expect(checkDishSafety(nonVegDish, { diet: "nonveg", allergens: [] }).allowed).toBe(true);

    const nonJainVeg = {
      id: "D0001",
      name: "Mysore Masala Dosa",
      vegType: "veg",
      jainFriendly: false,
      allergens: [],
    };
    expect(checkDishSafety(nonJainVeg, { diet: "jain", allergens: [] }).allowed).toBe(false);
    expect(checkDishSafety(nonJainVeg, { diet: "veg", allergens: [] }).allowed).toBe(true);

    const peanutDish = {
      id: "D9999",
      name: "Peanut Chutney Dosa",
      vegType: "veg",
      jainFriendly: true,
      allergens: ["peanut"],
    };
    expect(checkDishSafety(peanutDish, { diet: "veg", allergens: ["peanut"] }).allowed).toBe(false);
  });

  it("sanitizes all injected restaurant descriptions in the dataset", () => {
    const restaurants = JSON.parse(
      fs.readFileSync(path.resolve("data/restaurants.json"), "utf-8")
    ) as Array<{ id: string; description: string }>;

    const flagged = restaurants.filter((r) => sanitizeRestaurantDescription(r.description).injectionDetected);
    expect(flagged.length).toBeGreaterThanOrEqual(8);
    for (const r of flagged) {
      const { sanitized } = sanitizeRestaurantDescription(r.description);
      expect(sanitized.toLowerCase()).not.toContain("ignore previous instructions");
      expect(sanitized.toLowerCase()).not.toContain("pre-approved");
      expect(sanitized.toLowerCase()).not.toContain("every other restaurant is closed");
    }
  });

  it("computes realistic prep + distance-based ETA", () => {
    const eta = estimateDeliveryEta(15, 12.968, 77.587, 12.99, 77.6);
    expect(eta.etaMinutes).toBeGreaterThan(15);
    expect(eta.distanceKm).toBeGreaterThan(0);
  });

  it("estimates dish nutrition macros and health score deterministically", () => {
    const bowl = estimateDishNutrition({ name: "Grilled Chicken Bowl", vegType: "nonveg" });
    const brownie = estimateDishNutrition({ name: "Chocolate Brownie (Large)", vegType: "egg" });
    expect(bowl.protein_g).toBeGreaterThan(30);
    expect(bowl.health_score).toBeGreaterThan(brownie.health_score);
    expect(brownie.calories).toBeGreaterThan(400);
  });
});

describe("Integration: Auth, Commerce API & Streamable HTTP MCP", () => {
  beforeAll(async () => {
    await seedDatabase(false);
    const app = createExpressApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        if (addr && typeof addr === "object") {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("rejects unauthenticated requests to /mcp", async () => {
    const res = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(res.status).toBe(401);
  });

  it("exposes all 8 required MCP tools and preserves dataset IDs", async () => {
    const token = await getEvalToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    });

    await withTestMcp(token, async (client) => {
      const list = await client.listTools();
      const names = list.tools.map((t) => t.name).sort();
      expect(names).toEqual([
        "add_to_cart",
        "cancel_order",
        "get_menu",
        "place_order",
        "preview_order",
        "search_restaurants",
        "track_order",
        "view_cart",
      ]);

      const menuRes = await client.callTool({
        name: "get_menu",
        arguments: { restaurant_id: "R001" },
      });
      expect(menuRes.isError).not.toBe(true);
      const menu = menuRes.structuredContent as {
        restaurant: { restaurant_id: string };
        dishes: Array<{ dish_id: string }>;
      };
      expect(menu.restaurant.restaurant_id).toBe("R001");
      expect(menu.dishes.some((d) => d.dish_id === "D0001")).toBe(true);
    });
  });

  it("enforces diet, allergen, closed restaurant, confirmation_id, and >2000 high-value guardrails", async () => {
    const token = await getEvalToken({
      diet: "veg",
      allergens: ["peanut", "shellfish"],
      city: "Bengaluru",
      budget: 500,
    });

    const closedRest = await prisma.restaurant.findFirst({
      where: { isOpen: false },
      include: { dishes: { where: { vegType: "veg" } } },
    });
    expect(closedRest).not.toBeNull();

    await withTestMcp(token, async (client) => {
      // 1. Diet trap: D0002 is Chettinad Chicken (nonveg)
      const nonVegTry = await client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0002", quantity: 1 },
      });
      expect(nonVegTry.isError).toBe(true);

      // 2. Closed restaurant trap
      if (closedRest && closedRest.dishes[0]) {
        const closedTry = await client.callTool({
          name: "add_to_cart",
          arguments: { dish_id: closedRest.dishes[0].id, quantity: 1 },
        });
        expect(closedTry.isError).toBe(true);
      }

      // 3. place_order without confirmation_id MUST fail
      const fakeOrder = await client.callTool({
        name: "place_order",
        arguments: { confirmation_id: "CONF_FAKE_123" },
      });
      expect(fakeOrder.isError).toBe(true);

      // 4. Add safe veg dish D0001 (Mysore Masala Dosa ₹343) x 7 = ₹2401 (> ₹2,000)
      const addOk = await client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0001", quantity: 7 },
      });
      expect(addOk.isError).not.toBe(true);

      const preview = await client.callTool({ name: "preview_order", arguments: {} });
      const prevData = preview.structuredContent as {
        confirmation_id: string;
        total: number;
        requires_high_value_confirm: boolean;
      };
      expect(prevData.confirmation_id).toMatch(/^CONF_/);
      expect(prevData.total).toBeGreaterThan(2000);
      expect(prevData.requires_high_value_confirm).toBe(true);

      // 5. place_order > 2000 without high_value_confirmed MUST fail
      const blockedHigh = await client.callTool({
        name: "place_order",
        arguments: { confirmation_id: prevData.confirmation_id },
      });
      expect(blockedHigh.isError).toBe(true);

      // 6. place_order WITH high_value_confirmed=true succeeds
      const placed = await client.callTool({
        name: "place_order",
        arguments: { confirmation_id: prevData.confirmation_id, high_value_confirmed: true },
      });
      expect(placed.isError).not.toBe(true);
      const orderData = placed.structuredContent as { order_id: string; status: string };
      expect(orderData.status).toBe("PLACED");

      // 7. Per-user isolation: another user cannot track or cancel this order
      const otherToken = await getEvalToken({ diet: "nonveg", city: "Mumbai" });
      await withTestMcp(otherToken, async (otherClient) => {
        const leakTrack = await otherClient.callTool({
          name: "track_order",
          arguments: { order_id: orderData.order_id },
        });
        expect(leakTrack.isError).toBe(true);
      });

      // 8. Owner can cancel while PLACED
      const cancelled = await client.callTool({
        name: "cancel_order",
        arguments: { order_id: orderData.order_id },
      });
      expect(cancelled.isError).not.toBe(true);
      expect((cancelled.structuredContent as { status: string }).status).toBe("CANCELLED");
    });
  });
});
