import {
  buildProtectedResourceMetadata,
  corsPreflightResponse,
  getOrigin,
  jsonWithCors,
} from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ path: string[] }> }
) {
  const origin = getOrigin(req);
  const { path } = await context.params;
  const resourcePath = path?.length ? `/${path.join("/")}` : "/mcp";
  return jsonWithCors(req, buildProtectedResourceMetadata(origin, resourcePath), {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function OPTIONS(req: Request) {
  return corsPreflightResponse(req);
}
