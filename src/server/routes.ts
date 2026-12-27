import { Router, Response } from "express";
import { z } from "zod";
import { AuthenticatedRequest, requireAuth } from "./auth";
import {
  addToCart,
  cancelOrder,
  clearCart,
  CommerceError,
  getMenu,
  getUserPreferenceSummary,
  listOrders,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
} from "./commerce";
import { orderEvents } from "./simulator";
import { getContextualSuggestions } from "../lib/context";

function handleError(res: Response, err: unknown) {
  if (err instanceof CommerceError) {
    res.status(err.status).json({
      error: err.code,
      message: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
    return;
  }
  console.error("API error:", err);
  res.status(500).json({
    error: "INTERNAL_ERROR",
    message: err instanceof Error ? err.message : "Internal server error",
  });
}

export function createCommerceRouter(): Router {
  const router = Router();

  router.get("/restaurants", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const q = req.query;
      const result = await searchRestaurants(req.user!, {
        city: typeof q.city === "string" ? q.city : undefined,
        cuisine: typeof q.cuisine === "string" ? q.cuisine : undefined,
        query: typeof q.query === "string" ? q.query : undefined,
        veg_only: q.veg_only === "true",
        max_price: q.max_price ? Number(q.max_price) : undefined,
        min_rating: q.min_rating ? Number(q.min_rating) : undefined,
        max_eta_minutes: q.max_eta_minutes ? Number(q.max_eta_minutes) : undefined,
        min_spice: q.min_spice ? Number(q.min_spice) : undefined,
        max_spice: q.max_spice ? Number(q.max_spice) : undefined,
        open_only: q.open_only === "true",
        limit: q.limit ? Number(q.limit) : undefined,
      });
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get("/restaurants/:id/menu", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const q = req.query;
      const result = await getMenu(req.user!, {
        restaurant_id: String(req.params.id),
        query: typeof q.query === "string" ? q.query : undefined,
        max_price: q.max_price ? Number(q.max_price) : undefined,
        max_eta_minutes: q.max_eta_minutes ? Number(q.max_eta_minutes) : undefined,
        min_spice: q.min_spice ? Number(q.min_spice) : undefined,
        max_spice: q.max_spice ? Number(q.max_spice) : undefined,
        veg_only: q.veg_only === "true",
      });
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get("/cart", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const cart = await viewCart(req.user!);
      res.json(cart);
    } catch (err) {
      handleError(res, err);
    }
  });

  const cartItemSchema = z.object({
    dish_id: z.string().min(1),
    quantity: z.number().int().min(0).max(50).optional(),
    mode: z.enum(["add", "set", "remove"]).optional(),
    replace_restaurant: z.boolean().optional(),
  });

  router.post("/cart/items", requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = cartItemSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
      return;
    }
    try {
      const cart = await addToCart(req.user!, parsed.data);
      res.json(cart);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.delete("/cart", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      await clearCart(req.user!.id);
      const cart = await viewCart(req.user!);
      res.json(cart);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post("/orders/preview", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const preview = await previewOrder(req.user!);
      res.json(preview);
    } catch (err) {
      handleError(res, err);
    }
  });

  const placeOrderSchema = z.object({
    confirmation_id: z.string().min(1),
    high_value_confirmed: z.boolean().optional(),
  });

  router.post("/orders", requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = placeOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
      return;
    }
    try {
      const order = await placeOrder(req.user!, parsed.data);
      res.status(201).json(order);
    } catch (err) {
      handleError(res, err);
    }
  });

  // Live SSE stream for G3 order tracking pushed in real-time
  router.get("/orders/stream", requireAuth, (req: AuthenticatedRequest, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const channel = `user:${req.user!.id}`;
    const sendEvent = (payload: unknown) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    sendEvent({ type: "connected", timestamp: new Date().toISOString() });
    orderEvents.on(channel, sendEvent);

    const keepAlive = setInterval(() => {
      res.write(": keepalive\n\n");
    }, 15000);

    req.on("close", () => {
      clearInterval(keepAlive);
      orderEvents.off(channel, sendEvent);
    });
  });

  router.get("/orders", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const orders = await listOrders(req.user!);
      res.json({ orders });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get("/orders/:id", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const order = await trackOrder(req.user!, String(req.params.id));
      res.json(order);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post("/orders/:id/cancel", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const order = await cancelOrder(req.user!, String(req.params.id));
      res.json(order);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get("/suggestions", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const city = typeof req.query.city === "string" ? req.query.city : req.user!.city;
      const context = getContextualSuggestions(city);
      const preferences = await getUserPreferenceSummary(req.user!.id);
      res.json({ context, preferences });
    } catch (err) {
      handleError(res, err);
    }
  });

  return router;
}
