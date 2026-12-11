import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { NextResponse } from "next/server";
import { createTaskerMcpServer } from "@/lib/mcp/server";
import {
  corsPreflightResponse,
  getCorsHeaders,
  getOrigin,
  recordOAuthDebugEvent,
  verifyMcpAccessToken,
  type VerifiedMcpAuth,
} from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function unauthorizedResponse(req: Request, errorDescription: string): NextResponse {
  const origin = getOrigin(req);
  const resourceMetadataUrl = `${origin}/.well-known/oauth-protected-resource/mcp`;
  return NextResponse.json(
    {
      error: "unauthorized",
      error_description: errorDescription,
    },
    {
      status: 401,
      headers: {
        ...getCorsHeaders(req),
        "WWW-Authenticate": `Bearer realm="tasker-agf", resource_metadata="${resourceMetadataUrl}"`,
        "Cache-Control": "no-store",
      },
    }
  );
}

async function authenticateMcpRequest(req: Request): Promise<VerifiedMcpAuth | null> {
  const authHeader = req.headers.get("authorization") || "";
  if (!authHeader.toLowerCase().startsWith("bearer ")) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  return verifyMcpAccessToken(token);
}

function withCors(req: Request, res: Response): Response {
  const headers = new Headers(res.headers);
  const cors = getCorsHeaders(req);
  for (const [k, v] of Object.entries(cors)) {
    headers.set(k, v);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

export async function POST(req: Request) {
  const auth = await authenticateMcpRequest(req);
  if (!auth) {
    await recordOAuthDebugEvent("mcp_401", {
      has_auth_header: Boolean(req.headers.get("authorization")),
      ua: (req.headers.get("user-agent") || "").slice(0, 80),
    });
    return unauthorizedResponse(req, "Valid OAuth Bearer token required.");
  }

  let parsedBody: unknown;
  try {
    parsedBody = await req.json();
  } catch {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        error: { code: -32700, message: "Parse error: invalid JSON body" },
        id: null,
      },
      { status: 400, headers: getCorsHeaders(req) }
    );
  }

  const rpcMethod =
    parsedBody && typeof parsedBody === "object" && "method" in parsedBody
      ? String((parsedBody as any).method)
      : "batch_or_unknown";
  await recordOAuthDebugEvent("mcp_post", {
    client_id: auth.clientId,
    rpc_method: rpcMethod,
  });

  // Ensure Accept header satisfies StreamableHTTPServerTransport's strict check
  // even for clients that only send `Accept: application/json` or `*/*`.
  const normalizedHeaders = new Headers(req.headers);
  const accept = normalizedHeaders.get("accept") || "";
  if (!accept.includes("application/json") || !accept.includes("text/event-stream")) {
    normalizedHeaders.set("accept", "application/json, text/event-stream");
  }
  const normalizedReq = new Request(req.url, {
    method: "POST",
    headers: normalizedHeaders,
  });

  const server = createTaskerMcpServer(auth.uid);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    const response = await transport.handleRequest(normalizedReq, {
      parsedBody,
      authInfo: {
        token: auth.token,
        clientId: auth.clientId,
        scopes: auth.scopes,
        extra: { uid: auth.uid, email: auth.email },
      },
    });
    return withCors(req, response);
  } catch (err: any) {
    console.error("[MCP] Request handling error:", err);
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        error: {
          code: -32603,
          message: err?.message || "Internal MCP server error",
        },
        id: null,
      },
      { status: 500, headers: getCorsHeaders(req) }
    );
  } finally {
    await transport.close().catch(() => {});
    await server.close().catch(() => {});
  }
}

export async function GET(req: Request) {
  const auth = await authenticateMcpRequest(req);
  if (!auth) {
    return unauthorizedResponse(req, "Valid OAuth Bearer token required.");
  }
  // Stateless Streamable HTTP MCP server does not open standalone SSE GET streams
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message: "Method not allowed: this MCP endpoint operates in stateless POST mode.",
      },
      id: null,
    },
    {
      status: 405,
      headers: {
        ...getCorsHeaders(req),
        Allow: "POST, DELETE, OPTIONS",
      },
    }
  );
}

export async function DELETE(req: Request) {
  const auth = await authenticateMcpRequest(req);
  if (!auth) {
    return unauthorizedResponse(req, "Valid OAuth Bearer token required.");
  }
  return new NextResponse(null, {
    status: 204,
    headers: getCorsHeaders(req),
  });
}

export async function OPTIONS(req: Request) {
  return corsPreflightResponse(req);
}
