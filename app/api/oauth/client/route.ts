import {
  corsPreflightResponse,
  jsonWithCors,
  validateClientAndRedirect,
} from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const clientId = url.searchParams.get("client_id") || "";
  const redirectUri = url.searchParams.get("redirect_uri") || "";

  try {
    const info = await validateClientAndRedirect(clientId, redirectUri);
    return jsonWithCors(
      req,
      {
        valid: true,
        client_id: info.client_id,
        client_name: info.client_name,
        redirect_uri: info.redirect_uri,
        redirect_host: new URL(info.redirect_uri).host,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: any) {
    return jsonWithCors(
      req,
      {
        valid: false,
        error: err?.message || "Invalid OAuth client or redirect_uri",
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function OPTIONS(req: Request) {
  return corsPreflightResponse(req);
}
