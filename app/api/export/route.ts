import { getRoundExport } from "@/lib/dashboard";
import { readExportQuery } from "@/lib/round-export";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const query = readExportQuery(new URL(request.url).searchParams);
  if ("error" in query) return Response.json({ error: query.error }, { status: 400, headers });

  try {
    const data = await getRoundExport(query);
    if (query.cursor && !data.rounds.length) {
      return Response.json({ error: "Round history changed during the export. Please try again." }, { status: 409, headers });
    }
    return Response.json(data, { headers });
  } catch {
    return Response.json({ error: "Round history is unavailable. Try again." }, { status: 503, headers });
  }
}
