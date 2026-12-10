import { corsPreflightResponse, jsonWithCors, revokeToken } from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const contentType = (req.headers.get("content-type") || "").toLowerCase();
    let token = "";
    if (contentType.includes("application/json")) {
      const json = await req.json();
      token = typeof json?.token === "string" ? json.token : "";
    } else {
      const params = new URLSearchParams(await req.text());
      token = params.get("token") || "";
    }
    if (token) {
      await revokeToken(token);
    }
    return jsonWithCors(req, { revoked: true }, { status: 200 });
  } catch {
    // Per RFC 7009, invalid tokens still return 200
    return jsonWithCors(req, { revoked: true }, { status: 200 });
  }
}

export async function OPTIONS(req: Request) {
  return corsPreflightResponse(req);
}
