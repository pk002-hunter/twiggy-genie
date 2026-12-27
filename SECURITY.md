# Twiggy Genie — Round 2 security

## Security controls

- Authentication: bearer credentials are random 192-bit values, stored as SHA-256 digests; normal sessions expire after seven days, evaluator/demo sessions after 24 hours. Logout revokes the current credential. Legacy non-expired tokens migrate to digests when used; shared demo-template credentials are rejected. New accounts use salted scrypt password hashes and require at least ten characters.
- Authorization: account-scoped carts, chat sessions, order tracking, reviews, and cancellation. The publicly shared group response does not expose the host's address or participants' allergy lists to guests. Only an authenticated host may finalize a group order.
- Checkout: the latest preview is bound to the authenticated user's cart; changes to the cart or profile invalidate it. Serializable transactions recheck prices, current diet/allergens, restaurant status and high-value confirmation, then claim the confirmation once and create the order atomically. Group checkout also requires the displayed total at its web endpoint.
- AI agent: restaurant descriptions remain untrusted data. In the chat agent (including offline fallback), order placement requires an affirmative user message and a successful preview from the preceding assistant turn in that same owned session; high-value orders require explicit high-value or amount confirmation. The eight standalone MCP tools continue to follow the evaluator's documented protocol.
- Network: bearer tokens travel in Authorization headers, not URL parameters. The browser stores its credential in sessionStorage rather than persistent localStorage. The live order stream is authenticated, bounded, and periodically revalidates the credential. MCP rejects unapproved browser origins. Internal MCP calls use configured deployment URLs rather than an incoming Host header. Security headers, request throttles, and bounded input validation reduce common abuse paths.

## Configuration

- `MCP_INTERNAL_URL`: trusted internal MCP endpoint if different from the default local `http://127.0.0.1:3000/mcp` or the Vercel deployment URL. Never set it from user input.
- `APP_ORIGIN`: allowed web app origin (scheme, host, optional port; no path or trailing slash), particularly for a custom deployment domain.
- `MCP_ALLOWED_ORIGINS`: optional comma-separated additional trusted browser origins, e.g. for an authorized MCP Inspector. Native clients with no Origin still need a valid bearer credential.
- `TRUST_PROXY=true`: only configure when the deployment has a trusted reverse proxy that overwrites forwarded client-address headers. The Vercel path uses the platform's forwarded client address. Otherwise the Next.js limiter falls back to a shared anonymous bucket.

## Evaluation and production boundaries

`POST /api/eval/token` remains intentionally callable without login, subject to rate limiting. Evaluation identities remain isolated. Existing tool names and catalog IDs are unchanged. The standalone MCP `place_order` contract accepts a valid confirmation ID and the high-value flag; it does not independently see a user's chat message. The chat agent adds its own consent gate.

This is application hardening, not a penetration-test certification. For public production: enforce HTTPS, use a shared distributed rate limiter/bot defense, rotate secrets, expire/delete old evaluator records and legacy tokens, monitor authentication failures, consider verified accounts/MFA and HttpOnly cookie sessions for browser access, and enforce a full nonce-based CSP after testing Next.js scripts. Shared group links still grant collaboration access; participants are self-declared rather than separately authenticated, so distribute links only to intended members. The process-local limits are not a substitute for a shared WAF or Redis limiter on multiple instances.

## Verification

Run `npx tsc --noEmit` and `npm test` after generating the Prisma client for the configured database. For local testing, use a dedicated SQLite database (`DATABASE_URL=file:...`) and `npx prisma db push --skip-generate`; never point destructive setup or integration tests at production. The test suite exercises authentication, token hashing/expiration/revocation, origin rejection, security headers, order ownership, replay prevention, high-value guardrails, demo isolation, group privacy, private reviews and the exact MCP tool list.
