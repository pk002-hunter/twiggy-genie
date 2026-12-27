import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { CommerceError, trackOrder } from "@/server/commerce";
import { requireWebAuth, webErrorResponse } from "@/server/web-auth";

export const dynamic = "force-dynamic";

const reviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  text: z.string().trim().max(500).optional().default(""),
});

export async function PUT(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = reviewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "VALIDATION_ERROR",
        message: "Choose a rating from 1–5 and a review of 500 characters or fewer.",
      },
      { status: 400 }
    );
  }

  try {
    const { id } = await context.params;
    const order = await trackOrder(auth.user, id);
    if (order.status !== "DELIVERED") {
      throw new CommerceError("REVIEW_NOT_AVAILABLE", "Only delivered orders can be reviewed.", 409);
    }
    const reviewedAt = new Date();
    const updated = await prisma.order.updateMany({
      where: { id, userId: auth.user.id, status: "DELIVERED" },
      data: { reviewRating: parsed.data.rating, reviewText: parsed.data.text, reviewedAt },
    });
    if (!updated.count) {
      throw new CommerceError("REVIEW_NOT_AVAILABLE", "This order cannot be reviewed.", 409);
    }
    return NextResponse.json({
      review: {
        rating: parsed.data.rating,
        text: parsed.data.text,
        reviewed_at: reviewedAt.toISOString(),
      },
    });
  } catch (err) {
    return webErrorResponse(err);
  }
}
