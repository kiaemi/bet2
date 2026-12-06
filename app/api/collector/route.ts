import { isDashboardAuthorized } from "@/lib/dashboard-auth";
import { requestCollectorRefresh } from "@/lib/dashboard";

const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  if (!isDashboardAuthorized(request)) {
    return Response.json({ error: "Dashboard authentication is required." }, { status: 403, headers });
  }
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const protocol = request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol.slice(0, -1);
  if (!host || request.headers.get("origin") !== `${protocol}://${host}` ||
    request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return Response.json({ error: "Reconnect from the dashboard." }, { status: 403, headers });
  }

  try {
    if (await requestCollectorRefresh()) {
      return Response.json({ pending: true }, { status: 202, headers });
    }
  } catch {
    // The operator can retry after the database recovers.
  }
  return Response.json({ error: "The collector database is unavailable." }, { status: 503, headers });
}
