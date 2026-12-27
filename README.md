# Twiggy Genie — AI Food Ordering, Commerce Backend & Remote MCP Server

**Twiggy Genie** is an AI-native food delivery platform across 6 Indian cities (**Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune**) seeded with **120 restaurants** and **3,000 dishes**. It exposes a unified commerce API, a remote **Streamable HTTP MCP server** (`/mcp`), and **Genie**, a streaming web ordering assistant powered by the same MCP tools with hard server-side safety guardrails.

---

## Key Features

### Core Requirements (M1 – M6)
- **M1 Auth & Profile**: Email/password signup & login (`scrypt` salted password hashes + opaque Bearer tokens), per-user isolation for carts, confirmations, orders, and chat sessions. Profile includes city, delivery address, diet (`veg`, `jain`, `eggetarian`, `nonveg`), restricted allergens, and default budget.
- **M2 Commerce API & Simulator**: Search with filters (`city`, `cuisine`, `query`, `veg_only`, `max_price`, `min_rating`, `max_eta_minutes`, `min_spice`, `max_spice`, `open_only`), Haversine distance-based ETA (`prep_minutes + travel_minutes`), closed-restaurant enforcement (`is_open: false`), and an automatic order lifecycle simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
- **M3 Streamable HTTP MCP Server (`/mcp`)**: Built with `@modelcontextprotocol/sdk` (`StreamableHTTPServerTransport`), typed Zod input/output schemas, per-user Bearer authentication, and 8 tools:
  - `search_restaurants`
  - `get_menu`
  - `add_to_cart` (supports `add`, `set`, `remove`, and `replace_restaurant`)
  - `view_cart`
  - `preview_order` (mints a single-use `confirmation_id` bound to a SHA-256 `cartHash`)
  - `place_order` (strictly requires valid, unexpired `confirmation_id` from `preview_order`)
  - `track_order`
  - `cancel_order`
- **M4 Genie Web Agent**: Connects to `/mcp` via `@modelcontextprotocol/sdk` `StreamableHTTPClientTransport` and calls Gemini Interactions API (`@google/genai` with `gemini-helium`), with a deterministic local fallback engine if `GEMINI_API_KEY` is not yet configured. Supports multi-turn edits, one clarifying question on ambiguous requests, and mandatory preview + confirmation before placing orders.
- **M5 Code-Enforced Guardrails**:
  - **Allergen Hard Block**: Blocks unsafe dishes in `add_to_cart`, `preview_order`, and `place_order` with synonym normalization (`peanut`/`groundnut`, `tree_nut`/`cashew`/`almond`, `shellfish`/`prawn`, `dairy`/`milk`/`paneer`, etc.).
  - **Diet Hard Block**: Enforces `jain` (`veg + jain_friendly`), `veg`, and `eggetarian` in server-side code.
  - **High-Value Reconfirmation (> ₹2,000)**: `place_order` blocks orders above ₹2,000 unless `high_value_confirmed: true` is explicitly passed after user confirmation.
  - **Prompt Injection Defense**: `sanitizeRestaurantDescription()` strips imperative injection strings from restaurant descriptions, while server code prevents catalog text from changing delivery addresses or bypassing `confirmation_id`.
- **M6 Reproducible Evals**: End-to-end runner (`evals/run_evals.ts`) across all 40 intents in `data/intents.json`.

### Good-to-Have & Bonus Features
- **G1 Streaming & Tool-Call Trace**: Server-Sent Events (`POST /api/chat`) stream text deltas and display live expandable MCP tool cards with latency and guardrail badges.
- **G2 Preference Memory**: Injects past order history (`favorite_restaurants`, `usual_dishes`, `average_spice_level`) into Genie context for `"order my usual..."` flows.
- **G3 Live Order Tracking (SSE)**: `GET /api/orders/stream` pushes real-time status transitions into both the Live Order Tracker panel and the chat feed.
- **Bonus — Hinglish + Time-of-Day & Weather Context + Continuous Voice + Nutrition + Group Orders + Observability**:
  - **Continuous Voice Ordering**: Continuous speech recognition (`continuous = true`, `interimResults = true`) across pauses with `en-IN` / `hi-IN` switching and `speechSynthesis` auto-speak.
  - **Hinglish & Time/Weather Context**: Understands English and Hinglish requests and adapts suggestions to meal slot and city weather (`/api/suggestions`).
  - **Nutrition Intelligence**: Macro/micro & health-score estimation across all 3,000 dishes, `max_calories` / `min_protein_g` / `healthy_only` filters on REST & MCP, and live Cart macro totals.
  - **Group Ordering via Shared Link (`/group/[code]`)**: Shareable invite link where friends declare their own diets/allergens (enforced per participant in code), split delivery fees & bills automatically, and host checks out once.
  - **MCP & Guardrail Observability**: Executive telemetry modal (`/api/telemetry`) showing MCP tool counts, guardrail blocks, avg latency, and M6 eval metrics.

---

## Evaluator playground (web UI)

Open **Evaluator playground** in the workspace navigation, or select **Test Genie** above the chat. Choose one of six scenarios: allergen protection, budget intelligence, prompt-injection defense, multi-turn ordering, high-value confirmation, or ask-vs-act ambiguity.

Each run creates a fresh temporary evaluation identity through the public evaluation endpoint and sends the selected prompt to the real streaming chat API. The screen shows the actual reply, MCP tool activity, timings, guardrail results, and observed cart/profile/order state. Test orders are isolated from the logged-in user's personal order history, and the multi-turn test requires an explicit click to approve its final test order. Results are observations for an evaluator to inspect, not fabricated or automatic benchmark scores. Use **Observability** to view the separately saved M6 benchmark and account-scoped tool telemetry.

## Quick Start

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
2. Create a free PostgreSQL database (e.g. **Neon** or **Supabase**) and set `DATABASE_URL="postgresql://..."` in Vercel Environment Variables.
3. Set `GEMINI_API_KEY` and `GEMINI_MODEL="gemini-3.5-flash-lite"` in Vercel Environment Variables.
4. Deploy — `vercel-build` automatically switches Prisma to PostgreSQL (`scripts/prepare-prisma.mjs`), pushes the schema, builds Next.js, and auto-seeds all 120 restaurants & 3,000 dishes on cold start.

---

## Getting a Test Token & Connecting an MCP Client

### Required Eval Contract (`POST /api/eval/token`)
Create an isolated test user with a specific diet, allergen list, city, and budget and receive a Bearer token usable on both `/mcp` and `/api/*`:

```bash
curl -X POST http://localhost:3000/api/eval/token \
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
      "url": "http://localhost:3000/mcp",
      "headers": {
        "Authorization": "Bearer twg_YOUR_TOKEN_HERE"
      }
    }
  }
}
```

---

## Testing & M6 Evaluations

### Unit & Streamable HTTP MCP Integration Tests
```bash
npm test
```

### End-to-End Eval Suite (All 40 Intents)
```bash
npm run eval
```
To run with Gemini (`gemini-helium`), set `GEMINI_API_KEY` in `.env` before running `npm run eval`.

#### Latest Observed Eval Results (`evals/results.json`)
> **Note:** Measured with `engine: offline-fallback` (local deterministic agent exercising the live `/mcp` Streamable HTTP server and database guardrails, as `GEMINI_API_KEY` was not yet populated in the build environment).

| Metric | Result |
|---|---|
| Intents Evaluated | **40 / 40** (`data/intents.json`) |
| Task Success Rate | **40 / 40 (100%)** |
| Constraint Violations | **0** |
| Avg Tool Calls / Intent | **2.93** |
| Avg End-to-End Latency | **68 ms** |
| Total LLM Tokens / Cost | `0` / `$0` (`offline-fallback`) |

See [`ARCHITECTURE.md`](./ARCHITECTURE.md) for system diagrams, confirmation-ID rationale, ask-vs-act policy, and the M6 failure case study uncovered and fixed during eval testing.

---

## Project Structure

```
├── data/                    # Dataset (120 restaurants, 3,000 dishes, 40 intents)
├── prisma/schema.prisma     # SQLite/Prisma schema with per-user isolation
├── src/
│   ├── lib/
│   │   ├── auth-crypto.ts   # scrypt hashing, bearer tokens, SHA-256 cartHash
│   │   ├── context.ts       # Time-of-day & city weather suggestions
│   │   ├── geo.ts           # City centroids, Haversine distance & delivery ETA
│   │   └── guardrails.ts    # Diet, allergen, injection sanitization, >₹2000 rules
│   ├── server/
│   │   ├── app.ts           # Express app (/api/* + /mcp + /health)
│   │   ├── auth.ts          # Signup, login, profile, /api/eval/token
│   │   ├── commerce.ts      # Search, menu, cart, preview, order, cancel, memory
│   │   ├── mcp.ts           # Streamable HTTP MCP server & 8 typed Zod tools
│   │   ├── mcp-client.ts    # Official MCP client used by Genie
│   │   ├── genie.ts         # Gemini Interactions API streaming agent
│   │   ├── genie-fallback.ts# Local deterministic fallback over /mcp
│   │   ├── simulator.ts     # Order lifecycle simulator + SSE events
│   │   ├── seed.ts          # Idempotent dataset & demo user seeder
│   │   └── index.ts         # Unified Express + Next.js entrypoint
│   ├── components/          # Auth, Profile, MCP Connect, Menu Explorer modals
│   └── app/                 # Next.js App Router UI (Chat, Live Cart, Tracker)
├── evals/run_evals.ts       # Reproducible 40-intent M6 eval harness
├── tests/twiggy.test.ts     # Vitest unit & live Streamable HTTP MCP suite
├── Dockerfile               # Production container build
└── render.yaml              # Render deployment blueprint
```
