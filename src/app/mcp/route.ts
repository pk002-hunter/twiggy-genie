import { NextResponse } from "next/server";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { authenticateBearerToken } from "@/server/auth";
import { extractBearerFromWebRequest } from "@/server/web-auth";
import { createTwiggyMcpServer } from "@/server/mcp";
import { isAllowedMcpOrigin, webRateLimit, LIMITS, webClientKey } from "@/server/security";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const CORS_HEADERS = {
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Accept, mcp-session-id",
  "Access-Control-Expose-Headers": "mcp-session-id",
};

function corsHeaders(req: Request) {
  const origin = req.headers.get("origin");
  return { ...CORS_HEADERS, ...(origin && isAllowedMcpOrigin(origin) ? { "Access-Control-Allow-Origin": origin } : {}), Vary: "Origin", "Cache-Control": "no-store" };
}

function withCors(res: Response, req: Request): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(corsHeaders(req))) {
    headers.set(k, v);
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export async function OPTIONS(req: Request) {
  if (!isAllowedMcpOrigin(req.headers.get("origin"))) return new Response(null, { status: 403 });
  return new Response(null, { status: 204, headers: corsHeaders(req) });
}

async function handleMcp(req: Request): Promise<Response> {
  if (!isAllowedMcpOrigin(req.headers.get("origin"))) return NextResponse.json({ error: "FORBIDDEN_ORIGIN" }, { status: 403 });
  const ipLimited = webRateLimit("mcp-ip", webClientKey(req), { count: 1200, window: 60_000 });
  if (ipLimited) return ipLimited;
  const token = extractBearerFromWebRequest(req);
  if (!token) {
    return NextResponse.json(
      { jsonrpc: "2.0", error: { code: -32001, message: "Unauthorized: Bearer token required." }, id: null },
      { status: 401, headers: CORS_HEADERS }
    );
  }

  const user = await authenticateBearerToken(token);
  if (!user) {
    return NextResponse.json(
      { jsonrpc: "2.0", error: { code: -32001, message: "Unauthorized: Invalid or expired bearer token." }, id: null },
      { status: 401, headers: CORS_HEADERS }
    );
  }
  const limited = webRateLimit("mcp", user.id, LIMITS.mcp);
  if (limited) return limited;
  if (Number(req.headers.get("content-length")) > 131072) return NextResponse.json({ error: "PAYLOAD_TOO_LARGE" }, { status: 413 });

  // Normalize Accept: */* on POST so curl/fetch callers work smoothly with Streamable HTTP
  let normalizedReq = req;
  if (req.method === "POST") {
    const accept = req.headers.get("accept") ?? "";
    if (!accept || accept === "*/*") {
      const headers = new Headers(req.headers);
      headers.set("accept", "application/json, text/event-stream");
      normalizedReq = new Request(req.url, {
        method: req.method,
        headers,
        body: req.body,
        // @ts-expect-error duplex required by Node/Web Request when forwarding stream body
        duplex: "half",
      });
    }
  }

  const server = createTwiggyMcpServer(user);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    const response = await transport.handleRequest(normalizedReq);
    return withCors(response, req);
  } catch (err) {
    console.error("MCP request error:", err);
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        error: {
          code: -32603,
          message: "Internal MCP server error",
        },
        id: null,
      },
      { status: 500, headers: CORS_HEADERS }
    );
  }
}

export async function GET(req: Request) {
  return handleMcp(req);
}

export async function POST(req: Request) {
  return handleMcp(req);
}

export async function DELETE(req: Request) {
  return handleMcp(req);
}
