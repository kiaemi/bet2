import Link from "next/link";
import { DashboardHeader } from "@/components/dashboard-header";
import { getRepeats } from "@/lib/dashboard";
import { displayMultiplier } from "@/lib/format-round";
import { readRepeatsQuery } from "@/lib/repeats-request";

export const dynamic = "force-dynamic";
export const metadata = { title: "Repeated Multipliers | Aviator Monitor" };

export default async function RepeatsPage({ searchParams }: {
  searchParams: Promise<{ page?: string | string[]; multiplier?: string | string[]; view?: string | string[] }>;
}) {
  const params = await searchParams;
  const query = readRepeatsQuery(params.page, params.multiplier, params.view);
  const result = "error" in query ? null : await getRepeats(query.page, query.multiplier, query.repeatedOnly).catch(() => null);
  const view = query.repeatedOnly ? "repeated" : undefined;
  const multiplier = query.multiplier ?? undefined;
  const message = query.error ?? (
    !result ? "Multiplier counts are unavailable." :
    result.page > 1 ? "No multipliers on this page." :
    query.repeatedOnly ? "No multipliers in this view have appeared twice yet." :
    multiplier ? "This multiplier has not been recorded." : "No rounds recorded yet."
  );

  return (
    <>
      <DashboardHeader section="Repeated multipliers" />
      <main className="main-content page-enter">
        <div className="overview-heading">
          <div>
            <h1>Repeated multipliers</h1>
            <p>Every recorded multiplier, with the most frequent shown first.</p>
          </div>
        </div>
        <section className="panel history-panel" aria-label="Multiplier counts">
          <div className="panel-heading repeat-controls">
            <form action="/repeats" method="get" className="repeat-filter">
              {view && <input type="hidden" name="view" value={view} />}
              <label>
                <span>Find a multiplier</span>
                <input name="multiplier" inputMode="decimal" maxLength={54} placeholder="1.40"
                  defaultValue={typeof params.multiplier === "string" ? params.multiplier : ""} />
              </label>
              <button type="submit" className="collector-button">Find</button>
              {params.multiplier && <Link href={{ pathname: "/repeats", query: { view } }} className="collector-button">Clear</Link>}
            </form>
            <nav className="segmented" aria-label="Multiplier count view">
              <Link href={{ pathname: "/repeats", query: { multiplier } }}
                aria-current={!view ? "page" : undefined}>All multipliers</Link>
              <Link href={{ pathname: "/repeats", query: { multiplier, view: "repeated" } }}
                aria-current={view ? "page" : undefined}>Repeated only</Link>
            </nav>
          </div>
          <table className="repeat-table" aria-label="Repeated multipliers">
            <thead><tr><th scope="col">Multiplier</th><th scope="col">Occurrences</th></tr></thead>
            <tbody>
              {result?.items.length ? result.items.map(({ multiplier, occurrences }) => (
                <tr key={multiplier}>
                  <td className="multiplier">{displayMultiplier(multiplier)}</td>
                  <td>{BigInt(occurrences).toLocaleString("en-US")}</td>
                </tr>
              )) : <tr><td className="table-empty" colSpan={2}>{message}</td></tr>}
            </tbody>
          </table>
          {result && (result.page > 1 || result.hasNext) && (
            <nav className="table-footer" aria-label="Multiplier count pages">
              <span>Page {result.page}</span>
              <div className="repeat-page-links">
                {result.page > 1 && <Link className="collector-button"
                  href={{ pathname: "/repeats", query: { page: result.page - 1, multiplier, view } }}
                >Previous</Link>}
                {result.hasNext && <Link className="collector-button"
                  href={{ pathname: "/repeats", query: { page: result.page + 1, multiplier, view } }}
                >Next</Link>}
              </div>
            </nav>
          )}
        </section>
      </main>
    </>
  );
}
