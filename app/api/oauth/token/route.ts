import {
  corsPreflightResponse,
  exchangeAuthorizationCode,
  exchangeRefreshToken,
  jsonWithCors,
  recordOAuthDebugEvent,
} from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

async function parseTokenBody(req: Request): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  // Seed from URL query params first so body takes precedence
  const urlParams = new URL(req.url).searchParams;
  urlParams.forEach((v, k) => {
    out[k] = v;
  });

  const contentType = (req.headers.get("content-type") || "").toLowerCase();
  if (contentType.includes("application/json")) {
    try {
      const json = await req.json();
      if (json && typeof json === "object") {
        for (const [k, v] of Object.entries(json)) {
          if (typeof v === "string") out[k] = v;
        }
      }
      return out;
    } catch {
      return out;
    }
  }

  const text = await req.text();
  if (text) {
    const params = new URLSearchParams(text);
    params.forEach((v, k) => {
      out[k] = v;
    });
  }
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
  const contentType = req.headers.get("content-type") || "";
  const userAgent = req.headers.get("user-agent") || "";
  try {
    const body = await parseTokenBody(req);
    const basic = parseBasicAuth(req);
    const clientId = body.client_id || basic.clientId || "";
    const clientSecret = body.client_secret || basic.clientSecret || null;
    const grantType = body.grant_type || "";

    await recordOAuthDebugEvent("token_request", {
      grant_type: grantType,
      client_id: clientId,
      has_secret: Boolean(clientSecret),
      has_basic: Boolean(basic.clientId),
      has_code: Boolean(body.code),
      has_verifier: Boolean(body.code_verifier),
      has_redirect_uri: Boolean(body.redirect_uri),
      param_keys: Object.keys(body).sort().join(","),
      content_type: contentType.slice(0, 80),
      ua: userAgent.slice(0, 80),
    });

    if (grantType === "authorization_code") {
      if (!body.code) {
        await recordOAuthDebugEvent("token_err", { error: "missing_code", client_id: clientId });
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

      await recordOAuthDebugEvent("token_ok", {
        grant_type: "authorization_code",
        client_id: clientId,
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

      await recordOAuthDebugEvent("token_ok", {
        grant_type: "refresh_token",
        client_id: clientId,
      });

      return jsonWithCors(req, tokenResponse, {
        status: 200,
        headers: { "Cache-Control": "no-store", Pragma: "no-cache" },
      });
    }

    await recordOAuthDebugEvent("token_err", {
      error: `unsupported_grant_type:${grantType}`,
      client_id: clientId,
    });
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
    await recordOAuthDebugEvent("token_err", { error: msg.slice(0, 200) });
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
