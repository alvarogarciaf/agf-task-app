import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import {
  firestoreDelete,
  firestoreGet,
  firestoreSet,
} from "@/lib/firebase/admin-rest";

export const OAUTH_SCOPES = ["mcp:read", "mcp:write"] as const;
export const DEFAULT_SCOPE = "mcp:read mcp:write";

const AUTH_CODE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const ACCESS_TOKEN_TTL_SEC = 7 * 24 * 60 * 60; // 7 days
const REFRESH_TOKEN_TTL_SEC = 180 * 24 * 60 * 60; // 180 days

const CLIENTS_COL = "mcp_oauth_clients";
const CODES_COL = "mcp_oauth_codes";
const TOKENS_COL = "mcp_oauth_tokens";

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function sha256Base64Url(value: string): string {
  return createHash("sha256").update(value).digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Resolves the canonical public origin for the incoming request.
 * Honors Vercel / reverse-proxy forwarded headers so localhost and custom
 * production domains both work automatically.
 */
export function getOrigin(req: Request): string {
  const forwardedHost = req.headers.get("x-forwarded-host");
  const forwardedProto = req.headers.get("x-forwarded-proto");
  if (forwardedHost) {
    const host = forwardedHost.split(",")[0].trim();
    const proto = (forwardedProto?.split(",")[0].trim()) || (host.startsWith("localhost") ? "http" : "https");
    return `${proto}://${host}`.replace(/\/$/, "");
  }
  const host = req.headers.get("host");
  if (host) {
    const proto = host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https";
    return `${proto}://${host}`.replace(/\/$/, "");
  }
  return new URL(req.url).origin.replace(/\/$/, "");
}

export function getCorsHeaders(req?: Request): Record<string, string> {
  const origin = req?.headers.get("origin");
  return {
    "Access-Control-Allow-Origin": origin || "*",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers":
      "Authorization, Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version",
    "Access-Control-Expose-Headers": "Mcp-Session-Id, WWW-Authenticate",
    Vary: "Origin",
  };
}

export function corsPreflightResponse(req: Request): NextResponse {
  return new NextResponse(null, { status: 204, headers: getCorsHeaders(req) });
}

export function jsonWithCors(
  req: Request,
  body: unknown,
  init?: { status?: number; headers?: Record<string, string> }
): NextResponse {
  return NextResponse.json(body, {
    status: init?.status ?? 200,
    headers: {
      ...getCorsHeaders(req),
      ...(init?.headers ?? {}),
    },
  });
}

// ── Metadata Builders ───────────────────────────────────────────────────

export function buildProtectedResourceMetadata(origin: string, resourcePath: string = "/mcp") {
  const normalizedPath = resourcePath.startsWith("/") ? resourcePath : `/${resourcePath}`;
  return {
    resource: `${origin}${normalizedPath}`,
    authorization_servers: [origin],
    bearer_methods_supported: ["header"],
    scopes_supported: [...OAUTH_SCOPES],
    resource_name: "Tasker AGF MCP",
  };
}

export function buildAuthorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    revocation_endpoint: `${origin}/api/oauth/revoke`,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    code_challenge_methods_supported: ["S256"],
    scopes_supported: [...OAUTH_SCOPES],
    authorization_response_iss_parameter_supported: true,
    client_id_metadata_document_supported: true,
  };
}

/**
 * Records non-sensitive OAuth/MCP diagnostic telemetry to Firestore for
 * troubleshooting handshake issues. Never pass secrets, codes, or tokens.
 */
export async function recordOAuthDebugEvent(
  event: string,
  meta: Record<string, string | number | boolean | null>
): Promise<void> {
  try {
    const id = `${Date.now()}_${randomBytes(4).toString("hex")}`;
    await firestoreSet(`mcp_oauth_debug/${id}`, {
      event,
      ts: Date.now(),
      iso: new Date().toISOString(),
      ...meta,
    });
  } catch {
    // Diagnostics must never break auth flows
  }
}

// ── Redirect URI & Client Validation ────────────────────────────────────

export function isAllowedRedirectUriFormat(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    if (parsed.protocol === "https:") return true;
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" ||
        parsed.hostname === "127.0.0.1" ||
        parsed.hostname === "[::1]")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isTrustedFirstPartyRedirectUri(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" ||
        parsed.hostname === "127.0.0.1" ||
        parsed.hostname === "[::1]")
    ) {
      return true;
    }
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === "oauth-redirect.googleusercontent.com" ||
      host.endsWith(".googleusercontent.com") ||
      host === "gemini.google.com" ||
      host === "vertexaisearch.cloud.google.com" ||
      host === "claude.ai" ||
      host === "chatgpt.com"
    );
  } catch {
    return false;
  }
}

export interface RegisteredOAuthClient {
  client_id: string;
  client_name: string;
  redirect_uris: string[];
  token_endpoint_auth_method: "none" | "client_secret_post" | "client_secret_basic";
  client_secret_hash?: string | null;
  grant_types: string[];
  response_types: string[];
  scope: string;
  created_at: number;
}

export async function registerOAuthClient(input: {
  client_name?: string;
  redirect_uris: string[];
  token_endpoint_auth_method?: string;
  grant_types?: string[];
  response_types?: string[];
  scope?: string;
}) {
  if (!Array.isArray(input.redirect_uris) || input.redirect_uris.length === 0) {
    throw new Error("redirect_uris must be a non-empty array of valid URLs.");
  }
  for (const uri of input.redirect_uris) {
    if (typeof uri !== "string" || !isAllowedRedirectUriFormat(uri)) {
      throw new Error(`Invalid redirect_uri: "${uri}". Must use https:// or http://localhost.`);
    }
  }

  const authMethod =
    input.token_endpoint_auth_method === "client_secret_post" ||
    input.token_endpoint_auth_method === "client_secret_basic"
      ? input.token_endpoint_auth_method
      : "none";

  const clientId = `mcp_${randomBytes(16).toString("hex")}`;
  const clientSecret = authMethod === "none" ? null : `mcs_${randomBytes(24).toString("hex")}`;
  const nowSec = Math.floor(Date.now() / 1000);

  const record: RegisteredOAuthClient = {
    client_id: clientId,
    client_name: (input.client_name || "MCP Client").trim().slice(0, 120),
    redirect_uris: input.redirect_uris,
    token_endpoint_auth_method: authMethod,
    client_secret_hash: clientSecret ? sha256Hex(clientSecret) : null,
    grant_types:
      Array.isArray(input.grant_types) && input.grant_types.length > 0
        ? input.grant_types
        : ["authorization_code", "refresh_token"],
    response_types:
      Array.isArray(input.response_types) && input.response_types.length > 0
        ? input.response_types
        : ["code"],
    scope: input.scope || DEFAULT_SCOPE,
    created_at: nowSec,
  };

  await firestoreSet(`${CLIENTS_COL}/${clientId}`, record);

  const response: Record<string, unknown> = {
    client_id: record.client_id,
    client_id_issued_at: record.created_at,
    client_name: record.client_name,
    redirect_uris: record.redirect_uris,
    grant_types: record.grant_types,
    response_types: record.response_types,
    token_endpoint_auth_method: record.token_endpoint_auth_method,
    scope: record.scope,
  };
  if (clientSecret) {
    response.client_secret = clientSecret;
    response.client_secret_expires_at = 0;
  }
  return response;
}

export interface ResolvedClientInfo {
  client_id: string;
  client_name: string;
  redirect_uri: string;
  auth_method: "none" | "client_secret_post" | "client_secret_basic";
  client_secret_hash?: string | null;
}

async function fetchCimdClient(clientIdUrl: string): Promise<{
  client_name?: string;
  redirect_uris?: string[];
} | null> {
  try {
    const parsed = new URL(clientIdUrl);
    if (parsed.protocol !== "https:") return null;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(clientIdUrl, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    clearTimeout(timeout);
    if (!res.ok) return null;
    const data = await res.json();
    if (data && data.client_id === clientIdUrl && Array.isArray(data.redirect_uris)) {
      return {
        client_name: typeof data.client_name === "string" ? data.client_name : parsed.hostname,
        redirect_uris: data.redirect_uris.filter((u: unknown) => typeof u === "string"),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function validateClientAndRedirect(
  clientId: string,
  redirectUri: string
): Promise<ResolvedClientInfo> {
  if (!clientId || !redirectUri) {
    throw new Error("Missing client_id or redirect_uri.");
  }
  if (!isAllowedRedirectUriFormat(redirectUri)) {
    throw new Error("Invalid redirect_uri format.");
  }

  // 1. Check dynamically registered clients in Firestore
  const stored = await firestoreGet(`${CLIENTS_COL}/${encodeURIComponent(clientId)}`);
  if (stored.exists) {
    const data = stored.data() as RegisteredOAuthClient;
    if (!Array.isArray(data.redirect_uris) || !data.redirect_uris.includes(redirectUri)) {
      throw new Error("redirect_uri does not match registered client redirect_uris.");
    }
    return {
      client_id: clientId,
      client_name: data.client_name || "MCP Client",
      redirect_uri: redirectUri,
      auth_method: data.token_endpoint_auth_method || "none",
      client_secret_hash: data.client_secret_hash ?? null,
    };
  }

  // 2. Support MCP Client ID Metadata Documents (https:// URL client_id)
  if (clientId.startsWith("https://")) {
    const cimd = await fetchCimdClient(clientId);
    if (cimd && cimd.redirect_uris?.includes(redirectUri)) {
      return {
        client_id: clientId,
        client_name: cimd.client_name || new URL(clientId).hostname,
        redirect_uri: redirectUri,
        auth_method: "none",
        client_secret_hash: null,
      };
    }
  }

  // 3. Fallback for well-known first-party MCP hosts (e.g., Google Gemini / localhost)
  // that may connect without prior DCR
  if (isTrustedFirstPartyRedirectUri(redirectUri)) {
    const redirectHost = new URL(redirectUri).hostname;
    const friendlyName =
      redirectHost.includes("google") ? "Google Gemini" : redirectHost;
    return {
      client_id: clientId,
      client_name: friendlyName,
      redirect_uri: redirectUri,
      auth_method: "none",
      client_secret_hash: null,
    };
  }

  throw new Error("Unknown client_id. Please register via /api/oauth/register first.");
}

// ── Authorization Codes ─────────────────────────────────────────────────

export interface StoredAuthCode {
  uid: string;
  email: string | null;
  client_id: string;
  redirect_uri: string;
  code_challenge: string | null;
  code_challenge_method: string | null;
  scope: string;
  resource: string | null;
  expires_at: number;
}

export async function issueAuthorizationCode(params: {
  uid: string;
  email: string | null;
  clientId: string;
  redirectUri: string;
  codeChallenge?: string | null;
  codeChallengeMethod?: string | null;
  scope?: string | null;
  resource?: string | null;
}): Promise<string> {
  const code = `mcpc_${randomBytes(32).toString("hex")}`;
  const codeHash = sha256Hex(code);
  const record: StoredAuthCode = {
    uid: params.uid,
    email: params.email ?? null,
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
    code_challenge: params.codeChallenge || null,
    code_challenge_method: params.codeChallengeMethod || null,
    scope: params.scope?.trim() || DEFAULT_SCOPE,
    resource: params.resource || null,
    expires_at: Date.now() + AUTH_CODE_TTL_MS,
  };
  await firestoreSet(`${CODES_COL}/${codeHash}`, record);
  return code;
}

// ── Access & Refresh Tokens ─────────────────────────────────────────────

export interface StoredTokenRecord {
  type: "access" | "refresh";
  uid: string;
  email: string | null;
  client_id: string;
  scope: string;
  resource: string | null;
  expires_at: number;
  created_at: number;
}

async function issueTokenPair(params: {
  uid: string;
  email: string | null;
  clientId: string;
  scope: string;
  resource: string | null;
}) {
  const now = Date.now();
  const accessToken = `mcp_at_${randomBytes(32).toString("hex")}`;
  const refreshToken = `mcp_rt_${randomBytes(32).toString("hex")}`;

  const accessRecord: StoredTokenRecord = {
    type: "access",
    uid: params.uid,
    email: params.email,
    client_id: params.clientId,
    scope: params.scope,
    resource: params.resource,
    expires_at: now + ACCESS_TOKEN_TTL_SEC * 1000,
    created_at: now,
  };

  const refreshRecord: StoredTokenRecord = {
    type: "refresh",
    uid: params.uid,
    email: params.email,
    client_id: params.clientId,
    scope: params.scope,
    resource: params.resource,
    expires_at: now + REFRESH_TOKEN_TTL_SEC * 1000,
    created_at: now,
  };

  await Promise.all([
    firestoreSet(`${TOKENS_COL}/${sha256Hex(accessToken)}`, accessRecord),
    firestoreSet(`${TOKENS_COL}/${sha256Hex(refreshToken)}`, refreshRecord),
  ]);

  return {
    access_token: accessToken,
    token_type: "Bearer",
    expires_in: ACCESS_TOKEN_TTL_SEC,
    refresh_token: refreshToken,
    scope: params.scope,
  };
}

async function verifyClientSecretIfRequired(clientId: string, clientSecret?: string | null) {
  const stored = await firestoreGet(`${CLIENTS_COL}/${encodeURIComponent(clientId)}`);
  if (!stored.exists) return;
  const data = stored.data() as RegisteredOAuthClient;
  if (data.client_secret_hash) {
    if (!clientSecret) {
      throw new Error("invalid_client: client_secret is required");
    }
    const providedHash = sha256Hex(clientSecret);
    if (!safeEqual(providedHash, data.client_secret_hash)) {
      throw new Error("invalid_client: invalid client_secret");
    }
  }
}

export async function exchangeAuthorizationCode(params: {
  code: string;
  clientId: string;
  clientSecret?: string | null;
  redirectUri?: string | null;
  codeVerifier?: string | null;
}) {
  const codeHash = sha256Hex(params.code);
  const doc = await firestoreGet(`${CODES_COL}/${codeHash}`);
  if (!doc.exists) {
    throw new Error("invalid_grant: authorization code not found or already used");
  }
  const record = doc.data() as StoredAuthCode;

  // Single-use: delete immediately before any further checks
  await firestoreDelete(`${CODES_COL}/${codeHash}`);

  if (Date.now() > record.expires_at) {
    throw new Error("invalid_grant: authorization code expired");
  }

  if (params.clientId && params.clientId !== record.client_id) {
    throw new Error("invalid_grant: client_id mismatch");
  }

  if (params.redirectUri && params.redirectUri !== record.redirect_uri) {
    throw new Error("invalid_grant: redirect_uri mismatch");
  }

  await verifyClientSecretIfRequired(record.client_id, params.clientSecret);

  if (record.code_challenge) {
    if (!params.codeVerifier) {
      throw new Error("invalid_grant: code_verifier is required for PKCE");
    }
    const method = (record.code_challenge_method || "S256").toUpperCase();
    if (method !== "S256") {
      throw new Error(`invalid_grant: unsupported code_challenge_method ${method}`);
    }
    const computed = sha256Base64Url(params.codeVerifier);
    if (!safeEqual(computed, record.code_challenge)) {
      throw new Error("invalid_grant: PKCE code_verifier mismatch");
    }
  }

  return issueTokenPair({
    uid: record.uid,
    email: record.email,
    clientId: record.client_id,
    scope: record.scope,
    resource: record.resource,
  });
}

export async function exchangeRefreshToken(params: {
  refreshToken: string;
  clientId?: string | null;
  clientSecret?: string | null;
}) {
  const tokenHash = sha256Hex(params.refreshToken);
  const doc = await firestoreGet(`${TOKENS_COL}/${tokenHash}`);
  if (!doc.exists) {
    throw new Error("invalid_grant: refresh token not found or revoked");
  }
  const record = doc.data() as StoredTokenRecord;
  if (record.type !== "refresh") {
    throw new Error("invalid_grant: token is not a refresh token");
  }
  if (Date.now() > record.expires_at) {
    await firestoreDelete(`${TOKENS_COL}/${tokenHash}`);
    throw new Error("invalid_grant: refresh token expired");
  }
  if (params.clientId && params.clientId !== record.client_id) {
    throw new Error("invalid_grant: client_id mismatch");
  }

  await verifyClientSecretIfRequired(record.client_id, params.clientSecret);

  // Rotate refresh token
  await firestoreDelete(`${TOKENS_COL}/${tokenHash}`);

  return issueTokenPair({
    uid: record.uid,
    email: record.email,
    clientId: record.client_id,
    scope: record.scope,
    resource: record.resource,
  });
}

export async function revokeToken(token: string): Promise<void> {
  if (!token) return;
  await firestoreDelete(`${TOKENS_COL}/${sha256Hex(token)}`);
}

export interface VerifiedMcpAuth {
  uid: string;
  email: string | null;
  clientId: string;
  scopes: string[];
  token: string;
}

export async function verifyMcpAccessToken(bearerToken: string): Promise<VerifiedMcpAuth | null> {
  if (!bearerToken) return null;
  const tokenHash = sha256Hex(bearerToken);
  const doc = await firestoreGet(`${TOKENS_COL}/${tokenHash}`);
  if (!doc.exists) return null;
  const record = doc.data() as StoredTokenRecord;
  if (record.type !== "access") return null;
  if (Date.now() > record.expires_at) {
    await firestoreDelete(`${TOKENS_COL}/${tokenHash}`).catch(() => {});
    return null;
  }
  return {
    uid: record.uid,
    email: record.email ?? null,
    clientId: record.client_id,
    scopes: (record.scope || DEFAULT_SCOPE).split(/\s+/).filter(Boolean),
    token: bearerToken,
  };
}
