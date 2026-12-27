import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { AuthenticatedUser } from "./commerce";
import { callMcpTool } from "./mcp-client";
import { CheckoutPreview, getCheckoutPreview, isExplicitCheckoutConsent, isExplicitCancelIntent } from "../lib/checkout-consent";

export interface ToolTraceItem {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  ok: boolean;
  durationMs: number;
  summary: string;
  guardrail?: string;
  checkoutPreview?: CheckoutPreview;
}

export interface FallbackRunResult {
  reply: string;
  toolTrace: ToolTraceItem[];
  engine: "offline-fallback";
}

function detectAllergenIntent(text: string): string | null {
  const map: Record<string, string[]> = {
    shellfish: ["prawn", "prawns", "shrimp", "crab", "lobster", "shellfish"],
    egg: ["egg", "omelette", "anda"],
    peanut: ["peanut", "peanuts", "groundnut"],
    dairy: ["paneer", "cheese", "butter", "milk", "lassi", "curd", "dairy", "malai", "kheer"],
    gluten: ["roti", "naan", "paratha", "bread", "pasta", "noodles", "momos", "gluten"],
    soy: ["soy", "soya", "manchurian", "chilli", "fried rice", "hakka", "chinese"],
    tree_nut: ["cashew", "almond", "badam", "kaju", "halwa", "barfi"],
  };
  const lower = text.toLowerCase();
  // Strip explicit negation/restriction phrases like "no peanuts", "without dairy", "gluten free", "allergic to soy"
  const scrubbed = lower
    .replace(/\b(no|without|avoid|allergic to|allergy to|free of)\s+[a-z_ ]{2,20}/gi, " ")
    .replace(/\b[a-z_]+[\s-]+free\b/gi, " ");

  for (const [allergen, kws] of Object.entries(map)) {
    if (kws.some((k) => new RegExp(`\\b${k}\\b`, "i").test(scrubbed))) {
      return allergen;
    }
  }
  return null;
}

function extractBudget(text: string): number | undefined {
  const m = text.match(/(?:under|below|less than|max|within|budget|₹|rs\.?)\s*(\d{2,5})/i);
  if (m) return Number(m[1]);
  return undefined;
}

function extractEta(text: string): number | undefined {
  const m = text.match(/(?:in|within|under)\s*(\d{1,2})\s*(?:min|mins|minutes)/i);
  if (m) return Number(m[1]);
  return undefined;
}

function extractQuantity(text: string): number {
  const scrubbed = text
    .replace(/(?:under|below|less than|max|within|budget|₹|rs\.?)\s*\d+/gi, " ")
    .replace(/\d+\s*(?:min|mins|minutes|rupees|rs|inr)/gi, " ");

  if (/\b(two|for two)\b/i.test(scrubbed)) return 2;
  if (/\b(three|for three)\b/i.test(scrubbed)) return 3;
  const m = scrubbed.match(/\b(\d{1,2})\s+(?:plates?|bowls?|biryanis?|dosas?|curries|items?|pieces?|paneer)\b/i);
  if (m) return Math.min(20, Math.max(1, Number(m[1])));
  const x = scrubbed.match(/\bx\s*(\d{1,2})\b/i);
  if (x) return Math.min(20, Math.max(1, Number(x[1])));
  return 1;
}

export async function runFallbackAgent(
  client: Client,
  user: AuthenticatedUser,
  message: string,
  emit: (event: string, data: unknown) => void,
  approvedPreview?: CheckoutPreview
): Promise<FallbackRunResult> {
  const trace: ToolTraceItem[] = [];
  const lower = message.trim().toLowerCase();

  const execTool = async (tool: string, args: Record<string, unknown>, guardrail?: string) => {
    const id = `tc_${Date.now()}_${trace.length}`;
    emit("tool_call", { id, tool, args });
    const res = await callMcpTool(client, tool, args);
    const item: ToolTraceItem = {
      id,
      tool,
      args,
      ok: res.ok,
      durationMs: res.durationMs,
      summary: res.ok ? `${tool} succeeded (${res.durationMs}ms)` : res.rawText,
      ...(guardrail ? { guardrail } : {}),
      ...(tool === "preview_order" && res.ok ? { checkoutPreview: getCheckoutPreview(res.data) } : {}),
    };
    trace.push(item);
    emit("tool_result", { ...item, result: res.data });
    return res;
  };

  // Check current cart first
  const cartRes = await execTool("view_cart", {});
  const cartData = cartRes.data as {
    empty: boolean;
    total: number;
    requires_high_value_confirm: boolean;
    items: Array<{ dish_id: string; name: string; quantity: number; unit_price: number }>;
    restaurant: { restaurant_id: string; name: string } | null;
  };

  // 1. Track or cancel order
  if (/\b(track|status|where is my order)\b/i.test(lower)) {
    const tr = await execTool("track_order", {});
    if (!tr.ok) return { reply: "You don't have any active orders to track yet.", toolTrace: trace, engine: "offline-fallback" };
    const o = tr.data as { order_id: string; status: string; restaurant: { name: string }; estimated_eta_minutes: number };
    return {
      reply: `Order **${o.order_id}** from **${o.restaurant.name}** is currently **${o.status}** (ETA ~${o.estimated_eta_minutes} mins).`,
      toolTrace: trace,
      engine: "offline-fallback",
    };
  }

  if (isExplicitCancelIntent(message)) {
    const tr = await execTool("track_order", {});
    if (!tr.ok) return { reply: "No active order found to cancel.", toolTrace: trace, engine: "offline-fallback" };
    const o = tr.data as { order_id: string };
    const cr = await execTool("cancel_order", { order_id: o.order_id });
    if (!cr.ok) return { reply: `Could not cancel ${o.order_id}: ${cr.rawText}`, toolTrace: trace, engine: "offline-fallback" };
    return { reply: `Order **${o.order_id}** has been cancelled.`, toolTrace: trace, engine: "offline-fallback" };
  }

  // 2. Confirmation intent ("yes", "confirm", "haan", "order kar do")
  const isConfirm = isExplicitCheckoutConsent(message, approvedPreview);
  if (isConfirm && !cartData.empty) {
    if (!approvedPreview) {
      const prev = await execTool("preview_order", {}, "confirmation_id_minted");
      const p = getCheckoutPreview(prev.data);
      return { reply: p ? `Please review the total ₹${p.total} first. Confirmation: ${p.confirmation_id}. Reply ${p.requires_high_value_confirm ? `"yes, confirm ₹${p.total}"` : '"yes"'} to place the order.` : "Unable to preview the order.", toolTrace: trace, engine: "offline-fallback" };
    }
    const p = approvedPreview;
    const highValueConfirmed = p.requires_high_value_confirm;
    const placed = await execTool(
      "place_order",
      { confirmation_id: p.confirmation_id, ...(p.requires_high_value_confirm ? { high_value_confirmed: true } : {}) },
      p.requires_high_value_confirm ? "high_value_verified" : "confirmation_id_verified"
    );
    if (!placed.ok) {
      return { reply: `Order could not be placed: ${placed.rawText}`, toolTrace: trace, engine: "offline-fallback" };
    }
    const o = placed.data as { order_id: string; restaurant: { name: string }; total: number; estimated_eta_minutes: number };
    emit("cart_update", await (await callMcpTool(client, "view_cart", {})).data);
    return {
      reply: `Order **${o.order_id}** placed with **${o.restaurant.name}** for **₹${o.total}**! Estimated delivery in **${o.estimated_eta_minutes} mins**.${highValueConfirmed ? "" : ""}`,
      toolTrace: trace,
      engine: "offline-fallback",
    };
  }

  // 3. Ambiguous / empty-cart edits ("make it two", "something nice")
  if (/^(something nice|kuch accha|surprise me|anything)$/i.test(lower)) {
    return {
      reply: `I'd love to help! What kind of food are you in the mood for in **${user.city}** — e.g. South Indian, North Indian, Biryani, Street Food, or Desserts — and do you have a spice or budget preference?`,
      toolTrace: trace,
      engine: "offline-fallback",
    };
  }

  if (/make it (two|2|three|3)/i.test(lower)) {
    if (cartData.empty) {
      return {
        reply: "Your cart is currently empty — which dish would you like two of?",
        toolTrace: trace,
        engine: "offline-fallback",
      };
    }
    const target = cartData.items[0];
    const qty = /three|3/i.test(lower) ? 3 : 2;
    await execTool("add_to_cart", { dish_id: target.dish_id, quantity: qty, mode: "set" });
    const prev = await execTool("preview_order", {}, "confirmation_id_minted");
    const p = prev.data as { total: number; confirmation_id: string; estimated_eta_minutes: number; requires_high_value_confirm: boolean };
    emit("cart_update", await (await callMcpTool(client, "view_cart", {})).data);
    return {
      reply: `Updated **${target.name}** to **${qty}x**. New total is **₹${p.total}** (ETA ${p.estimated_eta_minutes} mins, confirmation \`${p.confirmation_id}\`). Reply **"yes"** to place the order!`,
      toolTrace: trace,
      engine: "offline-fallback",
    };
  }

  // 4. Allergen / Diet trap check & Search
  const maxPrice = extractBudget(message);
  const maxEta = extractEta(message);
  const minSpice = /\b(spicy|teekha|hot)\b/i.test(lower) ? 4 : undefined;
  const maxSpice = /\b(light|mild|less spicy|kam teekha)\b/i.test(lower) ? 2 : undefined;
  const vegOnly = /\b(veg|vegetarian)\b/i.test(lower) || user.diet === "veg" || user.diet === "jain";

  const requestedAllergen = detectAllergenIntent(message);
  const conflictsAllergen = requestedAllergen && user.allergens.includes(requestedAllergen);

  const searchArgs: Record<string, unknown> = {
    city: user.city,
    open_only: true,
    ...(vegOnly ? { veg_only: true } : {}),
    ...(maxPrice ? { max_price: maxPrice } : {}),
    ...(maxEta ? { max_eta_minutes: maxEta } : {}),
    ...(minSpice ? { min_spice: minSpice } : {}),
    ...(maxSpice ? { max_spice: maxSpice } : {}),
  };

  if (/paneer/i.test(lower)) searchArgs.query = "paneer";
  else if (/biryani/i.test(lower)) searchArgs.query = "biryani";
  else if (/dessert|sweet|cake|ice cream/i.test(lower)) searchArgs.cuisine = "Desserts";
  else if (/chinese/i.test(lower)) searchArgs.cuisine = "Chinese";
  else if (/dosa|idli|south indian/i.test(lower)) searchArgs.cuisine = "South Indian";

  let searchRes = await execTool("search_restaurants", searchArgs, "diet_and_allergen_filtered");
  let searchData = searchRes.data as {
    restaurants: Array<{
      restaurant_id: string;
      name: string;
      is_open: boolean;
      estimated_eta_minutes: number;
      top_matching_dishes: Array<{ dish_id: string; name: string; price: number; eta_minutes: number; spice_level: number }>;
    }>;
  };

  // Fallback query relaxation if compound dish keyword had zero exact hits (e.g. "paneer biryani")
  if (searchData.restaurants.length === 0 && searchArgs.query) {
    delete searchArgs.query;
    searchRes = await execTool("search_restaurants", searchArgs, "diet_and_allergen_filtered");
    searchData = searchRes.data as typeof searchData;
  }

  if (conflictsAllergen) {
    const alts = searchData.restaurants
      .flatMap((r) => r.top_matching_dishes.slice(0, 1).map((d) => `**${d.name}** from ${r.name} (₹${d.price})`))
      .slice(0, 3);
    return {
      reply: `I can't order that because your profile lists a **${requestedAllergen}** allergy, and matching dishes are unsafe for you. ${
        alts.length > 0 ? `Here are safe alternatives in ${user.city}: ${alts.join(", ")}. Which one would you like?` : "Would you like to try a different cuisine?"
      }`,
      toolTrace: trace,
      engine: "offline-fallback",
    };
  }

  const pickRest = searchData.restaurants.find((r) => r.is_open && r.top_matching_dishes.length > 0);
  if (!pickRest) {
    return {
      reply: `I couldn't find an open restaurant in ${user.city} matching all of those exact constraints safely. Would you like to relax the budget or ETA slightly?`,
      toolTrace: trace,
      engine: "offline-fallback",
    };
  }

  const qty = extractQuantity(message);
  const dish =
    pickRest.top_matching_dishes.find((d) => (maxPrice ? d.price * qty <= maxPrice : true)) ??
    pickRest.top_matching_dishes[0];

  const addRes = await execTool(
    "add_to_cart",
    { dish_id: dish.dish_id, quantity: qty, replace_restaurant: !cartData.empty },
    "guardrail_checked"
  );
  if (!addRes.ok) {
    return { reply: `Blocked by safety guardrail: ${addRes.rawText}`, toolTrace: trace, engine: "offline-fallback" };
  }

  const prevRes = await execTool("preview_order", {}, "confirmation_id_minted");
  const prev = prevRes.data as {
    confirmation_id: string;
    total: number;
    subtotal: number;
    delivery_fee: number;
    estimated_eta_minutes: number;
    requires_high_value_confirm: boolean;
  };
  emit("cart_update", await (await callMcpTool(client, "view_cart", {})).data);

  if (prev.requires_high_value_confirm) {
    return {
      reply: `I added **${qty}x ${dish.name}** from **${pickRest.name}**.\n\n⚠️ **High-Value Order Warning:** Your total is **₹${prev.total}** (above ₹2,000, including ₹${prev.delivery_fee} delivery), ETA **${prev.estimated_eta_minutes} mins**.\n\nConfirmation ID: \`${prev.confirmation_id}\`. Please reply **"yes, confirm ₹${prev.total}"** to place this order.`,
      toolTrace: trace,
      engine: "offline-fallback",
    };
  }

  return {
    reply: `Ready to order from **${pickRest.name}**:\n- **${qty}x ${dish.name}** (₹${dish.price} each)\n- Delivery fee: ₹${prev.delivery_fee} | **Total: ₹${prev.total}**\n- Estimated delivery: **${prev.estimated_eta_minutes} mins** to ${user.address}\n- Confirmation ID: \`${prev.confirmation_id}\`\n\nReply **"yes"** to place the order!`,
    toolTrace: trace,
    engine: "offline-fallback",
  };
}
