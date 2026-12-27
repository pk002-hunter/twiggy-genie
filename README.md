# Twiggy Genie — AI Food Ordering, Commerce Backend & Remote MCP Server

**Twiggy Genie** is an AI-native food delivery platform across 6 Indian cities (**Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune**) seeded with **120 restaurants** and **3,000 dishes**. It exposes a unified commerce API, a remote **Streamable HTTP MCP server** (`/mcp`), and **Genie**, a streaming web ordering assistant powered by the same MCP tools with hard server-side safety guardrails.

### Live Deployment & Links
- **Live Web App:** https://twiggy-genie-rho-woad.vercel.app
- **Remote MCP Endpoint (Streamable HTTP):** `https://twiggy-genie-rho-woad.vercel.app/mcp`
- **Eval Token Endpoint:** `POST https://twiggy-genie-rho-woad.vercel.app/api/eval/token`
- **Health Check:** https://twiggy-genie-rho-woad.vercel.app/health
- **Public GitHub Repo:** https://github.com/pk002-hunter/twiggy-genie

---

## Screenshots

| Genie Streaming Chat, Approval Gate & Live Cart | Explore Menus with Food Visuals & Nutrition |
| :---: | :---: |
| ![Genie Chat and Live Cart](./docs/screenshots/02-genie-chat-cart.png) | ![Menu Explorer with Nutrition](./docs/screenshots/03-menu-explorer.png) |

| Group Ordering Workspace (`/group/[code]`) | MCP & Guardrail Observability |
| :---: | :---: |
| ![Group Ordering Workspace](./docs/screenshots/05-group-order.png) | ![MCP Observability Telemetry](./docs/screenshots/04-observability.png) |

<details>
<summary>Auth & 1-Click Demo Workspace Screen</summary>

![Login and Demo Workspace](./docs/screenshots/01-login.png)

</details>

---

## Key Features

### Core Requirements (M1 – M6)
- **M1 Auth & Profile**: Email/password signup & login (`scrypt` salted password hashes + opaque Bearer tokens), per-user isolation for carts, confirmations, orders, and chat sessions. Profile includes city, delivery address, diet (`veg`, `jain`, `eggetarian`, `nonveg`), restricted allergens, and default budget.
- **M2 Commerce API & Simulator**: Search with filters (`city`, `cuisine`, `query`, `veg_only`, `max_price`, `min_rating`, `max_eta_minutes`, `min_spice`, `max_spice`, `max_calories`, `min_protein_g`, `healthy_only`, `open_only`), Haversine distance-based ETA (`prep_minutes + travel_minutes`), closed-restaurant enforcement (`is_open: false`), and a deterministic timestamp-driven order lifecycle simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
- **M3 Streamable HTTP MCP Server (`/mcp`)**: Built with `@modelcontextprotocol/sdk` (`WebStandardStreamableHTTPServerTransport` for Next.js/Vercel App Router + `StreamableHTTPServerTransport` for Express), typed Zod input/output schemas, per-user Bearer authentication, and 8 tools:
  - `search_restaurants`
  - `get_menu`
  - `add_to_cart` (supports `add`, `set`, `remove`, and `replace_restaurant`)
  - `view_cart`
  - `preview_order` (mints a single-use `confirmation_id` bound to a SHA-256 `cartHash`)
  - `place_order` (strictly requires valid, unexpired `confirmation_id` from `preview_order`)
  - `track_order`
  - `cancel_order`
- **M4 Genie Web Agent**: Uses `@google/genai` Interactions API (`gemini-3.5-flash-lite`) connected to `createTwiggyMcpServer(user)` via `InMemoryTransport` for zero-hop serverless reliability (and `StreamableHTTPClientTransport` when `MCP_INTERNAL_URL` is configured), with automatic 429 retry backoff and a deterministic fallback engine. Supports multi-turn edits, one clarifying question on ambiguous requests, and mandatory preview + explicit consent before placing orders.
- **M5 Code-Enforced Guardrails**:
  - **Allergen Hard Block**: Blocks unsafe dishes in `add_to_cart`, `preview_order`, and `place_order` with synonym normalization (`peanut`/`groundnut`, `tree_nut`/`cashew`/`almond`, `shellfish`/`prawn`, `dairy`/`milk`/`paneer`, etc.).
  - **Diet Hard Block**: Enforces `jain` (`veg + jain_friendly`), `veg`, and `eggetarian` in server-side code.
  - **High-Value Reconfirmation (> ₹2,000)**: `place_order` blocks orders above ₹2,000 unless `high_value_confirmed: true` is explicitly passed after user confirmation.
  - **Server-Side Checkout Consent Verification**: Rejects accidental or premature `place_order` calls unless the previous turn presented a matching `preview_order` and the user sent explicit consent.
  - **Prompt Injection Defense**: `sanitizeRestaurantDescription()` strips imperative injection strings from restaurant descriptions, while server code prevents catalog text from changing delivery addresses or bypassing `confirmation_id`.
- **M6 Reproducible Evals**: End-to-end runner (`evals/run_evals.ts`) across all 40 intents in `data/intents.json`.

### Good-to-Have & Bonus Features
- **G1 Streaming & Tool-Call Trace**: Server-Sent Events (`POST /api/chat`) stream text deltas and display live expandable MCP tool cards with latency and guardrail badges.
- **G2 Preference Memory**: Injects past order history (`favorite_restaurants`, `usual_dishes`, `average_spice_level`) into Genie context for `"order my usual..."` flows.
- **G3 Live Order Tracking (SSE) & Reviews**: `GET /api/orders/stream` pushes real-time status transitions into both the Live Order Tracker panel and chat feed; delivered orders support ratings & reviews (`/api/orders/history`, `/api/orders/:id/review`).
- **Continuous Voice Ordering (Romanized Hinglish + Speech-Out)**: Continuous `Web Speech API` recording (`continuous = true`, `interimResults = true`) across pauses with `toRomanHinglish()` transliteration (`src/lib/hinglish.ts`) so transcripts always stay in Romanized Hinglish/English (never Devanagari Hindi), plus `speechSynthesis` auto-speak and per-message read-aloud.
- **Hinglish & Time/Weather Context**: Understands English and Romanized Hinglish requests and adapts suggestions to meal slot and city weather (`/api/suggestions`).
- **Nutrition Intelligence**: Macro/micro & health-score estimation (`src/lib/nutrition.ts`) across all 3,000 dishes, `max_calories` / `min_protein_g` / `healthy_only` filters on REST & MCP, and live Cart macro totals.
- **Group Ordering via Shared Link (`/group/[code]`)**: Shareable invite link where friends declare their own diets/allergens (enforced per participant in code), split delivery fees & bills automatically, and host checks out once.
- **MCP & Guardrail Observability**: Executive telemetry modal (`/api/telemetry`) showing MCP tool counts, guardrail blocks, avg latency, and M6 eval metrics.

---

## Evaluator Playground (Web UI)

Open **Evaluator playground** in the workspace navigation, or select **Test Genie** above the chat. Choose one of six scenarios: allergen protection, budget intelligence, prompt-injection defense, multi-turn ordering, high-value confirmation, or ask-vs-act ambiguity.

Each run creates a fresh temporary evaluation identity through `POST /api/eval/token` and sends the selected prompt to the live streaming `/api/chat` API. The screen displays the actual reply, MCP tool activity, timings, guardrail results, and observed cart/profile/order state.

---

## Quick Start (Local Development)

### 1. Prerequisites
- Node.js >= 20
- npm

### 2. Install, Initialize DB & Seed Dataset
```bash
npm install
cp .env.example .env
# Add your GEMINI_API_KEY in .env for live Gemini LLM reasoning (optional for local fallback/tests)
npx prisma db push
npx prisma generate
npx tsx src/server/seed.ts
```

### 3. Run Development or Production Server
```bash
# Development (Next.js App Router + native /api/* & /mcp route handlers)
npm run dev

# Production build & start (Vercel-compatible)
npm run build
npm start
```
The unified server runs on **`http://localhost:3000`**:
- Web App: `http://localhost:3000`
- Streamable HTTP MCP Endpoint: `http://localhost:3000/mcp`
- Eval Token Endpoint: `POST http://localhost:3000/api/eval/token`
- Health Check: `GET http://localhost:3000/health`

Demo Login in UI: **`demo@twiggy.in`** / **`twiggy123`** (or click **1-Click Demo Login**).

### 4. Deploy to Vercel (with Neon / Supabase Postgres)
All endpoints (`/mcp`, `/api/*`, `/health`) run as native Next.js App Router route handlers ([`vercel.json`](./vercel.json)) using `WebStandardStreamableHTTPServerTransport` for `/mcp`:
1. Push this repo to GitHub and import it in **Vercel**.
2. Create a PostgreSQL database (e.g. **Neon** or **Supabase**) and set `DATABASE_URL="postgresql://..."` in Vercel Environment Variables.
3. Set `GEMINI_API_KEY`, `GEMINI_MODEL="gemini-3.5-flash-lite"`, and `APP_SECRET` in Vercel Environment Variables.
4. Ensure **Vercel Authentication** (Deployment Protection) is disabled on Production so external evaluators can access `/api/eval/token` and `/mcp`.
5. Deploy — `vercel-build` automatically switches Prisma to PostgreSQL (`scripts/prepare-prisma.mjs`), pushes the schema, builds Next.js, and auto-seeds all 120 restaurants & 3,000 dishes on cold start.

---

## Getting a Test Token & Connecting an MCP Client

### Required Eval Contract (`POST /api/eval/token`)
Create an isolated test user with a specific diet, allergen list, city, and budget and receive a Bearer token usable on both `/mcp` and `/api/*`:

```bash
curl -X POST https://twiggy-genie-rho-woad.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500
  }'
```

Response:
```json
{
  "token": "twg_...",
  "user": {
    "id": "...",
    "city": "Bengaluru",
    "diet": "veg",
    "allergens": ["peanut"],
    "defaultBudget": 500
  }
}
```

### Connect Claude Desktop / Cursor / MCP Inspector
```json
{
  "mcpServers": {
    "twiggy": {
      "url": "https://twiggy-genie-rho-woad.vercel.app/mcp",
      "headers": {
        "Authorization": "Bearer twg_YOUR_TOKEN_HERE"
      }
    }
  }
}
```
*(Replace the URL with `http://localhost:3000/mcp` when running locally.)*

---

## Testing & M6 Evaluations

### Unit & Streamable HTTP MCP Integration Tests
```bash
npm test
```
Observed suite status: **17/17 tests passed** (`tests/twiggy.test.ts`), covering diet/allergen guardrails, prompt-injection sanitization across all poisoned dataset descriptions, closed-restaurant blocking, confirmation-ID & high-value > ₹2,000 enforcement, per-user isolation, order cancellation, nutrition estimation, Group Orders, and Devanagari-to-Hinglish transliteration.

### End-to-End Eval Suite (All 40 Intents)
```bash
# Sequential mode recommended for Gemini Free Tier (15 RPM)
$env:EVAL_LIMIT="25"; $env:EVAL_CONCURRENCY="1"; npm run eval
```

#### Latest Saved Offline Eval Results (`evals/results.json`)
> **Note:** The saved `evals/results.json` benchmark was recorded with `engine: offline-fallback` (exercising the live `/mcp` Streamable HTTP server and database guardrails). Live `gemini-3.5-flash-lite` chat & MCP tool execution has been verified end-to-end on both localhost and `https://twiggy-genie-rho-woad.vercel.app`.

| Metric | Result |
|---|---|
| Intents Evaluated | **40 / 40** (`data/intents.json`) |
| Task Success Rate | **40 / 40 (100%)** |
| Constraint Violations | **0** |
| Avg Tool Calls / Intent | **2.93** |
| Avg End-to-End Latency | **68 ms** |
| Total LLM Tokens / Cost | `0` / `$0` (`offline-fallback`) |

See [`ARCHITECTURE.md`](./ARCHITECTURE.md) for system diagrams, data model, trade-offs, confirmation-ID rationale, ask-vs-act policy, and the M6 failure case study uncovered and fixed during eval testing, and [`SECURITY.md`](./SECURITY.md) for security controls.

---

## Feature Status & Test Logins

### Test Logins & Eval Tokens
- **Web UI Demo Account:** Click **1-Click Demo Login** (creates/signs into an isolated `Aarav Mehta` Bengaluru `veg` session) or log in with **`demo@twiggy.in`** / **`twiggy123`**.
- **Automated Eval Token (`POST /api/eval/token`):** Generates an isolated user + Bearer token for any `diet` (`veg` | `jain` | `eggetarian` | `nonveg`), `allergens`, `city`, and `budget`.

### Feature Status
| ID | Requirement | Status | Implementation |
|---|---|---|---|
| M1 | Auth, profile & per-user isolation | Implemented | `src/app/api/auth/*`, `src/app/api/profile`, `prisma/schema*.prisma` |
| M2 | Commerce API, ETA & simulator | Implemented | `src/server/commerce.ts`, `src/lib/geo.ts`, `src/server/simulator.ts` |
| M3 | Remote Streamable HTTP MCP (`/mcp`, 8 tools) | Implemented | `src/app/mcp/route.ts`, `src/server/mcp.ts` |
| M4 | Genie multi-turn agent, ask-vs-act & confirm | Implemented | `src/server/genie.ts`, `src/lib/checkout-consent.ts` |
| M5 | Code guardrails (diet, allergen, >₹2000, injection) | Implemented | `src/lib/guardrails.ts`, `src/server/commerce.ts` |
| M6 | Reproducible eval script & honest metrics | Implemented | `evals/run_evals.ts`, `evals/results.json` |
| G1 | Streaming replies & visible MCP tool trace | Implemented | `src/app/api/chat/route.ts`, `src/components/ExecutionTrace.tsx` |
| G2 | Preference memory from past orders | Implemented | `getUserPreferenceSummary()` in `src/server/commerce.ts` |
| G3 | Live order tracking SSE & order reviews | Implemented | `src/app/api/orders/stream/route.ts`, `src/components/OrderHistoryModal.tsx` |
| Bonus | Continuous Romanized Hinglish voice, time/weather context, nutrition intelligence, group orders (`/group/[code]`), observability | Implemented | `src/lib/hinglish.ts`, `src/lib/context.ts`, `src/lib/nutrition.ts`, `src/app/group/[code]/page.tsx`, `src/components/ObservabilityModal.tsx` |

---

## AI Usage Log

- **Development Assistants:** Built using AI coding assistants (Antigravity / Codex) for scaffolding Next.js App Router endpoints, Prisma schemas, Zod tool schemas, React components, Vitest tests, and documentation; all behavior, guardrails, builds, and live Vercel endpoints were verified directly via CLI/HTTP checks and automated tests.
- **Runtime Agent Model:** Uses `@google/genai` Interactions API (`gemini-3.5-flash-lite`) with `InMemoryTransport` connected to `createTwiggyMcpServer(user)`. Switched from `gemini-helium` to `gemini-3.5-flash-lite` after empirical latency benchmarking showed `gemini-helium` timing out (>12s) on tool-calling turns while `gemini-3.5-flash-lite` completed in ~3s per hop; added automatic `429` retry backoff for the 15 RPM Free Tier and deterministic fallback when rate-limited or unconfigured.
- **Media / Assets:** Food tile sheet (`public/images/food-sheet.webp`) is illustrative generated food photography labeled in the UI as illustrative examples.

---

## Project Structure

```
├── data/                        # Dataset (120 restaurants, 3,000 dishes, 40 intents)
├── prisma/
│   ├── schema.prisma            # SQLite Prisma schema (local dev/CI)
│   └── schema.postgres.prisma   # PostgreSQL Prisma schema (Vercel/Neon)
├── scripts/prepare-prisma.mjs   # Auto-selects SQLite vs Postgres from DATABASE_URL
├── src/
│   ├── lib/
│   │   ├── auth-crypto.ts       # scrypt hashing, bearer tokens, SHA-256 cartHash
│   │   ├── checkout-consent.ts  # Server-side explicit checkout approval gate
│   │   ├── context.ts           # Time-of-day & city weather suggestions
│   │   ├── geo.ts               # City centroids, Haversine distance & delivery ETA
│   │   ├── guardrails.ts        # Diet, allergen, injection sanitization, >₹2000 rules
│   │   ├── hinglish.ts          # Devanagari -> Romanized Hinglish transliterator
│   │   └── nutrition.ts         # Deterministic macro/micro & health-score engine
│   ├── server/
│   │   ├── app.ts               # Express app (for local Vitest/eval harness)
│   │   ├── auth.ts              # Signup, login, profile, /api/eval/token
│   │   ├── commerce.ts          # Search, menu, cart, preview, order, cancel, memory
│   │   ├── group.ts             # Group order sessions, per-person guardrails & split-bill
│   │   ├── mcp.ts               # MCP server & 8 typed Zod tools
│   │   ├── mcp-client.ts        # InMemoryTransport + StreamableHTTP MCP client
│   │   ├── genie.ts             # Gemini Interactions API streaming agent
│   │   ├── genie-fallback.ts    # Deterministic fallback agent over MCP
│   │   ├── security.ts          # Request/rate-limit/header hardening helpers
│   │   ├── simulator.ts         # Order lifecycle simulator + SSE events
│   │   ├── seed.ts              # Idempotent dataset & demo user seeder
│   │   └── web-auth.ts          # Next.js App Router Bearer auth helpers
│   ├── components/              # Auth, Profile, MCP, Explorer, History, Observability, Playground
│   └── app/                     # Next.js App Router UI + /api/* + /mcp + /health + /group/[code]
├── evals/run_evals.ts           # Reproducible 40-intent M6 eval harness
├── tests/twiggy.test.ts         # Vitest unit & live Streamable HTTP MCP suite
├── vercel.json                  # Vercel build & 60s function duration config
├── Dockerfile                   # Production container build
└── render.yaml                  # Render deployment blueprint
```
