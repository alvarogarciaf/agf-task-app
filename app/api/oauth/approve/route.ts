import { verifyIdToken } from "@/lib/firebase/admin-rest";
import {
  corsPreflightResponse,
  getOrigin,
  issueAuthorizationCode,
  jsonWithCors,
  recordOAuthDebugEvent,
  validateClientAndRedirect,
} from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get("authorization") || "";
    if (!authHeader.startsWith("Bearer ")) {
      return jsonWithCors(req, { error: "Missing Firebase ID token" }, { status: 401 });
    }
    const idToken = authHeader.slice(7).trim();
    const decoded = await verifyIdToken(idToken);

    const body = await req.json();
    const clientId = typeof body?.client_id === "string" ? body.client_id : "";
    const redirectUri = typeof body?.redirect_uri === "string" ? body.redirect_uri : "";
    const state = typeof body?.state === "string" ? body.state : "";
    const codeChallenge = typeof body?.code_challenge === "string" ? body.code_challenge : null;
    const codeChallengeMethod =
      typeof body?.code_challenge_method === "string" ? body.code_challenge_method : null;
    const scope = typeof body?.scope === "string" ? body.scope : null;
    const resource = typeof body?.resource === "string" ? body.resource : null;

    // Validate client_id and exact redirect_uri before issuing any code
    const client = await validateClientAndRedirect(clientId, redirectUri);

    const code = await issueAuthorizationCode({
      uid: decoded.uid,
      email: decoded.email ?? null,
      clientId: client.client_id,
      redirectUri: client.redirect_uri,
      codeChallenge,
      codeChallengeMethod,
      scope,
      resource,
    });

    const origin = getOrigin(req);
    const redirectUrl = new URL(client.redirect_uri);
    redirectUrl.searchParams.set("code", code);
    if (state) {
      redirectUrl.searchParams.set("state", state);
    }
    redirectUrl.searchParams.set("iss", origin);

    await recordOAuthDebugEvent("approve_ok", {
      client_id: client.client_id,
      redirect_host: redirectUrl.host,
      has_state: Boolean(state),
      state_len: state.length,
      has_challenge: Boolean(codeChallenge),
      iss: origin,
    });

    return jsonWithCors(
      req,
      { redirect_to: redirectUrl.toString() },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: any) {
    await recordOAuthDebugEvent("approve_err", {
      error: String(err?.message || "unknown"),
    });
    return jsonWithCors(
      req,
      { error: err?.message || "Authorization approval failed" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function OPTIONS(req: Request) {
  return corsPreflightResponse(req);
}
