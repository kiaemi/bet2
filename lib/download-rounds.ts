import type { Row } from "write-excel-file/browser";
import { EXPORT_PAGE_SIZE, type ExportPage, type ExportRound } from "./round-export";

const EXCEL_DATA_ROWS = 1_048_575;

function excelNumber(value: string) {
  const significantDigits = value.replace(".", "").replace(/^0+|0+$/g, "").length;
  return significantDigits <= 15 ? Number(value) : value;
}

function workbookSheets<T>(name: string, entries: T[], headers: string[], widths: number[], toRow: (item: T) => Row) {
  const heading: Row = headers.map((value) => ({ value, fontWeight: "bold" }));
  const columns = widths.map((width) => ({ width }));
  const sheets = [];
  for (let start = 0; start < entries.length; start += EXCEL_DATA_ROWS) {
    sheets.push({
      sheet: start === 0 ? name : `${name} ${sheets.length + 1}`,
      data: [heading, ...entries.slice(start, start + EXCEL_DATA_ROWS).map(toRow)],
      columns,
      stickyRowsCount: 1,
    });
  }
  return sheets;
}

export async function downloadRounds(
  filters: URLSearchParams, maximum: number | null, label: string,
  signal: AbortSignal, onProgress: (count: number) => void,
) {
  const rounds: ExportRound[] = [];
  let sample = false;
  let cursor: string | null = null;
  const params = new URLSearchParams(filters);

  do {
    params.set("take", String(Math.min(EXPORT_PAGE_SIZE, maximum === null ? EXPORT_PAGE_SIZE : maximum - rounds.length)));
    if (cursor) params.set("before", cursor);
    const response = await fetch(`/api/export?${params}`, { signal });
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      throw new Error(error?.error ?? "Could not read the round history.");
    }
    const page: ExportPage = await response.json();
    signal.throwIfAborted();
    if (page.snapshot) params.set("snapshot", page.snapshot);
    cursor = page.nextCursor;
    sample = page.sample;
    rounds.push(...page.rounds);
    onProgress(rounds.length);
  } while (cursor && (maximum === null || rounds.length < maximum));

  if (!rounds.length) throw new Error("No saved rounds match this selection.");
  signal.throwIfAborted();
  const counts = new Map<string, number>();
  for (const round of rounds) {
    const [whole, fraction = ""] = round.multiplier.split(".");
    const decimal = fraction.replace(/0+$/, "");
    const multiplier = `${whole.replace(/^0+(?=\d)/, "")}${decimal ? `.${decimal}` : ""}`;
    counts.set(multiplier, (counts.get(multiplier) ?? 0) + 1);
  }

  const { default: writeExcelFile } = await import("write-excel-file/browser");
  signal.throwIfAborted();
  const blob = await writeExcelFile([
    ...workbookSheets(
      "Rounds", rounds,
      ["Round ID", "Multiplier", "Outcome", "Crash time (UTC)", "Observed time (UTC)", "Provider timestamp",
        "Loss streak", "Cumulative wins", "Cycle", "10-loss streak"],
      [18, 19, 13, 31, 31, 30, 14, 17, 12, 17],
      (round) => [
        round.roundId, excelNumber(round.multiplier), round.outcome,
        round.timeSource === "provider" ? round.timestamp : null,
        round.observedAt, round.sourceTimestamp, round.loseStreak,
        excelNumber(round.totalWins), round.cycle, round.cycleClosed,
      ],
    ),
    ...workbookSheets(
      "Multiplier counts", [...counts].sort((a, b) => b[1] - a[1] || Number(a[0]) - Number(b[0])),
      ["Multiplier", "Occurrences"], [22, 16],
      ([multiplier, count]) => [excelNumber(multiplier), count],
    ),
  ]).toBlob();
  signal.throwIfAborted();

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `aviator-${sample ? "sample" : "rounds"}-${label}.xlsx`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
