import { listOrders } from "@/server/commerce";
import { orderEvents } from "@/server/simulator";
import { requireWebAuth } from "@/server/web-auth";
import { authenticateBearerToken } from "@/server/auth";
import { webRateLimit } from "@/server/security";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;
  const limited = webRateLimit("order-stream", auth.user.id, { count: 12, window: 60_000 });
  if (limited) return limited;

  const encoder = new TextEncoder();
  const lastStatuses = new Map<string, string>();
  let closed = false;
  let cleanup = () => { closed = true; };

  const stream = new ReadableStream({
    async start(controller) {
      const send = (payload: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          closed = true;
        }
      };

      send({ type: "connected", timestamp: new Date().toISOString() });

      // Seed baseline order statuses so serverless catch-up polling detects transitions too
      try {
        const initial = await listOrders(auth.user);
        for (const o of initial) {
          lastStatuses.set(o.order_id, o.status);
        }
      } catch {
        // ignore initial fetch errors
      }
      if (closed || req.signal.aborted) { try { controller.close(); } catch {} return; }

      const channel = `user:${auth.user.id}`;
      const onEvent = (payload: unknown) => {
        const p = payload as { orderId?: string; status?: string };
        if (p?.orderId && p?.status) {
          lastStatuses.set(p.orderId, p.status);
        }
        send(payload);
      };
      orderEvents.on(channel, onEvent);

      // Periodic catch-up poll works cleanly even in Vercel serverless invocations
      const pollTimer = setInterval(async () => {
        if (closed) return;
        try {
          if (!await authenticateBearerToken(auth.token)) { cleanup(); return; }
          const orders = await listOrders(auth.user);
          for (const o of orders) {
            const prev = lastStatuses.get(o.order_id);
            if (prev && prev !== o.status) {
              lastStatuses.set(o.order_id, o.status);
              send({
                type: "order_status",
                orderId: o.order_id,
                status: o.status,
                restaurantName: o.restaurant.name,
                updatedAt: o.status_updated_at,
              });
            } else if (!prev) {
              lastStatuses.set(o.order_id, o.status);
            }
          }
        } catch {
          // ignore transient poll failures
        }
      }, 3500);

      const keepAlive = setInterval(() => {
        if (!closed) {
          try {
            controller.enqueue(encoder.encode(": keepalive\n\n"));
          } catch {
            closed = true;
          }
        }
      }, 15000);

      const maxLife = setTimeout(() => cleanup(), 90_000);
      cleanup = () => {
        closed = true;
        clearInterval(pollTimer);
        clearInterval(keepAlive);
        clearTimeout(maxLife);
        orderEvents.off(channel, onEvent);
        req.signal.removeEventListener("abort", cleanup);
        try {
          controller.close();
        } catch {
          // already closed
        }
      };
      req.signal.addEventListener("abort", cleanup, { once: true });
    },
    cancel() { cleanup(); },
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
