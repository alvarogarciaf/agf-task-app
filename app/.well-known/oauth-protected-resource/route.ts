import {
  buildProtectedResourceMetadata,
  corsPreflightResponse,
  getOrigin,
  jsonWithCors,
} from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const origin = getOrigin(req);
  return jsonWithCors(req, buildProtectedResourceMetadata(origin, "/mcp"), {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function OPTIONS(req: Request) {
  return corsPreflightResponse(req);
}
