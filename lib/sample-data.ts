import { HISTORY_LIMIT, LOSS_LIMIT, REPEATS_LIMIT, type Dashboard, type HistoryFilter, type MultiplierCount, type Round, type RoundHistory } from "./dashboard-types";
import type { ExportPage, ExportQuery } from "./round-export";

const multipliers = [
  "1.11", "2.73", "1.20", "1.09", "1.83", "1.25", "3.17", "1.00", "1.13", "1.40",
  "1.32", "1.25", "2.05", "1.16", "1.24", "2.20", "1.13", "4.23", "1.05", "2.14",
  "1.34", "5.48", "2.31", "1.40", "3.62", "1.16", "5.74", "2.88", "7.16", "1.71",
  "3.36", "1.22", "4.81", "2.16", "1.53", "6.31", "3.28", "1.09", "4.18", "2.74",
  "1.33", "8.42", "1.84", "5.27", "3.65", "1.24", "4.91", "2.58",
];

const stats = { wins: 0, losses: 0, neutral: 0, cycle: 1, cycleWins: 0, cycleLosses: 0 };
const baseTime = Date.UTC(2026, 11, 2, 14, 14, 6, 247);

const rounds = multipliers.map((multiplier, index): Round => {
  const number = Number(multiplier);
  const outcome = number <= 1.4 ? "loss" : "win";
  stats.cycleLosses = outcome === "loss" ? stats.cycleLosses + 1 : 0;
  if (outcome === "win") {
    stats.wins++;
    stats.cycleWins++;
  } else {
    stats.losses++;
  }

  const timestamp = new Date(baseTime + index * 21397).toISOString();
  const cycleClosed = stats.cycleLosses === LOSS_LIMIT;
  const round: Round = {
    id: String(index + 1),
    roundId: String(5117800 + index),
    multiplier,
    outcome,
    timestamp,
    timeSource: "provider",
    sourceTimestamp: timestamp,
    loseStreak: stats.cycleLosses,
    totalWins: String(stats.wins),
    cycle: stats.cycle,
    cycleClosed,
  };
  if (cycleClosed) {
    stats.cycle++;
    stats.cycleWins = 0;
  }
  return round;
}).reverse();

export function getSampleHistory(filter: HistoryFilter, before: string | null): RoundHistory {
  const matching = rounds.filter((round) =>
    (filter === "all" || round.outcome === filter) && (!before || BigInt(round.id) < BigInt(before)),
  );
  const history = matching.slice(0, HISTORY_LIMIT);

  return { history, nextCursor: matching.length > HISTORY_LIMIT ? history.at(-1)!.id : null };
}

export function getSampleDashboard(filter: HistoryFilter, before: string | null, includeHistory: boolean): Dashboard {
  return {
    sample: true,
    status: "sample",
    collector: null,
    stats,
    recent: rounds.slice(0, 24),
    ...(includeHistory ? getSampleHistory(filter, before) : { history: [], nextCursor: null }),
  };
}

export function getSampleRepeats(page: number, multiplier: string | null, minimum: number): MultiplierCount[] {
  const counts = new Map<number, number>();
  for (const value of multipliers) {
    const number = Number(value);
    counts.set(number, (counts.get(number) ?? 0) + 1);
  }
  const offset = (page - 1) * REPEATS_LIMIT;
  return [...counts]
    .filter(([value, count]) => count >= minimum && (multiplier === null || value === Number(multiplier)))
    .sort(([a, aCount], [b, bCount]) => bCount - aCount || a - b)
    .slice(offset, offset + REPEATS_LIMIT + 1)
    .map(([value, count]) => ({ multiplier: String(value), occurrences: String(count) }));
}

export function getSampleExport({ from, to, cursor, snapshot, take }: ExportQuery): ExportPage {
  const ceiling = snapshot ?? rounds[0].id;
  const matching = rounds.filter((round) => {
    const date = round.timestamp.slice(0, 10);
    return BigInt(round.id) <= BigInt(ceiling) && (!cursor || BigInt(round.id) < BigInt(cursor)) &&
      (!from || date >= from) && (!to || date <= to);
  }).slice(0, take + 1);
  const page = matching.slice(0, take).map((round) => ({ ...round, observedAt: round.timestamp }));
  return { rounds: page, nextCursor: matching.length > take ? page.at(-1)!.id : null, snapshot: ceiling, sample: true };
}
