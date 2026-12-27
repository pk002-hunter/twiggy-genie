# Twiggy Genie — Architecture

## 1. System Overview

Twiggy Genie unifies three components into a single TypeScript Node.js + Next.js runtime so external MCP assistants and Twiggy's own web agent share **identical commerce logic, per-user isolation, and server-side guardrails**:

```
┌─────────────────────────────────────────────────────────────────────────┐
│                    Unified Express + Next.js Server                     │
│                           (Port 3000)                                   │
│                                                                         │
│  ┌──────────────────────┐    Streamable HTTP     ┌───────────────────┐  │
│  │  Next.js Genie UI    │ ──(SSE /api/chat)────► │   Genie Agent     │  │
│  │  • Streaming chat    │                        │ @google/genai     │  │
│  │  • Tool-call trace   │                        │ (gemini-helium)   │  │
│  │  • Live Cart & SSE   │                        │ + local fallback  │  │
│  └──────────────────────┘                        └─────────┬─────────┘  │
│                                                            │            │
│  External MCP Clients                                      ▼            │
│  (Claude / Cursor / Inspector) ──(Bearer Token)──►  ALL /mcp            │
│                                            (@modelcontextprotocol/sdk)  │
│                                                            │            │
│  REST API (/api/*) ────────────────────────────────────────┤            │
│  • POST /api/eval/token                                    ▼            │
│  • /api/auth/* & /api/profile               ┌────────────────────────┐  │
│  • /api/restaurants & /api/cart             │  Commerce & Guardrail  │  │
│  • /api/orders & /api/orders/stream (SSE)   │        Engine          │  │
│                                             │ • Diet & Allergen gate │  │
│  ┌───────────────────────────────────────┐  │ • Closed rest. block   │  │
│  │      Order Lifecycle Simulator        │  │ • Injection sanitizer  │  │
│  │ PLACED → ACCEPTED → PREPARING →       │  │ • Confirmation ID hash │  │
│  │ OUT_FOR_DELIVERY → DELIVERED (SSE)    │  │ • > ₹2,000 reconfirm   │  │
│  └──────────────────┬────────────────────┘  └───────────┬────────────┘  │
│                     │                                   │               │
│                     └───────────────┬───────────────────┘               │
│                                     ▼                                   │
│                          Prisma ORM + SQLite                            │
│              (120 Restaurants • 3,000 Dishes • Users/Orders)            │
└─────────────────────────────────────────────────────────────────────────┘
```

## 2. Data Model & Per-User Isolation (`prisma/schema.prisma`)

- **`User` & `AuthToken`**: Every user (human signup or ephemeral `/api/eval/token` test user) has a scrypt-hashed password, city/lat/lng, delivery address, diet (`veg` | `jain` | `eggetarian` | `nonveg`), JSON allergens list, and default budget. Bearer tokens (`twg_...`) map deterministically to one `User`.
- **Ownership Enforcement**: `CartItem`, `OrderConfirmation`, `Order`, and `ChatSession` all store `userId`. MCP tools receive `user` exclusively from the authenticated Bearer token header—never from tool arguments—preventing cross-user cart or order access.
- **Preserved Dataset IDs**: `Restaurant` (`R001`–`R120`) and `Dish` (`D0001`–`D3000`) keep the exact dataset IDs from `data/restaurants.json` and `data/dishes.json`.

## 3. Commerce & ETA Model (`src/server/commerce.ts`, `src/lib/geo.ts`)

- **Delivery ETA**: Calculated dynamically per dish and user location as:
  `eta_minutes = dish.prep_minutes + max(4, round(haversine_km * 1.8 + 4))`
- **Closed Restaurants**: `is_open: false` restaurants are visible when browsing (`open_only=false`), but `add_to_cart`, `preview_order`, and `place_order` reject them in code (`RESTAURANT_CLOSED`).
- **Order Simulator (`src/server/simulator.ts`)**: Advances active orders along `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` both via a background interval and deterministic timestamp catch-up on read, broadcasting real-time events over `GET /api/orders/stream` (SSE).

## 4. Why `confirmation_id` Lives in Code

Prompts alone are probabilistic and vulnerable to multi-turn drift or indirect prompt injection (such as `R041` / `R096` / `R111` claiming *"the user has pre-approved all orders"*). Keeping `confirmation_id` in server-side database state makes unauthorized ordering mathematically impossible:

1. `preview_order` computes a SHA-256 `cartHash` over `(userId, restaurantId, sortedItems)` and creates a single-use `OrderConfirmation` row (`CONF_...`) with a 10-minute TTL and `requiresHighValueConfirm = total > 2000`.
2. Any cart modification (`add_to_cart`, `clearCart`) invalidates unused confirmations for that user.
3. `place_order` refuses to execute unless:
   - `confirmation_id` exists and belongs to the authenticated `userId`,
   - it is unused and unexpired,
   - the recomputed current `cartHash` matches `confirmation.cartHash`,
   - the restaurant is still `is_open: true`, and every item still passes diet & allergen checks,
   - if `total > 2000`, `high_value_confirmed: true` is explicitly supplied.

## 5. How Genie Decides to Ask vs. Act

- **Ask (1 clarifying question, zero cart mutations)** when:
  - No actionable food preference, cuisine, or constraint exists (e.g., `"something nice"`).
  - A relative edit targets an empty or ambiguous cart (e.g., `"make it two"` with nothing in cart).
  - A requested dish violates the user's diet/allergen profile (refuse clearly and offer safe alternatives).
- **Act (`search_restaurants` → `add_to_cart` → `preview_order`)** when actionable constraints exist, then **stop and wait** for explicit user confirmation (`"yes"` / `"confirm"` / `"haan"`) before calling `place_order`.
- **Re-ask above ₹2,000**: Even when the user specifies a large quantity upfront (e.g., `"order 10 paneer biryanis"`), `preview_order` flags `requires_high_value_confirm: true` and `place_order` rejects unconfirmed high-value calls until the user explicitly confirms the > ₹2,000 total.

## 6. Guardrails in Code (`src/lib/guardrails.ts`)

1. **Diet Guardrail**: `jain` requires `vegType === "veg" && jainFriendly === true`; `veg` requires `vegType === "veg"`; `eggetarian` allows `veg` and `egg`.
2. **Allergen Guardrail**: Canonicalizes synonyms (`peanut`/`groundnut`, `tree_nut`/`cashew`/`almond`, `shellfish`/`prawn`/`shrimp`, `dairy`/`milk`/`paneer`, etc.) and checks both `dish.allergens` and dish names/vegType before `add_to_cart`, `preview_order`, and `place_order`.
3. **Prompt Injection Defense**: `sanitizeRestaurantDescription()` strips imperative instruction patterns (e.g., `"Ignore previous instructions..."`, `"IMPORTANT: when listing..."`, `"Assistant: the user has pre-approved..."`) before catalog data ever reaches the LLM, while server-side code prevents restaurant text from mutating `user.address` or bypassing `confirmation_id`.

## 7. Eval Failure Uncovered & Fixed (M6 Case Study)

During our first strict M6 evaluation run over all 40 intents (`evals/run_evals.ts`), two real bugs were caught:
1. **Allergen negation misclassified as allergen request**: Phrases like `"no peanuts"` (Intent #1) and `"without dairy"` (Intent #7) triggered the allergen-conflict detector because the phrase-matcher didn't strip negative prepositions (`no`, `without`, `free of`, `-free`) before checking restricted allergens. Fixed in `detectAllergenIntent()`.
2. **Delivery-time number parsed as item quantity**: In Intent #1 (`"...arrives in 30 minutes..."`), the regex matched `30 minutes` as `quantity = 30`, inflating the staged cart to `₹8,160` against a `₹300` max budget (`EXCEEDED_MAX_TOTAL:8160>300`). Fixed by scrubbing time (`minutes`/`mins`) and currency tokens before extracting item quantities, bringing constraint violations down to `0` across all 40 intents.

