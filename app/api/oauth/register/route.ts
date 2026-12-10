import {
  corsPreflightResponse,
  jsonWithCors,
  registerOAuthClient,
} from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const registered = await registerOAuthClient({
      client_name: body?.client_name,
      redirect_uris: body?.redirect_uris,
      token_endpoint_auth_method: body?.token_endpoint_auth_method,
      grant_types: body?.grant_types,
      response_types: body?.response_types,
      scope: body?.scope,
    });
    return jsonWithCors(req, registered, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err: any) {
    return jsonWithCors(
      req,
      {
        error: "invalid_client_metadata",
        error_description: err?.message || "Invalid registration payload",
      },
      { status: 400 }
    );
  }
}

export async function OPTIONS(req: Request) {
  return corsPreflightResponse(req);
}
