import { EventEmitter } from "node:events";
import { prisma } from "./db";

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

const STATUS_TIMELINE: Array<{ afterSeconds: number; status: OrderStatus }> = [
  { afterSeconds: 0, status: "PLACED" },
  { afterSeconds: 8, status: "ACCEPTED" },
  { afterSeconds: 18, status: "PREPARING" },
  { afterSeconds: 32, status: "OUT_FOR_DELIVERY" },
  { afterSeconds: 48, status: "DELIVERED" },
];

export const orderEvents = new EventEmitter();
orderEvents.setMaxListeners(100);

export function computeSimulatedStatus(placedAt: Date, currentStatus: string, now = new Date()): OrderStatus {
  if (currentStatus === "CANCELLED" || currentStatus === "DELIVERED") {
    return currentStatus as OrderStatus;
  }
  const elapsedSeconds = Math.max(0, (now.getTime() - placedAt.getTime()) / 1000);
  let target: OrderStatus = "PLACED";
  for (const step of STATUS_TIMELINE) {
    if (elapsedSeconds >= step.afterSeconds) {
      target = step.status;
    }
  }
  return target;
}

export async function syncOrderStatus(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { restaurant: true, items: true },
  });
  if (!order) return null;

  const nextStatus = computeSimulatedStatus(order.placedAt, order.status);
  if (nextStatus !== order.status) {
    const changed = await prisma.order.updateMany({
      where: { id: order.id, status: order.status },
      data: { status: nextStatus, statusUpdatedAt: new Date() },
    });
    const updated = await prisma.order.findUnique({ where: { id: orderId }, include: { restaurant: true, items: true } });
    if (!updated || !changed.count) return updated;
    orderEvents.emit(`user:${updated.userId}`, {
      type: "order_status",
      orderId: updated.id,
      status: updated.status,
      restaurantName: updated.restaurant.name,
      updatedAt: updated.statusUpdatedAt.toISOString(),
    });
    return updated;
  }
  return order;
}

let simulatorStarted = false;

export function startOrderSimulator() {
  if (simulatorStarted) return;
  simulatorStarted = true;

  const timer = setInterval(async () => {
    try {
      const activeOrders = await prisma.order.findMany({
        where: {
          status: {
            in: ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"],
          },
        },
        include: { restaurant: true },
      });

      const now = new Date();
      for (const order of activeOrders) {
        const nextStatus = computeSimulatedStatus(order.placedAt, order.status, now);
        if (nextStatus !== order.status) {
          const changed = await prisma.order.updateMany({
            where: { id: order.id, status: order.status },
            data: { status: nextStatus, statusUpdatedAt: now },
          });
          if (!changed.count) continue;
          orderEvents.emit(`user:${order.userId}`, {
            type: "order_status",
            orderId: order.id,
            status: nextStatus,
            restaurantName: order.restaurant.name,
            updatedAt: now.toISOString(),
          });
        }
      }
    } catch {
      // ignore transient polling errors on shutdown
    }
  }, 4000);

  if (typeof timer.unref === "function") {
    timer.unref();
  }
}
