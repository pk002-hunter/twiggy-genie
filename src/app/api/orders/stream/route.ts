import { listOrders } from "@/server/commerce";
import { orderEvents } from "@/server/simulator";
import { requireWebAuth } from "@/server/web-auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;

  const encoder = new TextEncoder();
  const lastStatuses = new Map<string, string>();
  let closed = false;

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

      req.signal.addEventListener("abort", () => {
        closed = true;
        clearInterval(pollTimer);
        clearInterval(keepAlive);
        orderEvents.off(channel, onEvent);
        try {
          controller.close();
        } catch {
          // already closed
        }
      });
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
