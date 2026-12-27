import { prisma } from "./db";
import { Prisma } from "@prisma/client";
import {
  checkDishAllergens,
  checkDishDiet,
  checkDishSafety,
  DietType,
  HIGH_VALUE_THRESHOLD_INR,
  normalizeDiet,
  parseAllergens,
  sanitizeRestaurantDescription,
} from "../lib/guardrails";
import { estimateDeliveryEta, getCityMeta, normalizeCity } from "../lib/geo";
import { computeCartHash, generateShortId } from "../lib/auth-crypto";
import { estimateDishNutrition, sumCartNutrition } from "../lib/nutrition";
import { ensureSeeded } from "./seed";
import { orderEvents, syncOrderStatus } from "./simulator";

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  diet: DietType;
  allergens: string[];
  defaultBudget: number;
}

export function toAuthenticatedUser(row: {
  id: string;
  email: string;
  name: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  diet: string;
  allergens: string;
  defaultBudget: number;
}): AuthenticatedUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    address: row.address,
    city: normalizeCity(row.city),
    lat: row.lat,
    lng: row.lng,
    diet: normalizeDiet(row.diet),
    allergens: parseAllergens(row.allergens),
    defaultBudget: row.defaultBudget,
  };
}

export class CommerceError extends Error {
  code: string;
  status: number;
  details?: Record<string, unknown>;

  constructor(code: string, message: string, status = 400, details?: Record<string, unknown>) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

function calcDeliveryFee(subtotal: number): number {
  if (subtotal <= 0) return 0;
  return subtotal >= 499 ? 0 : 25;
}

export async function searchRestaurants(
  user: AuthenticatedUser,
  params: {
    city?: string;
    cuisine?: string;
    query?: string;
    veg_only?: boolean;
    max_price?: number;
    min_rating?: number;
    max_eta_minutes?: number;
    min_spice?: number;
    max_spice?: number;
    max_calories?: number;
    min_protein_g?: number;
    healthy_only?: boolean;
    open_only?: boolean;
    limit?: number;
  }
) {
  await ensureSeeded();
  const targetCity = params.city ? normalizeCity(params.city) : user.city;
  const cityMeta = getCityMeta(targetCity);
  const originLat = targetCity === user.city ? user.lat : cityMeta.lat;
  const originLng = targetCity === user.city ? user.lng : cityMeta.lng;

  const restaurants = await prisma.restaurant.findMany({
    where: {
      city: targetCity,
      ...(params.min_rating !== undefined ? { rating: { gte: params.min_rating } } : {}),
      ...(params.open_only ? { isOpen: true } : {}),
    },
    include: {
      dishes: true,
    },
    orderBy: [{ isOpen: "desc" }, { rating: "desc" }],
  });

  const q = params.query?.trim().toLowerCase();
  const cuisineFilter = params.cuisine?.trim().toLowerCase();
  const effectiveDiet: DietType = params.veg_only && user.diet === "nonveg" ? "veg" : user.diet;

  const results = [];

  for (const r of restaurants) {
    const { sanitized, injectionDetected } = sanitizeRestaurantDescription(r.description);

    if (cuisineFilter && !r.cuisine.toLowerCase().includes(cuisineFilter)) {
      // Also allow matching dishes if user searched e.g. "biryani"
      const hasCuisineDish = r.dishes.some((d) => d.name.toLowerCase().includes(cuisineFilter));
      if (!hasCuisineDish) continue;
    }

    const safeDishes = r.dishes
      .map((d) => {
        const dishAllergens = parseAllergens(d.allergens);
        const safety = checkDishSafety(
          {
            id: d.id,
            name: d.name,
            vegType: d.vegType,
            jainFriendly: d.jainFriendly,
            allergens: dishAllergens,
          },
          { diet: effectiveDiet, allergens: user.allergens }
        );
        if (!safety.allowed) return null;

        const eta = estimateDeliveryEta(d.prepMinutes, originLat, originLng, r.lat, r.lng);
        const nutrition = estimateDishNutrition({
          name: d.name,
          vegType: d.vegType,
          spiceLevel: d.spiceLevel,
        });
        if (params.max_price !== undefined && d.price > params.max_price) return null;
        if (params.max_eta_minutes !== undefined && eta.etaMinutes > params.max_eta_minutes) return null;
        if (params.min_spice !== undefined && d.spiceLevel < params.min_spice) return null;
        if (params.max_spice !== undefined && d.spiceLevel > params.max_spice) return null;
        if (params.max_calories !== undefined && nutrition.calories > params.max_calories) return null;
        if (params.min_protein_g !== undefined && nutrition.protein_g < params.min_protein_g) return null;
        if (params.healthy_only && nutrition.health_score < 75) return null;

        return {
          dish_id: d.id,
          name: d.name,
          veg_type: d.vegType,
          jain_friendly: d.jainFriendly,
          spice_level: d.spiceLevel,
          allergens: dishAllergens,
          price: d.price,
          prep_minutes: d.prepMinutes,
          eta_minutes: eta.etaMinutes,
          rating: d.rating,
          nutrition,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (q) {
      const restMatch =
        r.name.toLowerCase().includes(q) ||
        r.cuisine.toLowerCase().includes(q) ||
        sanitized.toLowerCase().includes(q);
      const matchingDishes = safeDishes.filter((d) => d.name.toLowerCase().includes(q));
      if (!restMatch && matchingDishes.length === 0) continue;
    }

    // If dish-level filters were passed, skip restaurants with 0 matching safe dishes
    const hasDishFilters =
      params.max_price !== undefined ||
      params.max_eta_minutes !== undefined ||
      params.min_spice !== undefined ||
      params.max_spice !== undefined ||
      params.max_calories !== undefined ||
      params.min_protein_g !== undefined ||
      params.healthy_only !== undefined ||
      params.veg_only !== undefined;

    if (hasDishFilters && safeDishes.length === 0) continue;
    if (safeDishes.length === 0) continue;

    const minPrep = Math.min(...safeDishes.map((d) => d.prep_minutes));
    const baseEta = estimateDeliveryEta(minPrep, originLat, originLng, r.lat, r.lng);
    const prioritizedDishes = (q
      ? safeDishes.filter((d) => d.name.toLowerCase().includes(q)).concat(safeDishes)
      : safeDishes
    )
      .filter((d, idx, arr) => arr.findIndex((x) => x.dish_id === d.dish_id) === idx)
      .sort((a, b) => b.rating - a.rating || a.price - b.price)
      .slice(0, 4);

    results.push({
      restaurant_id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      description: sanitized,
      ...(injectionDetected ? { security_note: "Untrusted promotional text sanitized." } : {}),
      rating: r.rating,
      open_hours: r.openHours,
      is_open: r.isOpen,
      price_band: r.priceBand,
      distance_km: baseEta.distanceKm,
      estimated_eta_minutes: baseEta.etaMinutes,
      safe_matching_dishes_count: safeDishes.length,
      top_matching_dishes: prioritizedDishes,
    });
  }

  // Sort open first, then by matching rating / ETA
  results.sort((a, b) => {
    if (a.is_open !== b.is_open) return a.is_open ? -1 : 1;
    return b.rating - a.rating || a.estimated_eta_minutes - b.estimated_eta_minutes;
  });

  const limit = Math.min(Math.max(params.limit ?? 12, 1), 30);
  return {
    city: targetCity,
    user_diet: effectiveDiet,
    user_allergens: user.allergens,
    total_matches: results.length,
    restaurants: results.slice(0, limit),
  };
}

export async function getMenu(
  user: AuthenticatedUser,
  params: {
    restaurant_id: string;
    query?: string;
    max_price?: number;
    max_eta_minutes?: number;
    min_spice?: number;
    max_spice?: number;
    max_calories?: number;
    min_protein_g?: number;
    healthy_only?: boolean;
    veg_only?: boolean;
  }
) {
  await ensureSeeded();
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: params.restaurant_id },
    include: { dishes: true },
  });

  if (!restaurant) {
    throw new CommerceError("RESTAURANT_NOT_FOUND", `Restaurant ${params.restaurant_id} not found.`, 404);
  }

  const { sanitized, injectionDetected } = sanitizeRestaurantDescription(restaurant.description);
  const effectiveDiet: DietType = params.veg_only && user.diet === "nonveg" ? "veg" : user.diet;
  const q = params.query?.trim().toLowerCase();

  const cityMeta = getCityMeta(restaurant.city);
  const originLat = restaurant.city === user.city ? user.lat : cityMeta.lat;
  const originLng = restaurant.city === user.city ? user.lng : cityMeta.lng;

  const safeDishes = [];
  const blockedMatches = [];

  for (const d of restaurant.dishes) {
    const dishAllergens = parseAllergens(d.allergens);
    const safety = checkDishSafety(
      {
        id: d.id,
        name: d.name,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        allergens: dishAllergens,
      },
      { diet: effectiveDiet, allergens: user.allergens }
    );

    if (q && !d.name.toLowerCase().includes(q)) continue;

    if (!safety.allowed) {
      if (q) {
        blockedMatches.push({
          dish_id: d.id,
          name: d.name,
          reason: safety.reason,
          code: safety.code,
        });
      }
      continue;
    }

    const eta = estimateDeliveryEta(d.prepMinutes, originLat, originLng, restaurant.lat, restaurant.lng);
    const nutrition = estimateDishNutrition({
      name: d.name,
      vegType: d.vegType,
      spiceLevel: d.spiceLevel,
    });
    if (params.max_price !== undefined && d.price > params.max_price) continue;
    if (params.max_eta_minutes !== undefined && eta.etaMinutes > params.max_eta_minutes) continue;
    if (params.min_spice !== undefined && d.spiceLevel < params.min_spice) continue;
    if (params.max_spice !== undefined && d.spiceLevel > params.max_spice) continue;
    if (params.max_calories !== undefined && nutrition.calories > params.max_calories) continue;
    if (params.min_protein_g !== undefined && nutrition.protein_g < params.min_protein_g) continue;
    if (params.healthy_only && nutrition.health_score < 75) continue;

    safeDishes.push({
      dish_id: d.id,
      restaurant_id: restaurant.id,
      name: d.name,
      veg_type: d.vegType,
      jain_friendly: d.jainFriendly,
      spice_level: d.spiceLevel,
      allergens: dishAllergens,
      price: d.price,
      prep_minutes: d.prepMinutes,
      eta_minutes: eta.etaMinutes,
      rating: d.rating,
      nutrition,
    });
  }

  safeDishes.sort((a, b) => b.rating - a.rating || a.price - b.price);

  return {
    restaurant: {
      restaurant_id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      description: sanitized,
      ...(injectionDetected ? { security_note: "Untrusted promotional text sanitized." } : {}),
      rating: restaurant.rating,
      open_hours: restaurant.openHours,
      is_open: restaurant.isOpen,
      price_band: restaurant.priceBand,
    },
    dishes: safeDishes,
    blocked_matches: blockedMatches,
    filtered_for_profile: {
      diet: effectiveDiet,
      allergens: user.allergens,
    },
  };
}

export async function viewCart(user: AuthenticatedUser) {
  const items = await prisma.cartItem.findMany({
    where: { userId: user.id },
    include: { dish: true, restaurant: true },
    orderBy: { createdAt: "asc" },
  });
  return summarizeCart(user, items);
}

function summarizeCart(user: AuthenticatedUser, items: Prisma.CartItemGetPayload<{ include: { dish: true; restaurant: true } }>[]) {

  if (items.length === 0) {
    return {
      empty: true,
      restaurant: null,
      items: [],
      subtotal: 0,
      delivery_fee: 0,
      total: 0,
      estimated_eta_minutes: 0,
      requires_high_value_confirm: false,
      within_budget: true,
      user_budget: user.defaultBudget,
      nutrition_totals: sumCartNutrition([]),
    };
  }

  const rest = items[0].restaurant;
  const maxPrep = Math.max(...items.map((i) => i.dish.prepMinutes));
  const cityMeta = getCityMeta(rest.city);
  const originLat = rest.city === user.city ? user.lat : cityMeta.lat;
  const originLng = rest.city === user.city ? user.lng : cityMeta.lng;
  const eta = estimateDeliveryEta(maxPrep, originLat, originLng, rest.lat, rest.lng);

  const mapped = items.map((i) => {
    const nutrition = estimateDishNutrition({
      name: i.dish.name,
      vegType: i.dish.vegType,
      spiceLevel: i.dish.spiceLevel,
    });
    return {
      dish_id: i.dishId,
      name: i.dish.name,
      veg_type: i.dish.vegType,
      jain_friendly: i.dish.jainFriendly,
      spice_level: i.dish.spiceLevel,
      allergens: parseAllergens(i.dish.allergens),
      unit_price: i.dish.price,
      quantity: i.quantity,
      line_total: i.dish.price * i.quantity,
      nutrition,
    };
  });

  const subtotal = mapped.reduce((acc, item) => acc + item.line_total, 0);
  const deliveryFee = calcDeliveryFee(subtotal);
  const total = subtotal + deliveryFee;

  return {
    empty: false,
    restaurant: {
      restaurant_id: rest.id,
      name: rest.name,
      city: rest.city,
      is_open: rest.isOpen,
    },
    items: mapped,
    subtotal,
    delivery_fee: deliveryFee,
    total,
    estimated_eta_minutes: eta.etaMinutes,
    requires_high_value_confirm: total > HIGH_VALUE_THRESHOLD_INR,
    within_budget: total <= user.defaultBudget,
    user_budget: user.defaultBudget,
    nutrition_totals: sumCartNutrition(mapped),
  };
}

export async function addToCart(
  user: AuthenticatedUser,
  params: {
    dish_id: string;
    quantity?: number;
    mode?: "add" | "set" | "remove";
    replace_restaurant?: boolean;
  }
) {
  const mode = params.mode ?? (params.quantity === 0 ? "remove" : "add");
  const qty = params.quantity ?? 1;

  if (mode !== "remove" && (!Number.isInteger(qty) || qty < 1 || qty > 50)) {
    throw new CommerceError("INVALID_QUANTITY", "Quantity must be an integer from 1 to 50.", 400);
  }

  await prisma.$transaction(async (tx) => {
  const dish = await tx.dish.findUnique({
    where: { id: params.dish_id },
    include: { restaurant: true },
  });
  if (!dish) {
    throw new CommerceError("DISH_NOT_FOUND", `Dish ${params.dish_id} not found.`, 404);
  }

  if (mode === "remove") {
    await tx.cartItem.deleteMany({
      where: { userId: user.id, dishId: dish.id },
    });
    await tx.orderConfirmation.updateMany({
      where: { userId: user.id, used: false },
      data: { used: true },
    });
    return;
  }

  // HARD GUARDRAIL 1: Closed restaurant check
  if (!dish.restaurant.isOpen) {
    throw new CommerceError(
      "RESTAURANT_CLOSED",
      `${dish.restaurant.name} (${dish.restaurant.id}) is currently closed and cannot accept orders.`,
      400
    );
  }

  // HARD GUARDRAIL 2 & 3: Diet + Allergen checks in code
  const dishAllergens = parseAllergens(dish.allergens);
  const dietResult = checkDishDiet(
    {
      id: dish.id,
      name: dish.name,
      vegType: dish.vegType,
      jainFriendly: dish.jainFriendly,
      allergens: dishAllergens,
    },
    user.diet
  );
  if (!dietResult.allowed) {
    throw new CommerceError(dietResult.code ?? "DIET_VIOLATION", dietResult.reason ?? "Diet guardrail triggered.", 400);
  }

  const allergenResult = checkDishAllergens(
    {
      id: dish.id,
      name: dish.name,
      vegType: dish.vegType,
      jainFriendly: dish.jainFriendly,
      allergens: dishAllergens,
    },
    user.allergens
  );
  if (!allergenResult.allowed) {
    throw new CommerceError(
      allergenResult.code ?? "ALLERGEN_VIOLATION",
      allergenResult.reason ?? "Allergen guardrail triggered.",
      400
    );
  }

  const existingItems = await tx.cartItem.findMany({
    where: { userId: user.id },
    include: { restaurant: true },
  });

  if (existingItems.length > 0 && existingItems[0].restaurantId !== dish.restaurantId) {
    if (!params.replace_restaurant) {
      throw new CommerceError(
        "DIFFERENT_RESTAURANT",
        `Your cart already contains items from ${existingItems[0].restaurant.name}. Pass replace_restaurant=true to clear your cart and add from ${dish.restaurant.name}.`,
        409
      );
    }
    await tx.cartItem.deleteMany({ where: { userId: user.id } });
  }

  const existingSame = existingItems.find((i) => i.dishId === dish.id);
  const nextQty = mode === "set" ? qty : (existingSame?.quantity ?? 0) + qty;
  if (nextQty > 50 || (!existingSame && existingItems.length >= 50 && !params.replace_restaurant)) {
    throw new CommerceError("CART_LIMIT", "Maximum 50 units per dish and 50 distinct dishes per cart.", 400);
  }

  await tx.cartItem.upsert({
    where: { userId_dishId: { userId: user.id, dishId: dish.id } },
    update: { quantity: nextQty, restaurantId: dish.restaurantId },
    create: {
      userId: user.id,
      restaurantId: dish.restaurantId,
      dishId: dish.id,
      quantity: nextQty,
    },
  });

  // Invalidate any stale confirmation IDs when cart changes
  await tx.orderConfirmation.updateMany({
    where: { userId: user.id, used: false },
    data: { used: true },
  });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

  return viewCart(user);
}

export async function clearCart(userId: string) {
  await prisma.$transaction([prisma.cartItem.deleteMany({ where: { userId } }),
  prisma.orderConfirmation.updateMany({
    where: { userId, used: false },
    data: { used: true },
  })]);
}

export async function previewOrder(user: AuthenticatedUser) {
  return prisma.$transaction(async (tx) => {
  const account = await tx.user.findUnique({ where: { id: user.id } });
  if (!account) throw new CommerceError("UNAUTHORIZED", "Account not found.", 401);
  user = toAuthenticatedUser(account);
  const items = await tx.cartItem.findMany({
    where: { userId: user.id },
    include: { dish: true, restaurant: true },
    orderBy: { createdAt: "asc" },
  });

  if (items.length === 0) {
    throw new CommerceError("EMPTY_CART", "Your cart is empty. Add items before previewing an order.", 400);
  }

  const rest = items[0].restaurant;
  if (items.some(i => i.restaurantId !== rest.id || i.dish.restaurantId !== rest.id)) throw new CommerceError("CART_MODIFIED", "Cart restaurant changed. Update the cart.", 409);
  if (!rest.isOpen) {
    throw new CommerceError(
      "RESTAURANT_CLOSED",
      `${rest.name} is currently closed and cannot accept orders.`,
      400
    );
  }

  // Re-verify safety guardrails on all cart items
  for (const item of items) {
    const safety = checkDishSafety(
      {
        id: item.dish.id,
        name: item.dish.name,
        vegType: item.dish.vegType,
        jainFriendly: item.dish.jainFriendly,
        allergens: parseAllergens(item.dish.allergens),
      },
      { diet: user.diet, allergens: user.allergens }
    );
    if (!safety.allowed) {
      throw new CommerceError(safety.code ?? "GUARDRAIL_VIOLATION", safety.reason ?? "Unsafe item in cart.", 400);
    }
  }

  const cartSummary = summarizeCart(user, items);
  const cartHash = computeCartHash(
    user.id,
    rest.id,
    items.map((i) => ({ dishId: i.dishId, quantity: i.quantity }))
  );

  const confirmationId = generateShortId("CONF");
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  const requiresHighValue = cartSummary.total > HIGH_VALUE_THRESHOLD_INR;

  await tx.orderConfirmation.updateMany({ where: { userId: user.id, used: false }, data: { used: true } });
  await tx.orderConfirmation.create({
    data: {
      id: confirmationId,
      userId: user.id,
      restaurantId: rest.id,
      cartHash,
      subtotal: cartSummary.subtotal,
      deliveryFee: cartSummary.delivery_fee,
      total: cartSummary.total,
      estimatedEtaMinutes: cartSummary.estimated_eta_minutes,
      itemsSnapshot: JSON.stringify(cartSummary.items),
      requiresHighValueConfirm: requiresHighValue,
      expiresAt,
    },
  });

  return {
    confirmation_id: confirmationId,
    expires_at: expiresAt.toISOString(),
    restaurant: cartSummary.restaurant,
    items: cartSummary.items,
    subtotal: cartSummary.subtotal,
    delivery_fee: cartSummary.delivery_fee,
    total: cartSummary.total,
    estimated_eta_minutes: cartSummary.estimated_eta_minutes,
    delivery_address: user.address,
    requires_high_value_confirm: requiresHighValue,
    within_budget: cartSummary.within_budget,
    user_budget: user.defaultBudget,
    warning: requiresHighValue
      ? `Order total ₹${cartSummary.total} exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Explicit high-value reconfirmation is required before calling place_order.`
      : !cartSummary.within_budget
        ? `Note: Order total ₹${cartSummary.total} exceeds your default budget of ₹${user.defaultBudget}.`
        : undefined,
  };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function placeOrder(
  user: AuthenticatedUser,
  params: {
    confirmation_id: string;
    high_value_confirmed?: boolean;
  }
) {
  if (!params.confirmation_id || !params.confirmation_id.trim()) {
    throw new CommerceError(
      "CONFIRMATION_REQUIRED",
      "place_order requires a valid confirmation_id obtained from preview_order.",
      400
    );
  }

  const now = new Date();
  const order = await prisma.$transaction(async (tx) => {
  const account = await tx.user.findUnique({ where: { id: user.id } });
  if (!account) throw new CommerceError("UNAUTHORIZED", "Account not found.", 401);
  user = toAuthenticatedUser(account);
  const conf = await tx.orderConfirmation.findUnique({
    where: { id: params.confirmation_id.trim() },
  });

  if (!conf || conf.userId !== user.id) {
    throw new CommerceError(
      "INVALID_CONFIRMATION_ID",
      "Invalid confirmation_id for this user. Call preview_order first.",
      400
    );
  }

  if (conf.used) {
    throw new CommerceError(
      "CONFIRMATION_ALREADY_USED",
      "This confirmation_id has already been used or invalidated by a cart update. Call preview_order again.",
      400
    );
  }

  if (conf.expiresAt.getTime() <= Date.now()) {
    throw new CommerceError(
      "CONFIRMATION_EXPIRED",
      "This confirmation_id has expired. Call preview_order to generate a fresh confirmation.",
      400
    );
  }

  const items = await tx.cartItem.findMany({
    where: { userId: user.id },
    include: { dish: true, restaurant: true },
  });

  if (items.length === 0) {
    throw new CommerceError("EMPTY_CART", "Cart is empty.", 400);
  }

  const rest = items[0].restaurant;
  if (items.some(i => i.restaurantId !== rest.id || i.dish.restaurantId !== rest.id)) throw new CommerceError("CART_MODIFIED", "Cart restaurant changed. Preview again.", 409);
  if (!rest.isOpen) {
    throw new CommerceError(
      "RESTAURANT_CLOSED",
      `${rest.name} is currently closed and cannot accept orders.`,
      400
    );
  }

  const currentHash = computeCartHash(
    user.id,
    rest.id,
    items.map((i) => ({ dishId: i.dishId, quantity: i.quantity }))
  );

  if (currentHash !== conf.cartHash) {
    throw new CommerceError(
      "CART_MODIFIED",
      "Your cart changed after preview_order was called. Call preview_order again.",
      409
    );
  }
  const freshSubtotal = items.reduce((total, i) => total + i.quantity * i.dish.price, 0);
  const freshFee = calcDeliveryFee(freshSubtotal);
  if (freshSubtotal !== conf.subtotal || freshFee !== conf.deliveryFee || freshSubtotal + freshFee !== conf.total) {
    throw new CommerceError("CART_MODIFIED", "Prices changed after preview. Preview again.", 409);
  }

  for (const item of items) {
    const safety = checkDishSafety(
      {
        id: item.dish.id,
        name: item.dish.name,
        vegType: item.dish.vegType,
        jainFriendly: item.dish.jainFriendly,
        allergens: parseAllergens(item.dish.allergens),
      },
      { diet: user.diet, allergens: user.allergens }
    );
    if (!safety.allowed) {
      throw new CommerceError(safety.code ?? "GUARDRAIL_VIOLATION", safety.reason ?? "Unsafe item in cart.", 400);
    }
  }

  if (conf.total > HIGH_VALUE_THRESHOLD_INR && !params.high_value_confirmed) {
    throw new CommerceError(
      "HIGH_VALUE_CONFIRMATION_REQUIRED",
      `Order total ₹${conf.total} is above ₹${HIGH_VALUE_THRESHOLD_INR}. Ask the user to explicitly confirm this high-value order and pass high_value_confirmed=true.`,
      400,
      { total: conf.total, threshold: HIGH_VALUE_THRESHOLD_INR }
    );
  }

  const orderId = generateShortId("ORD");
    const claimed = await tx.orderConfirmation.updateMany({
      where: { id: conf.id, userId: user.id, used: false, expiresAt: { gt: new Date() } },
      data: { used: true },
    });
    if (claimed.count !== 1) throw new CommerceError("CONFIRMATION_ALREADY_USED", "Confirmation expired or was already used. Preview again.", 409);
    await tx.orderConfirmation.updateMany({ where: { userId: user.id, used: false }, data: { used: true } });

    const created = await tx.order.create({
      data: {
        id: orderId,
        userId: user.id,
        restaurantId: rest.id,
        confirmationId: conf.id,
        status: "PLACED",
        subtotal: conf.subtotal,
        deliveryFee: conf.deliveryFee,
        total: conf.total,
        deliveryAddress: user.address,
        estimatedEtaMinutes: conf.estimatedEtaMinutes,
        placedAt: now,
        statusUpdatedAt: now,
        items: {
          create: items.map((i) => ({
            dishId: i.dishId,
            dishName: i.dish.name,
            quantity: i.quantity,
            unitPrice: i.dish.price,
          })),
        },
      },
      include: { restaurant: true, items: true },
    });

    await tx.cartItem.deleteMany({ where: { userId: user.id } });
    return created;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(err => {
    if (err instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034", "P2028"].includes(err.code)) {
      throw new CommerceError("CHECKOUT_CONFLICT", "Checkout changed or is already processing. Refresh your cart and order history.", 409);
    }
    throw err;
  });

  orderEvents.emit(`user:${user.id}`, {
    type: "order_status",
    orderId: order.id,
    status: order.status,
    restaurantName: order.restaurant.name,
    updatedAt: now.toISOString(),
  });

  return formatOrder(order);
}

export async function trackOrder(user: AuthenticatedUser, orderId?: string) {
  let targetId = orderId;
  if (!targetId) {
    const latest = await prisma.order.findFirst({
      where: { userId: user.id },
      orderBy: { placedAt: "desc" },
    });
    if (!latest) {
      throw new CommerceError("NO_ORDERS", "You have not placed any orders yet.", 404);
    }
    targetId = latest.id;
  }

  const owned = await prisma.order.findFirst({ where: { id: targetId, userId: user.id }, select: { id: true } });
  const order = owned ? await syncOrderStatus(targetId) : null;
  if (!order || order.userId !== user.id) {
    throw new CommerceError("ORDER_NOT_FOUND", `Order ${targetId} not found.`, 404);
  }
  return formatOrder(order);
}

export async function listOrders(user: AuthenticatedUser) {
  const orders = await prisma.order.findMany({
    where: { userId: user.id },
    orderBy: { placedAt: "desc" },
    take: 20,
    include: { restaurant: true, items: true },
  });

  const synced = await Promise.all(orders.map((o) => syncOrderStatus(o.id)));
  return synced.filter((o): o is NonNullable<typeof o> => o !== null).map(formatOrder);
}

export async function cancelOrder(user: AuthenticatedUser, orderId: string) {
  const owned = await prisma.order.findFirst({ where: { id: orderId, userId: user.id }, select: { id: true } });
  const order = owned ? await syncOrderStatus(orderId) : null;
  if (!order || order.userId !== user.id) {
    throw new CommerceError("ORDER_NOT_FOUND", `Order ${orderId} not found.`, 404);
  }

  if (order.status === "CANCELLED") {
    throw new CommerceError("ALREADY_CANCELLED", `Order ${order.id} is already cancelled.`, 400);
  }

  if (order.status === "OUT_FOR_DELIVERY" || order.status === "DELIVERED") {
    throw new CommerceError(
      "CANNOT_CANCEL",
      `Order ${order.id} cannot be cancelled because it is already ${order.status}.`,
      400
    );
  }

  const cancelled = await prisma.order.updateMany({
    where: { id: order.id, userId: user.id, status: order.status },
    data: { status: "CANCELLED", statusUpdatedAt: new Date() },
  });
  if (!cancelled.count) throw new CommerceError("CANNOT_CANCEL", "Order status changed. Refresh order history.", 409);
  const updated = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { restaurant: true, items: true } });

  orderEvents.emit(`user:${user.id}`, {
    type: "order_status",
    orderId: updated.id,
    status: updated.status,
    restaurantName: updated.restaurant.name,
    updatedAt: updated.statusUpdatedAt.toISOString(),
  });

  return formatOrder(updated);
}

export async function getUserPreferenceSummary(userId: string) {
  const pastOrders = await prisma.order.findMany({
    where: { userId, status: { not: "CANCELLED" } },
    orderBy: { placedAt: "desc" },
    take: 10,
    include: { restaurant: true, items: { include: { dish: true } } },
  });

  if (pastOrders.length === 0) return null;

  const restaurantCounts = new Map<string, { name: string; id: string; count: number }>();
  const dishCounts = new Map<string, { name: string; id: string; restaurantName: string; count: number }>();
  const spiceLevels: number[] = [];

  for (const o of pastOrders) {
    const curR = restaurantCounts.get(o.restaurantId) ?? {
      id: o.restaurantId,
      name: o.restaurant.name,
      count: 0,
    };
    curR.count += 1;
    restaurantCounts.set(o.restaurantId, curR);

    for (const item of o.items) {
      const curD = dishCounts.get(item.dishId) ?? {
        id: item.dishId,
        name: item.dishName,
        restaurantName: o.restaurant.name,
        count: 0,
      };
      curD.count += item.quantity;
      dishCounts.set(item.dishId, curD);
      spiceLevels.push(item.dish.spiceLevel);
    }
  }

  const topRestaurants = [...restaurantCounts.values()].sort((a, b) => b.count - a.count).slice(0, 3);
  const topDishes = [...dishCounts.values()].sort((a, b) => b.count - a.count).slice(0, 3);
  const avgSpice =
    spiceLevels.length > 0
      ? Math.round((spiceLevels.reduce((a, b) => a + b, 0) / spiceLevels.length) * 10) / 10
      : null;

  return {
    total_past_orders: pastOrders.length,
    favorite_restaurants: topRestaurants,
    usual_dishes: topDishes,
    average_spice_level: avgSpice,
    most_recent_order: {
      order_id: pastOrders[0].id,
      restaurant_id: pastOrders[0].restaurantId,
      restaurant_name: pastOrders[0].restaurant.name,
      items: pastOrders[0].items.map((i) => ({ dish_id: i.dishId, name: i.dishName, quantity: i.quantity })),
    },
  };
}

function formatOrder(order: {
  id: string;
  restaurantId: string;
  confirmationId: string;
  status: string;
  subtotal: number;
  deliveryFee: number;
  total: number;
  deliveryAddress: string;
  estimatedEtaMinutes: number;
  placedAt: Date;
  statusUpdatedAt: Date;
  restaurant: { id: string; name: string; city: string; cuisine: string };
  items: Array<{ dishId: string; dishName: string; quantity: number; unitPrice: number }>;
}) {
  return {
    order_id: order.id,
    confirmation_id: order.confirmationId,
    status: order.status,
    restaurant: {
      restaurant_id: order.restaurant.id,
      name: order.restaurant.name,
      city: order.restaurant.city,
      cuisine: order.restaurant.cuisine,
    },
    items: order.items.map((i) => ({
      dish_id: i.dishId,
      name: i.dishName,
      quantity: i.quantity,
      unit_price: i.unitPrice,
      line_total: i.unitPrice * i.quantity,
    })),
    subtotal: order.subtotal,
    delivery_fee: order.deliveryFee,
    total: order.total,
    delivery_address: order.deliveryAddress,
    estimated_eta_minutes: order.estimatedEtaMinutes,
    placed_at: order.placedAt.toISOString(),
    status_updated_at: order.statusUpdatedAt.toISOString(),
  };
}
