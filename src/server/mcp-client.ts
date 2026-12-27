import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

export interface McpToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpCallResult {
  ok: boolean;
  data: unknown;
  rawText: string;
  durationMs: number;
}

export async function withMcpClient<T>(
  bearerToken: string,
  fn: (client: Client) => Promise<T>,
  explicitMcpUrl?: string
): Promise<T> {
  const port = Number(process.env.PORT || 3000);
  const vercelHost = process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}/mcp` : undefined;
  const mcpUrl = new URL(
    explicitMcpUrl || process.env.MCP_INTERNAL_URL || vercelHost || `http://127.0.0.1:${port}/mcp`
  );

  const transport = new StreamableHTTPClientTransport(mcpUrl, {
    requestInit: {
      headers: {
        Authorization: `Bearer ${bearerToken}`,
      },
    },
  });

  const client = new Client({
    name: "twiggy-genie-agent",
    version: "1.0.0",
  });

  await client.connect(transport);
  try {
    return await fn(client);
  } finally {
    await client.close().catch(() => {});
    await transport.close().catch(() => {});
  }
}

export async function callMcpTool(
  client: Client,
  name: string,
  args: Record<string, unknown>
): Promise<McpCallResult> {
  const start = Date.now();
  const result = await client.callTool({ name, arguments: args });
  const durationMs = Date.now() - start;

  const content = Array.isArray(result.content) ? result.content : [];
  const textPart = content.find(
    (c): c is { type: "text"; text: string } =>
      typeof c === "object" && c !== null && c.type === "text" && typeof c.text === "string"
  );
  const rawText = textPart?.text ?? JSON.stringify(result.structuredContent ?? {});

  let parsed: unknown = result.structuredContent ?? rawText;
  if (!result.structuredContent && rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = rawText;
    }
  }

  return {
    ok: !result.isError,
    data: parsed,
    rawText,
    durationMs,
  };
}
