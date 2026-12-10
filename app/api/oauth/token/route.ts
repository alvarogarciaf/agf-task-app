import {
  corsPreflightResponse,
  exchangeAuthorizationCode,
  exchangeRefreshToken,
  jsonWithCors,
} from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

async function parseTokenBody(req: Request): Promise<Record<string, string>> {
  const contentType = (req.headers.get("content-type") || "").toLowerCase();
  if (contentType.includes("application/json")) {
    const json = await req.json();
    const out: Record<string, string> = {};
    if (json && typeof json === "object") {
      for (const [k, v] of Object.entries(json)) {
        if (typeof v === "string") out[k] = v;
      }
    }
    return out;
  }

  const text = await req.text();
  const params = new URLSearchParams(text);
  const out: Record<string, string> = {};
  params.forEach((v, k) => {
    out[k] = v;
  });
  return out;
}

function parseBasicAuth(req: Request): { clientId?: string; clientSecret?: string } {
  const auth = req.headers.get("authorization");
  if (!auth || !auth.toLowerCase().startsWith("basic ")) return {};
  try {
    const decoded = Buffer.from(auth.slice(6).trim(), "base64").toString("utf-8");
    const colonIdx = decoded.indexOf(":");
    if (colonIdx === -1) return { clientId: decodeURIComponent(decoded) };
    return {
      clientId: decodeURIComponent(decoded.slice(0, colonIdx)),
      clientSecret: decodeURIComponent(decoded.slice(colonIdx + 1)),
    };
  } catch {
    return {};
  }
}

export async function POST(req: Request) {
  try {
    const body = await parseTokenBody(req);
    const basic = parseBasicAuth(req);
    const clientId = body.client_id || basic.clientId || "";
    const clientSecret = body.client_secret || basic.clientSecret || null;
    const grantType = body.grant_type || "";

    if (grantType === "authorization_code") {
      if (!body.code) {
        return jsonWithCors(
          req,
          { error: "invalid_request", error_description: "Missing authorization code" },
          { status: 400, headers: { "Cache-Control": "no-store", Pragma: "no-cache" } }
        );
      }

      const tokenResponse = await exchangeAuthorizationCode({
        code: body.code,
        clientId,
        clientSecret,
        redirectUri: body.redirect_uri || null,
        codeVerifier: body.code_verifier || null,
      });

      return jsonWithCors(req, tokenResponse, {
        status: 200,
        headers: { "Cache-Control": "no-store", Pragma: "no-cache" },
      });
    }

    if (grantType === "refresh_token") {
      if (!body.refresh_token) {
        return jsonWithCors(
          req,
          { error: "invalid_request", error_description: "Missing refresh_token" },
          { status: 400, headers: { "Cache-Control": "no-store", Pragma: "no-cache" } }
        );
      }

      const tokenResponse = await exchangeRefreshToken({
        refreshToken: body.refresh_token,
        clientId: clientId || null,
        clientSecret,
      });

      return jsonWithCors(req, tokenResponse, {
        status: 200,
        headers: { "Cache-Control": "no-store", Pragma: "no-cache" },
      });
    }

    return jsonWithCors(
      req,
      {
        error: "unsupported_grant_type",
        error_description: `Unsupported grant_type: ${grantType}`,
      },
      { status: 400, headers: { "Cache-Control": "no-store", Pragma: "no-cache" } }
    );
  } catch (err: any) {
    const msg = String(err?.message || "Token exchange failed");
    const isClientErr = msg.startsWith("invalid_client");
    return jsonWithCors(
      req,
      {
        error: isClientErr ? "invalid_client" : "invalid_grant",
        error_description: msg.replace(/^(invalid_client|invalid_grant):\s*/i, ""),
      },
      {
        status: isClientErr ? 401 : 400,
        headers: { "Cache-Control": "no-store", Pragma: "no-cache" },
      }
    );
  }
}

export async function OPTIONS(req: Request) {
  return corsPreflightResponse(req);
}
