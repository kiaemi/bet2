import Link from "next/link";
import { DashboardHeader } from "@/components/dashboard-header";
import { getRepeats } from "@/lib/dashboard";
import { displayMultiplier } from "@/lib/format-round";
import { readRepeatsQuery } from "@/lib/repeats-request";

export const dynamic = "force-dynamic";
export const metadata = { title: "Repeated Multipliers | Aviator Monitor" };

export default async function RepeatsPage({ searchParams }: {
  searchParams: Promise<{ page?: string | string[]; multiplier?: string | string[] }>;
}) {
  const params = await searchParams;
  const query = readRepeatsQuery(params.page, params.multiplier);
  const result = "error" in query ? null : await getRepeats(query.page, query.multiplier).catch(() => null);
  const message = query.error ?? (result ? "No repeated multipliers found." : "Multiplier counts are unavailable.");

  return (
    <>
      <DashboardHeader section="Repeated multipliers" />
      <main className="main-content page-enter">
        <div className="overview-heading">
          <div>
            <h1>Repeated multipliers</h1>
            <p>Total appearances of each exact multiplier recorded at least twice.</p>
          </div>
        </div>
        <section className="panel history-panel" aria-label="Multiplier counts">
          <form action="/repeats" method="get" className="panel-heading repeat-filter">
            <label>
              <span>Find a multiplier</span>
              <input name="multiplier" inputMode="decimal" maxLength={54} placeholder="1.40"
                defaultValue={typeof params.multiplier === "string" ? params.multiplier : ""} />
            </label>
            <button type="submit" className="collector-button">Find</button>
            {params.multiplier && <Link href="/repeats" className="collector-button">Clear</Link>}
          </form>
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
                  href={{ pathname: "/repeats", query: { page: result.page - 1, multiplier: query.multiplier || undefined } }}
                >Previous</Link>}
                {result.hasNext && <Link className="collector-button"
                  href={{ pathname: "/repeats", query: { page: result.page + 1, multiplier: query.multiplier || undefined } }}
                >Next</Link>}
              </div>
            </nav>
          )}
        </section>
      </main>
    </>
  );
}
