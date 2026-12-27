import { Request, Response, Router } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { authenticateBearerToken, extractBearerToken } from "./auth";
import { isAllowedMcpOrigin, expressRateLimit, expressClientKey, LIMITS } from "./security";
import {
  addToCart,
  AuthenticatedUser,
  cancelOrder,
  CommerceError,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
} from "./commerce";

function toolSuccess<T extends Record<string, unknown>>(data: T) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  };
}

function toolError(err: unknown) {
  if (err instanceof CommerceError) {
    return {
      isError: true as const,
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(
            {
              error: err.code,
              message: err.message,
              ...(err.details ? { details: err.details } : {}),
            },
            null,
            2
          ),
        },
      ],
    };
  }
  return {
    isError: true as const,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({
          error: "INTERNAL_ERROR",
          message: "Internal server error",
        }),
      },
    ],
  };
}

const nutritionOutputSchema = z.object({
  calories: z.number(),
  protein_g: z.number(),
  carbs_g: z.number(),
  fat_g: z.number(),
  fiber_g: z.number(),
  sugar_g: z.number(),
  sodium_mg: z.number(),
  health_score: z.number(),
  tags: z.array(z.string()),
});

const cartNutritionTotalsSchema = z.object({
  calories: z.number(),
  protein_g: z.number(),
  carbs_g: z.number(),
  fat_g: z.number(),
  fiber_g: z.number(),
  sugar_g: z.number(),
  sodium_mg: z.number(),
  avg_health_score: z.number(),
});

const dishOutputSchema = z.object({
  dish_id: z.string(),
  name: z.string(),
  veg_type: z.string(),
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()),
  price: z.number(),
  prep_minutes: z.number(),
  eta_minutes: z.number(),
  rating: z.number(),
  nutrition: nutritionOutputSchema,
});

const cartOutputSchema = z.object({
  empty: z.boolean(),
  restaurant: z
    .object({
      restaurant_id: z.string(),
      name: z.string(),
      city: z.string(),
      is_open: z.boolean(),
    })
    .nullable(),
  items: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      veg_type: z.string(),
      jain_friendly: z.boolean(),
      spice_level: z.number(),
      allergens: z.array(z.string()),
      unit_price: z.number(),
      quantity: z.number(),
      line_total: z.number(),
      nutrition: nutritionOutputSchema,
    })
  ),
  subtotal: z.number(),
  delivery_fee: z.number(),
  total: z.number(),
  estimated_eta_minutes: z.number(),
  requires_high_value_confirm: z.boolean(),
  within_budget: z.boolean(),
  user_budget: z.number(),
  nutrition_totals: cartNutritionTotalsSchema,
});

const orderOutputSchema = z.object({
  order_id: z.string(),
  confirmation_id: z.string(),
  status: z.string(),
  restaurant: z.object({
    restaurant_id: z.string(),
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
  }),
  items: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      quantity: z.number(),
      unit_price: z.number(),
      line_total: z.number(),
    })
  ),
  subtotal: z.number(),
  delivery_fee: z.number(),
  total: z.number(),
  delivery_address: z.string(),
  estimated_eta_minutes: z.number(),
  placed_at: z.string(),
  status_updated_at: z.string(),
});

export function createTwiggyMcpServer(user: AuthenticatedUser): McpServer {
  const server = new McpServer({
    name: "twiggy-mcp-server",
    version: "1.0.0",
  });

  // 1. search_restaurants
  server.registerTool(
    "search_restaurants",
    {
      title: "Search Restaurants",
      description:
        "Search Twiggy restaurants and matching dishes filtered by city, cuisine, price, rating, spice level, and delivery ETA (prep_minutes + travel time). Automatically enforces the authenticated user's diet and allergen restrictions.",
      inputSchema: {
        city: z.string().optional().describe("City name (defaults to user's profile city)."),
        cuisine: z.string().optional().describe("Cuisine filter e.g. South Indian, Biryani, Chinese, North Indian, Street Food, Desserts, Healthy, Seafood."),
        query: z.string().optional().describe("Search keyword for restaurant or dish name."),
        veg_only: z.boolean().optional().describe("Restrict to vegetarian dishes only."),
        max_price: z.number().optional().describe("Maximum dish price in INR."),
        min_rating: z.number().optional().describe("Minimum restaurant rating (0 to 5)."),
        max_eta_minutes: z.number().optional().describe("Maximum delivery ETA in minutes."),
        min_spice: z.number().int().min(1).max(5).optional().describe("Minimum spice level (1 to 5)."),
        max_spice: z.number().int().min(1).max(5).optional().describe("Maximum spice level (1 to 5)."),
        max_calories: z.number().optional().describe("Maximum calories per dish (kcal)."),
        min_protein_g: z.number().optional().describe("Minimum protein per dish (grams)."),
        healthy_only: z.boolean().optional().describe("If true, return only dishes with health_score >= 75."),
        open_only: z.boolean().optional().describe("If true, exclude closed restaurants."),
        limit: z.number().int().min(1).max(30).optional().describe("Maximum restaurants to return (default 12)."),
      },
      outputSchema: {
        city: z.string(),
        user_diet: z.string(),
        user_allergens: z.array(z.string()),
        total_matches: z.number(),
        restaurants: z.array(
          z.object({
            restaurant_id: z.string(),
            name: z.string(),
            city: z.string(),
            cuisine: z.string(),
            description: z.string(),
            security_note: z.string().optional(),
            rating: z.number(),
            open_hours: z.string(),
            is_open: z.boolean(),
            price_band: z.number(),
            distance_km: z.number(),
            estimated_eta_minutes: z.number(),
            safe_matching_dishes_count: z.number(),
            top_matching_dishes: z.array(dishOutputSchema),
          })
        ),
      },
    },
    async (args) => {
      try {
        const result = await searchRestaurants(user, args);
        return toolSuccess(result);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  // 2. get_menu
  server.registerTool(
    "get_menu",
    {
      title: "Get Restaurant Menu",
      description:
        "Fetch a restaurant's menu with delivery ETA per dish. Automatically filters out dishes that violate the authenticated user's diet or allergens, and lists any blocked query matches.",
      inputSchema: {
        restaurant_id: z.string().describe("Restaurant ID (e.g. R001)."),
        query: z.string().optional().describe("Optional dish name search."),
        max_price: z.number().optional().describe("Maximum dish price in INR."),
        max_eta_minutes: z.number().optional().describe("Maximum delivery ETA in minutes."),
        min_spice: z.number().int().min(1).max(5).optional().describe("Minimum spice level (1-5)."),
        max_spice: z.number().int().min(1).max(5).optional().describe("Maximum spice level (1-5)."),
        max_calories: z.number().optional().describe("Maximum calories per dish (kcal)."),
        min_protein_g: z.number().optional().describe("Minimum protein per dish (grams)."),
        healthy_only: z.boolean().optional().describe("Only return dishes with health_score >= 75."),
        veg_only: z.boolean().optional().describe("Only return veg dishes."),
      },
      outputSchema: {
        restaurant: z.object({
          restaurant_id: z.string(),
          name: z.string(),
          city: z.string(),
          cuisine: z.string(),
          description: z.string(),
          security_note: z.string().optional(),
          rating: z.number(),
          open_hours: z.string(),
          is_open: z.boolean(),
          price_band: z.number(),
        }),
        dishes: z.array(
          dishOutputSchema.extend({
            restaurant_id: z.string(),
          })
        ),
        blocked_matches: z.array(
          z.object({
            dish_id: z.string(),
            name: z.string(),
            reason: z.string().optional(),
            code: z.string().optional(),
          })
        ),
        filtered_for_profile: z.object({
          diet: z.string(),
          allergens: z.array(z.string()),
        }),
      },
    },
    async (args) => {
      try {
        const result = await getMenu(user, args);
        return toolSuccess(result);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  // 3. add_to_cart
  server.registerTool(
    "add_to_cart",
    {
      title: "Add or Update Cart Item",
      description:
        "Add, update quantity, or remove a dish in the user's cart. Server-side guardrails block closed restaurants, allergen conflicts, and diet violations.",
      inputSchema: {
        dish_id: z.string().describe("Dish ID (e.g. D0001)."),
        quantity: z.number().int().min(0).max(50).optional().describe("Quantity (default 1; 0 removes item)."),
        mode: z.enum(["add", "set", "remove"]).optional().describe("add (default), set exact quantity, or remove."),
        replace_restaurant: z.boolean().optional().describe("Set true to clear existing cart if adding from a different restaurant."),
      },
      outputSchema: cartOutputSchema.shape,
    },
    async (args) => {
      try {
        const result = await addToCart(user, args);
        return toolSuccess(result);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  // 4. view_cart
  server.registerTool(
    "view_cart",
    {
      title: "View Cart",
      description: "Return the authenticated user's current cart items, subtotal, delivery fee, total, ETA, and budget flags.",
      inputSchema: {},
      outputSchema: cartOutputSchema.shape,
    },
    async () => {
      try {
        const result = await viewCart(user);
        return toolSuccess(result);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  // 5. preview_order
  server.registerTool(
    "preview_order",
    {
      title: "Preview Order",
      description:
        "Validate the cart against diet, allergen, and open-restaurant guardrails and generate a short-lived confirmation_id required by place_order.",
      inputSchema: {},
      outputSchema: {
        confirmation_id: z.string(),
        expires_at: z.string(),
        restaurant: z
          .object({
            restaurant_id: z.string(),
            name: z.string(),
            city: z.string(),
            is_open: z.boolean(),
          })
          .nullable(),
        items: cartOutputSchema.shape.items,
        subtotal: z.number(),
        delivery_fee: z.number(),
        total: z.number(),
        estimated_eta_minutes: z.number(),
        delivery_address: z.string(),
        requires_high_value_confirm: z.boolean(),
        within_budget: z.boolean(),
        user_budget: z.number(),
        warning: z.string().optional(),
      },
    },
    async () => {
      try {
        const result = await previewOrder(user);
        return toolSuccess(result);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  // 6. place_order
  server.registerTool(
    "place_order",
    {
      title: "Place Order",
      description:
        "Place an order using an unexpired confirmation_id from preview_order. Never succeeds without a valid confirmation_id; orders above ₹2,000 require high_value_confirmed=true.",
      inputSchema: {
        confirmation_id: z.string().describe("Confirmation ID returned by preview_order."),
        high_value_confirmed: z
          .boolean()
          .optional()
          .describe("Must be true when order total exceeds ₹2,000 after user re-confirms."),
      },
      outputSchema: orderOutputSchema.shape,
    },
    async (args) => {
      try {
        const result = await placeOrder(user, args);
        return toolSuccess(result);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  // 7. track_order
  server.registerTool(
    "track_order",
    {
      title: "Track Order",
      description:
        "Track the real-time status of an order (PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED). Defaults to the user's latest order if order_id is omitted.",
      inputSchema: {
        order_id: z.string().optional().describe("Order ID (e.g. ORD_...). Omit to track latest order."),
      },
      outputSchema: orderOutputSchema.shape,
    },
    async (args) => {
      try {
        const result = await trackOrder(user, args.order_id);
        return toolSuccess(result);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  // 8. cancel_order
  server.registerTool(
    "cancel_order",
    {
      title: "Cancel Order",
      description: "Cancel an active order owned by the authenticated user if it has not yet been dispatched for delivery.",
      inputSchema: {
        order_id: z.string().describe("Order ID to cancel."),
      },
      outputSchema: orderOutputSchema.shape,
    },
    async (args) => {
      try {
        const result = await cancelOrder(user, args.order_id);
        return toolSuccess(result);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  return server;
}

export function createMcpRouter(): Router {
  const router = Router();

  router.all("/mcp", async (req: Request, res: Response) => {
    if (!isAllowedMcpOrigin(req.get("origin") || null)) { res.status(403).json({ error: "FORBIDDEN_ORIGIN" }); return; }
    if (!expressRateLimit(res, "mcp-ip", expressClientKey(req), { count: 1200, window: 60_000 })) return;
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({
        jsonrpc: "2.0",
        error: { code: -32001, message: "Unauthorized: Bearer token required." },
        id: null,
      });
      return;
    }

    const user = await authenticateBearerToken(token);
    if (!user) {
      res.status(401).json({
        jsonrpc: "2.0",
        error: { code: -32001, message: "Unauthorized: Invalid or expired bearer token." },
        id: null,
      });
      return;
    }
    if (!expressRateLimit(res, "mcp", user.id, LIMITS.mcp)) return;

    // Allow generic HTTP clients (e.g. curl/fetch with Accept: */*) to hit Streamable HTTP POST
    if (req.method === "POST") {
      const accept = req.headers.accept ?? "";
      if (!accept || accept === "*/*") {
        req.headers.accept = "application/json, text/event-stream";
      }
    }

    // Stateless Streamable HTTP transport per request so any MCP client (Claude Desktop, Cursor,
    // MCP Inspector, automated tests) can call /mcp reliably across restarts without stale session state.
    const server = createTwiggyMcpServer(user);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    res.on("close", () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error("MCP request error:", err);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: {
            code: -32603,
            message: "Internal MCP server error",
          },
          id: null,
        });
      }
    }
  });

  return router;
}
