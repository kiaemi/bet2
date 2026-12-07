export const LOSS_LIMIT = 10;
export const HISTORY_LIMIT = 25;
export const REPEATS_LIMIT = 30;

export type MultiplierCount = {
  multiplier: string;
  occurrences: string;
};

export type Outcome = "win" | "loss" | "neutral";
export type HistoryFilter = "all" | Outcome;
export type TimeSource = "provider" | "browser";

export type Round = {
  id: string;
  roundId: string;
  multiplier: string;
  outcome: Outcome;
  timestamp: string;
  timeSource: TimeSource;
  sourceTimestamp: string | null;
  loseStreak: number;
  totalWins: string;
  cycle: number;
  cycleClosed: boolean;
};

export type CollectorStatus =
  | "sample"
  | "offline"
  | "connecting"
  | "waiting"
  | "collecting"
  | "reconnecting"
  | "stopped";

export type RoundHistory = {
  history: Round[];
  nextCursor: string | null;
};

export type Dashboard = RoundHistory & {
  sample: boolean;
  status: CollectorStatus;
  collector: {
    heartbeatAt: string | null;
    refreshedAt: string | null;
    refreshPending: boolean;
    canReconnect: boolean;
  } | null;
  stats: {
    wins: number;
    losses: number;
    neutral: number;
    cycle: number;
    cycleWins: number;
    cycleLosses: number;
  };
  recent: Round[];
};
