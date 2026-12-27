import { Router, Response } from "express";
import { z } from "zod";
import { AuthenticatedRequest, requireAuth, authenticateBearerToken } from "./auth";
import { expressRateLimit } from "./security";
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
import { prisma } from "./db";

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
    message: "Internal server error",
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
        max_calories: q.max_calories ? Number(q.max_calories) : undefined,
        min_protein_g: q.min_protein_g ? Number(q.min_protein_g) : undefined,
        healthy_only: q.healthy_only === "true",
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
        max_calories: q.max_calories ? Number(q.max_calories) : undefined,
        min_protein_g: q.min_protein_g ? Number(q.min_protein_g) : undefined,
        healthy_only: q.healthy_only === "true",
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
    if (!expressRateLimit(res, "order-stream", req.user!.id, { count: 12, window: 60_000 })) return;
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

    const keepAlive = setInterval(async () => {
      try {
        if (!await authenticateBearerToken(req.bearerToken!)) { res.end(); return; }
        if (!res.writableEnded) res.write(": keepalive\n\n");
      } catch { res.end(); }
    }, 15000);
    const maxLife = setTimeout(() => res.end(), 90_000);

    res.on("close", () => {
      clearInterval(keepAlive);
      clearTimeout(maxLife);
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

  // Private order history: the ten latest orders and review fields, kept out of MCP tool outputs.
  router.get("/orders/history", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const orders = (await listOrders(req.user!)).slice(0, 10);
      const reviewRows = await prisma.order.findMany({
        where: { userId: req.user!.id, id: { in: orders.map((o) => o.order_id) } },
        select: { id: true, reviewRating: true, reviewText: true, reviewedAt: true },
      });
      const reviews = new Map(reviewRows.map((r) => [r.id, r]));
      res.json({ orders: orders.map((order) => {
        const review = reviews.get(order.order_id);
        return { ...order, review: review?.reviewRating != null ? {
          rating: review.reviewRating, text: review.reviewText ?? "", reviewed_at: review.reviewedAt?.toISOString() ?? null,
        } : null };
      }) });
    } catch (err) { handleError(res, err); }
  });

  const reviewSchema = z.object({
    rating: z.number().int().min(1).max(5),
    text: z.string().trim().max(500).optional().default(""),
  });

  router.put("/orders/:id/review", requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = reviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "VALIDATION_ERROR", message: "Choose a rating from 1–5 and a review of 500 characters or fewer." });
      return;
    }
    try {
      const orderId = String(req.params.id);
      // trackOrder verifies ownership and synchronizes the simulator status.
      const order = await trackOrder(req.user!, orderId);
      if (order.status !== "DELIVERED") {
        throw new CommerceError("REVIEW_NOT_AVAILABLE", "Only delivered orders can be reviewed.", 409);
      }
      const reviewedAt = new Date();
      const updated = await prisma.order.updateMany({
        where: { id: orderId, userId: req.user!.id, status: "DELIVERED" },
        data: { reviewRating: parsed.data.rating, reviewText: parsed.data.text, reviewedAt },
      });
      if (!updated.count) throw new CommerceError("REVIEW_NOT_AVAILABLE", "This order cannot be reviewed.", 409);
      res.json({ review: { rating: parsed.data.rating, text: parsed.data.text, reviewed_at: reviewedAt.toISOString() } });
    } catch (err) { handleError(res, err); }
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
