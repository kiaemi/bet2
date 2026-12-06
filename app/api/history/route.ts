import { getHistory } from "@/lib/dashboard";
import { readHistoryRequest } from "@/lib/history-request";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const query = readHistoryRequest(request);
  if ("error" in query) return Response.json({ error: query.error }, { status: 400, headers });

  try {
    return Response.json(await getHistory(query.filter, query.before), { headers });
  } catch {
    return Response.json({ error: "The round database is unavailable." }, { status: 503, headers });
  }
}
