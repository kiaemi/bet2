import { getRepeats } from "@/lib/dashboard";
import { readRepeatsQuery } from "@/lib/repeats-request";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const query = readRepeatsQuery(params.get("page"), params.get("multiplier"));
  if ("error" in query) return Response.json({ error: query.error }, { status: 400, headers });

  try {
    return Response.json(await getRepeats(query.page, query.multiplier), { headers });
  } catch {
    return Response.json({ error: "Multiplier counts are unavailable." }, { status: 503, headers });
  }
}
