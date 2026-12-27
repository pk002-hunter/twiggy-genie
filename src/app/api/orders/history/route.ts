import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { listOrders } from "@/server/commerce";
import { requireWebAuth, webErrorResponse } from "@/server/web-auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;

  try {
    const orders = (await listOrders(auth.user)).slice(0, 10);
    const reviewRows = await prisma.order.findMany({
      where: { userId: auth.user.id, id: { in: orders.map((o) => o.order_id) } },
      select: { id: true, reviewRating: true, reviewText: true, reviewedAt: true },
    });
    const reviews = new Map(reviewRows.map((r) => [r.id, r]));
    return NextResponse.json({
      orders: orders.map((order) => {
        const review = reviews.get(order.order_id);
        return {
          ...order,
          review:
            review?.reviewRating != null
              ? {
                  rating: review.reviewRating,
                  text: review.reviewText ?? "",
                  reviewed_at: review.reviewedAt?.toISOString() ?? null,
                }
              : null,
        };
      }),
    });
  } catch (err) {
    return webErrorResponse(err);
  }
}
