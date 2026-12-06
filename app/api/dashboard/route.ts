import { getDashboard } from "@/lib/dashboard";
import { readHistoryRequest } from "@/lib/history-request";

export async function GET(request: Request) {
  const query = readHistoryRequest(request);
  if ("error" in query) return Response.json({ error: query.error }, { status: 400 });

  try {
    const dashboard = await getDashboard(query.filter, query.before, query.view !== "overview");
    return Response.json(dashboard, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return Response.json({ error: "The round database is unavailable." }, {
      status: 503,
      headers: { "Cache-Control": "private, no-store" },
    });
  }
}
