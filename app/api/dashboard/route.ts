import { getDashboard } from "@/lib/dashboard";
import type { HistoryFilter } from "@/lib/dashboard-types";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const filter = params.get("outcome") ?? "all";
  const before = params.get("before");
  if (!["all", "win", "loss", "neutral"].includes(filter)) {
    return Response.json({ error: "Unknown outcome filter." }, { status: 400 });
  }
  if (before !== null && (!/^\d{1,19}$/.test(before) || BigInt(before) > 9223372036854775807n)) {
    return Response.json({ error: "Invalid page cursor." }, { status: 400 });
  }

  try {
    const dashboard = await getDashboard(filter as HistoryFilter, before);
    return Response.json(dashboard, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return Response.json({ error: "The round database is unavailable." }, {
      status: 503,
      headers: { "Cache-Control": "private, no-store" },
    });
  }
}
