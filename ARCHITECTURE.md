# Twiggy Genie — Architecture

## 1. System Overview

Twiggy Genie unifies three components into a Next.js App Router + TypeScript architecture deployed on Vercel (with Express compatibility for local testing/evals) so external MCP assistants and Genie's web agent share **identical commerce logic, per-user isolation, and server-side guardrails**:

```
┌─────────────────────────────────────────────────────────────────────────┐
│             Next.js 15 App Router (Vercel Serverless / Node)            │
│                                                                         │
│  ┌──────────────────────┐                        ┌───────────────────┐  │
│  │  Genie Web App (/)   │ ──(SSE /api/chat)────► │   Genie Agent     │  │
│  │  • Streaming chat    │                        │ @google/genai     │  │
│  │  • Tool-call trace   │                        │ (gemini-3.5-      │  │
│  │  • Live Cart & SSE   │                        │  flash-lite)      │  │
│  │  • Group Order UI    │                        └─────────┬─────────┘  │
│  └──────────────────────┘                                  │            │
│                                                   InMemoryTransport     │
│  External MCP Clients                                      │            │
│  (Claude / Cursor / Inspector) ──(Bearer Token)──►         ▼            │
│  ALL /mcp (WebStandardStreamableHTTPServerTransport) ─► McpServer       │
│                                                  (8 Zod-typed tools)    │
│  REST API (/api/*) ────────────────────────────────────────┤            │
│  • POST /api/eval/token                                    ▼            │
│  • /api/auth/* & /api/profile               ┌────────────────────────┐  │
│  • /api/restaurants & /api/cart             │  Commerce & Guardrail  │  │
│  • /api/orders & /api/orders/stream (SSE)   │        Engine          │  │
│  • /api/group/* & /api/telemetry            │ • Diet & Allergen gate │  │
│                                             │ • Closed rest. block   │  │
│  ┌───────────────────────────────────────┐  │ • Injection sanitizer  │  │
│  │  Deterministic Order Status Engine    │  │ • Confirmation ID hash │  │
│  │ PLACED → ACCEPTED → PREPARING →       │  │ • > ₹2,000 reconfirm   │  │
│  │ OUT_FOR_DELIVERY → DELIVERED (SSE)    │  └───────────┬────────────┘  │
│  └──────────────────┬────────────────────┘              │               │
│                     └───────────────┬───────────────────┘               │
│                                     ▼                                   │
│              Prisma ORM (PostgreSQL on Vercel / SQLite locally)         │
│       (120 Restaurants • 3,000 Dishes • Users/Orders/GroupOrders)       │
└─────────────────────────────────────────────────────────────────────────┘
```

## 2. Data Model & Per-User Isolation (`prisma/schema.prisma` & `prisma/schema.postgres.prisma`)

- **`User` & `AuthToken`**: Every user (human signup, demo user, or ephemeral `/api/eval/token` test user) has a scrypt-hashed password, city/lat/lng, delivery address, diet (`veg` | `jain` | `eggetarian` | `nonveg`), JSON allergens list, and default budget. Bearer tokens (`twg_...`) map deterministically to one `User`.
- **Ownership Enforcement**: `CartItem`, `OrderConfirmation`, `Order`, and `ChatSession` all store `userId`. MCP tools receive `user` exclusively from the authenticated Bearer token header—never from tool arguments—preventing cross-user cart or order access.
- **`GroupOrder` & `GroupOrderItem`**: Collaborative group orders store a shareable `code` (`GRP_...`), `hostUserId`, `restaurantId`, and per-participant items with each friend's declared `participantDiet` and `participantAllergens`, enforcing guardrails per person and restricting checkout to the host.
- **Preserved Dataset IDs**: `Restaurant` (`R001`–`R120`) and `Dish` (`D0001`–`D3000`) keep the exact dataset IDs from `data/restaurants.json` and `data/dishes.json`.

## 3. Commerce, Nutrition & ETA Model (`src/server/commerce.ts`, `src/lib/geo.ts`, `src/lib/nutrition.ts`)

- **Delivery ETA**: Calculated dynamically per dish and user location as:
  `eta_minutes = dish.prep_minutes + max(4, round(haversine_km * 1.8 + 4))`
- **Nutrition Intelligence**: Deterministic macro/micro estimator (`calories`, `protein_g`, `carbs_g`, `fat_g`, `fiber_g`, `sugar_g`, `sodium_mg`, `health_score`) across all 46 dish families and portion sizes, supporting `max_calories`, `min_protein_g`, and `healthy_only` filters.
- **Closed Restaurants**: `is_open: false` restaurants are visible when browsing (`open_only=false`), but `add_to_cart`, `preview_order`, `place_order`, and `createGroupOrder` reject them in code (`RESTAURANT_CLOSED`).
- **Order Simulator (`src/server/simulator.ts`)**: Advances active orders along `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` deterministically from `placedAt` elapsed seconds (`0s / 8s / 18s / 32s / 48s`) so live tracking works identically across stateful local servers and stateless Vercel serverless invocations, broadcasting updates via `GET /api/orders/stream` (SSE).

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
4. Additionally, `src/lib/checkout-consent.ts` verifies that `place_order` inside Genie only executes after a prior turn presented a matching `preview_order` and the user sent explicit consent.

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

## 7. Key Architectural Trade-Offs

| Decision | Chosen Approach | Alternative Considered | Rationale |
|---|---|---|---|
| **Agent-to-MCP transport** | `InMemoryTransport` for in-process `/api/chat`; `WebStandardStreamableHTTPServerTransport` for external `/mcp` | Always loopback HTTP `POST /mcp` | Eliminates Vercel serverless loopback latency & Deployment Protection 401 failures while executing the exact same `McpServer` + Zod schemas. |
| **MCP session mode** | Stateless Streamable HTTP (`sessionIdGenerator: undefined`, `enableJsonResponse: true`) | Stateful in-memory session map | Serverless function instances on Vercel do not share RAM across requests; stateless mode lets any MCP client call `/mcp` reliably across cold starts. |
| **Database dual-schema** | SQLite locally (`file:./dev.db`) + auto-switched Postgres (`schema.postgres.prisma`) on Vercel via `scripts/prepare-prisma.mjs` | Postgres-only everywhere | Zero-config local dev & fast Vitest runs without requiring Docker/local Postgres, while supporting durable Neon/Supabase Postgres on Vercel. |
| **Order status simulation** | Deterministic elapsed-time calculation from `placedAt` + SSE polling fallback | Pure in-memory `setInterval` timers | Serverless functions freeze between requests; timestamp-based status catch-up works reliably across restarts and serverless invocations. |
| **Model selection** | `gemini-3.5-flash-lite` with `429` retry backoff & deterministic fallback | `gemini-helium` | `gemini-helium` timed out (>12s) on Interactions tool calls with the free-tier key, while `gemini-3.5-flash-lite` completed in ~3s/hop. |

## 8. Eval Failure Uncovered & Fixed (M6 Case Study)

During our first strict M6 evaluation run over all 40 intents (`evals/run_evals.ts`), two real bugs were caught:
1. **Allergen negation misclassified as allergen request**: Phrases like `"no peanuts"` (Intent #1) and `"without dairy"` (Intent #7) triggered the allergen-conflict detector because the phrase-matcher didn't strip negative prepositions (`no`, `without`, `free of`, `-free`) before checking restricted allergens. Fixed in `detectAllergenIntent()`.
2. **Delivery-time number parsed as item quantity**: In Intent #1 (`"...arrives in 30 minutes..."`), the regex matched `30 minutes` as `quantity = 30`, inflating the staged cart to `₹8,160` against a `₹300` max budget (`EXCEEDED_MAX_TOTAL:8160>300`). Fixed by scrubbing time (`minutes`/`mins`) and currency tokens before extracting item quantities, bringing constraint violations down to `0` across all 40 intents.
