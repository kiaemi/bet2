import type { Round } from "./dashboard-types";

export const EXPORT_PAGE_SIZE = 1000;

export type ExportRound = Round & { observedAt: string };
export type ExportPage = {
  rounds: ExportRound[];
  nextCursor: string | null;
  snapshot: string | null;
  sample: boolean;
};

function isUtcDate(value: string) {
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isRoundId(value: string) {
  return /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n;
}

export function readExportQuery(params: URLSearchParams) {
  const from = params.get("from");
  const to = params.get("to");
  const cursor = params.get("before");
  const snapshot = params.get("snapshot");
  const take = Number(params.get("take") ?? EXPORT_PAGE_SIZE);

  if ((from === null) !== (to === null) || (from !== null && to !== null && (!isUtcDate(from) || !isUtcDate(to) || from > to))) {
    return { error: "Choose a valid start and end date in UTC." } as const;
  }
  if ((snapshot !== null && !isRoundId(snapshot)) ||
    (cursor !== null && (!isRoundId(cursor) || snapshot === null || BigInt(cursor) > BigInt(snapshot)))) {
    return { error: "Invalid export page." } as const;
  }
  if (!Number.isInteger(take) || take < 1 || take > EXPORT_PAGE_SIZE) {
    return { error: "Invalid export page size." } as const;
  }
  return { from, to, cursor, snapshot, take };
}

export type ExportQuery = Exclude<ReturnType<typeof readExportQuery>, { error: string }>;
