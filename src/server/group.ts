import { prisma } from "./db";
import { Prisma } from "@prisma/client";
import { ensureSeeded } from "./seed";
import { AuthenticatedUser, CommerceError } from "./commerce";
import {
  checkDishSafety,
  HIGH_VALUE_THRESHOLD_INR,
  normalizeDiet,
  parseAllergens,
  sanitizeRestaurantDescription,
} from "../lib/guardrails";
import { estimateDeliveryEta } from "../lib/geo";
import { estimateDishNutrition, sumCartNutrition } from "../lib/nutrition";
import { generateShortId } from "../lib/auth-crypto";
import { orderEvents } from "./simulator";

export async function createGroupOrder(
  user: AuthenticatedUser,
  params: { restaurant_id: string; title?: string }
) {
  await ensureSeeded();
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: params.restaurant_id },
  });
  if (!restaurant) {
    throw new CommerceError("RESTAURANT_NOT_FOUND", `Restaurant ${params.restaurant_id} not found.`, 404);
  }
  if (!restaurant.isOpen) {
    throw new CommerceError(
      "RESTAURANT_CLOSED",
      `${restaurant.name} is currently closed and cannot host a group order.`,
      400
    );
  }

  const code = generateShortId("GRP");
  const group = await prisma.groupOrder.create({
    data: {
      code,
      hostUserId: user.id,
      restaurantId: restaurant.id,
      title: params.title?.trim() || `${user.name.split(" ")[0]}'s Group Order`,
      status: "OPEN",
    },
  });

  return getGroupOrder(group.code, user.id);
}

export async function listUserGroupOrders(userId: string) {
  await ensureSeeded();
  const groups = await prisma.groupOrder.findMany({
    where: { hostUserId: userId },
    orderBy: { createdAt: "desc" },
    take: 10,
    include: { restaurant: true, items: { include: { dish: true } } },
  });

  return groups.map((g) => ({
    code: g.code,
    title: g.title,
    status: g.status,
    placed_order_id: g.placedOrderId,
    restaurant_id: g.restaurantId,
    restaurant_name: g.restaurant.name,
    city: g.restaurant.city,
    item_count: g.items.reduce((a, b) => a + b.quantity, 0),
    subtotal: g.items.reduce((a, b) => a + b.dish.price * b.quantity, 0),
    created_at: g.createdAt.toISOString(),
  }));
}

export async function getGroupOrder(code: string, viewerId?: string) {
  await ensureSeeded();
  const group = await prisma.groupOrder.findUnique({
    where: { code: code.trim() },
    include: {
      hostUser: true,
      restaurant: { include: { dishes: true } },
      items: { include: { dish: true }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!group) {
    throw new CommerceError("GROUP_NOT_FOUND", `Group order ${code} not found.`, 404);
  }
  const isHost = viewerId === group.hostUserId;

  const { sanitized } = sanitizeRestaurantDescription(group.restaurant.description);

  const items = group.items.map((item) => {
    const nutrition = estimateDishNutrition({
      name: item.dish.name,
      vegType: item.dish.vegType,
      spiceLevel: item.dish.spiceLevel,
    });
    return {
      id: item.id,
      participant_name: item.participantName,
      participant_diet: item.participantDiet,
      participant_allergens: isHost ? parseAllergens(item.participantAllergens) : [],
      dish_id: item.dishId,
      dish_name: item.dish.name,
      veg_type: item.dish.vegType,
      jain_friendly: item.dish.jainFriendly,
      unit_price: item.dish.price,
      quantity: item.quantity,
      line_total: item.dish.price * item.quantity,
      nutrition,
    };
  });

  const subtotal = items.reduce((a, i) => a + i.line_total, 0);
  const deliveryFee = subtotal === 0 ? 0 : subtotal >= 499 ? 0 : 25;
  const total = subtotal + deliveryFee;

  // Per-participant cost & nutrition split
  const participantMap = new Map<
    string,
    {
      participant_name: string;
      diet: string;
      allergens: string[];
      subtotal: number;
      items_count: number;
    }
  >();

  for (const item of items) {
    const key = item.participant_name.toLowerCase();
    const cur = participantMap.get(key) ?? {
      participant_name: item.participant_name,
      diet: item.participant_diet,
      allergens: item.participant_allergens,
      subtotal: 0,
      items_count: 0,
    };
    cur.subtotal += item.line_total;
    cur.items_count += item.quantity;
    participantMap.set(key, cur);
  }

  const participantCount = Math.max(1, participantMap.size);
  const feePerPerson = deliveryFee > 0 ? Math.round((deliveryFee / participantCount) * 100) / 100 : 0;

  const splits = [...participantMap.values()].map((p) => ({
    ...p,
    delivery_share: feePerPerson,
    total_owed: Math.round((p.subtotal + feePerPerson) * 100) / 100,
  }));

  const maxPrep =
    group.items.length > 0
      ? Math.max(...group.items.map((i) => i.dish.prepMinutes))
      : Math.min(...group.restaurant.dishes.map((d) => d.prepMinutes));
  const eta = estimateDeliveryEta(
    maxPrep,
    group.hostUser.lat,
    group.hostUser.lng,
    group.restaurant.lat,
    group.restaurant.lng
  );

  const menu = group.restaurant.dishes
    .map((d) => ({
      dish_id: d.id,
      name: d.name,
      veg_type: d.vegType,
      jain_friendly: d.jainFriendly,
      spice_level: d.spiceLevel,
      allergens: parseAllergens(d.allergens),
      price: d.price,
      prep_minutes: d.prepMinutes,
      rating: d.rating,
      nutrition: estimateDishNutrition({
        name: d.name,
        vegType: d.vegType,
        spiceLevel: d.spiceLevel,
      }),
    }))
    .sort((a, b) => b.rating - a.rating || a.price - b.price);

  return {
    code: group.code,
    title: group.title,
    status: group.status,
    placed_order_id: group.placedOrderId,
    host_name: group.hostUser.name,
    delivery_address: isHost ? group.hostUser.address : "Host's delivery address (private)",
    is_host: isHost,
    restaurant: {
      restaurant_id: group.restaurant.id,
      name: group.restaurant.name,
      city: group.restaurant.city,
      cuisine: group.restaurant.cuisine,
      description: sanitized,
      is_open: group.restaurant.isOpen,
      rating: group.restaurant.rating,
    },
    items,
    splits,
    subtotal,
    delivery_fee: deliveryFee,
    total,
    estimated_eta_minutes: eta.etaMinutes,
    requires_high_value_confirm: total > HIGH_VALUE_THRESHOLD_INR,
    nutrition_totals: sumCartNutrition(items),
    menu,
  };
}

export async function updateGroupItem(
  code: string,
  params: {
    participant_name: string;
    diet?: string;
    allergens?: string[];
    dish_id: string;
    quantity?: number;
    action?: "add" | "remove";
  },
  viewerId?: string
) {
  await ensureSeeded();
  await prisma.$transaction(async tx => {
  const group = await tx.groupOrder.findUnique({
    where: { code: code.trim() },
    include: { restaurant: true },
  });
  if (!group) {
    throw new CommerceError("GROUP_NOT_FOUND", `Group order ${code} not found.`, 404);
  }
  if (group.status !== "OPEN") {
    throw new CommerceError("GROUP_CLOSED", `This group order is already ${group.status}.`, 400);
  }
  if (!group.restaurant.isOpen) {
    throw new CommerceError(
      "RESTAURANT_CLOSED",
      `${group.restaurant.name} is currently closed.`,
      400
    );
  }

  const pName = params.participant_name.trim();
  if (!pName) {
    throw new CommerceError("INVALID_PARTICIPANT", "Participant name is required.", 400);
  }

  if (params.action === "remove") {
    await tx.groupOrderItem.deleteMany({
      where: {
        groupOrderId: group.id,
        participantName: pName,
        dishId: params.dish_id,
      },
    });
    return;
  }

  const dish = await tx.dish.findUnique({ where: { id: params.dish_id } });
  if (!dish || dish.restaurantId !== group.restaurantId) {
    throw new CommerceError(
      "DISH_NOT_IN_RESTAURANT",
      `Dish ${params.dish_id} does not belong to ${group.restaurant.name}.`,
      400
    );
  }

  const diet = normalizeDiet(params.diet);
  const allergens = parseAllergens(params.allergens ?? []);
  const safety = checkDishSafety(
    {
      id: dish.id,
      name: dish.name,
      vegType: dish.vegType,
      jainFriendly: dish.jainFriendly,
      allergens: parseAllergens(dish.allergens),
    },
    { diet, allergens }
  );
  if (!safety.allowed) {
    throw new CommerceError(
      safety.code ?? "GUARDRAIL_VIOLATION",
      `Blocked for ${pName}: ${safety.reason}`,
      400
    );
  }

  const qty = params.quantity ?? 1;
  if (!Number.isInteger(qty) || qty < 1 || qty > 20) throw new CommerceError("INVALID_QUANTITY", "Quantity must be between 1 and 20.", 400);
  const existing = await tx.groupOrderItem.findFirst({
    where: { groupOrderId: group.id, participantName: pName, dishId: dish.id },
  });

  if (existing) {
    if (existing.quantity + qty > 50) throw new CommerceError("CART_LIMIT", "Maximum 50 units per participant dish.", 400);
    await tx.groupOrderItem.update({
      where: { id: existing.id },
      data: {
        quantity: existing.quantity + qty,
        participantDiet: diet,
        participantAllergens: JSON.stringify(allergens),
      },
    });
  } else {
    if (await tx.groupOrderItem.count({ where: { groupOrderId: group.id } }) >= 100) throw new CommerceError("CART_LIMIT", "Maximum 100 entries per group.", 400);
    await tx.groupOrderItem.create({
      data: {
        groupOrderId: group.id,
        participantName: pName,
        participantDiet: diet,
        participantAllergens: JSON.stringify(allergens),
        dishId: dish.id,
        quantity: qty,
      },
    });
  }

  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  return getGroupOrder(code, viewerId);
}

export async function checkoutGroupOrder(
  hostUser: AuthenticatedUser,
  code: string,
  params: { high_value_confirmed?: boolean; expected_total?: number }
) {
  await ensureSeeded();
  const result = await prisma.$transaction(async (tx) => {
  const group = await tx.groupOrder.findUnique({
    where: { code: code.trim() },
    include: { restaurant: true, items: { include: { dish: true } } },
  });
  if (!group) {
    throw new CommerceError("GROUP_NOT_FOUND", `Group order ${code} not found.`, 404);
  }
  if (group.hostUserId !== hostUser.id) {
    throw new CommerceError("FORBIDDEN", "Only the group host can place the final order.", 403);
  }
  if (group.status !== "OPEN") {
    throw new CommerceError("GROUP_CLOSED", `Group order is already ${group.status}.`, 400);
  }
  if (!group.restaurant.isOpen) {
    throw new CommerceError("RESTAURANT_CLOSED", `${group.restaurant.name} is currently closed.`, 400);
  }
  if (group.items.length === 0) {
    throw new CommerceError("EMPTY_GROUP", "Add at least one item before checking out.", 400);
  }

  // Re-validate every participant's items against their declared diet & allergens
  for (const item of group.items) {
    const safety = checkDishSafety(
      {
        id: item.dish.id,
        name: item.dish.name,
        vegType: item.dish.vegType,
        jainFriendly: item.dish.jainFriendly,
        allergens: parseAllergens(item.dish.allergens),
      },
      {
        diet: normalizeDiet(item.participantDiet),
        allergens: parseAllergens(item.participantAllergens),
      }
    );
    if (!safety.allowed) {
      throw new CommerceError(
        safety.code ?? "GUARDRAIL_VIOLATION",
        `Safety guardrail blocked ${item.participantName}'s item: ${safety.reason}`,
        400
      );
    }
  }

  const subtotal = group.items.reduce((a, i) => a + i.dish.price * i.quantity, 0);
  const deliveryFee = subtotal >= 499 ? 0 : 25;
  const total = subtotal + deliveryFee;
  if (params.expected_total !== undefined && params.expected_total !== total) throw new CommerceError("CART_MODIFIED", "Group total changed. Review the updated group before checking out.", 409);

  if (total > HIGH_VALUE_THRESHOLD_INR && !params.high_value_confirmed) {
    throw new CommerceError(
      "HIGH_VALUE_CONFIRMATION_REQUIRED",
      `Group total ₹${total} exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Host must pass high_value_confirmed=true.`,
      400
    );
  }

  const maxPrep = Math.max(...group.items.map((i) => i.dish.prepMinutes));
  const eta = estimateDeliveryEta(
    maxPrep,
    hostUser.lat,
    hostUser.lng,
    group.restaurant.lat,
    group.restaurant.lng
  );

  const orderId = generateShortId("ORD");
  const confId = generateShortId("CONF_GRP");
  const now = new Date();

    const claimed = await tx.groupOrder.updateMany({ where: { id: group.id, hostUserId: hostUser.id, status: "OPEN" }, data: { status: "PLACED" } });
    if (!claimed.count) throw new CommerceError("GROUP_CLOSED", "Group already checked out.", 409);
    // The order ID is assigned after the order is created (the relation may have a foreign key).
    await tx.order.create({
      data: {
        id: orderId,
        userId: hostUser.id,
        restaurantId: group.restaurantId,
        confirmationId: confId,
        status: "PLACED",
        subtotal,
        deliveryFee,
        total,
        deliveryAddress: hostUser.address,
        estimatedEtaMinutes: eta.etaMinutes,
        placedAt: now,
        statusUpdatedAt: now,
        items: {
          create: group.items.map((i) => ({
            dishId: i.dishId,
            dishName: `${i.dish.name} (${i.participantName})`,
            quantity: i.quantity,
            unitPrice: i.dish.price,
          })),
        },
      },
    });

    await tx.groupOrder.update({ where: { id: group.id }, data: { placedOrderId: orderId } });
    return { group, orderId, now, total, eta };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(err => {
    if (err instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034", "P2028"].includes(err.code)) throw new CommerceError("CHECKOUT_CONFLICT", "Group changed or checkout is already processing.", 409);
    throw err;
  });
  const { group, orderId, now, total, eta } = result;
  orderEvents.emit(`user:${hostUser.id}`, {
    type: "order_status",
    orderId,
    status: "PLACED",
    restaurantName: group.restaurant.name,
    updatedAt: now.toISOString(),
  });

  return {
    order_id: orderId,
    group_code: group.code,
    status: "PLACED",
    total,
    estimated_eta_minutes: eta.etaMinutes,
  };
}
