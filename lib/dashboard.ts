import pg from "pg";
import { HISTORY_LIMIT, REPEATS_LIMIT, type CollectorStatus, type Dashboard, type HistoryFilter, type MultiplierCount, type Round, type RoundHistory } from "./dashboard-types";
import { getSampleDashboard, getSampleExport, getSampleHistory, getSampleRepeats } from "./sample-data";
import type { ExportPage, ExportQuery, ExportRound } from "./round-export";

let pool: pg.Pool | undefined;

type StateRow = {
  cycle: number;
  cycle_wins: number;
  cycle_losses: number;
  total_wins: string;
  total_losses: string;
  total_neutral: string;
  status: CollectorStatus | null;
  online: boolean | null;
  heartbeat_at: Date | null;
  refreshed_at: Date | null;
  refresh_pending: boolean;
};

const roundColumns = `
  id::text,
  round_id AS "roundId",
  multiplier::text,
  outcome,
  to_char(COALESCE(crash_at, observed_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS timestamp,
  CASE WHEN crash_at IS NULL THEN 'browser' ELSE 'provider' END AS "timeSource",
  source_timestamp AS "sourceTimestamp",
  cycle_losses AS "loseStreak",
  total_wins::text AS "totalWins",
  cycle,
  cycle_closed AS "cycleClosed"
`;
function preserveTimestampPrecision<T extends Round>(round: T): T {
  const source = round.sourceTimestamp?.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d{7,9})(Z|[+-]\d{2}:\d{2})$/);
  if (!source) return round;
  const wholeSecond = new Date(`${source[1]}${source[3]}`).toISOString().slice(0, 19);
  return { ...round, timestamp: `${wholeSecond}${source[2]}Z` };
}

function databasePool() {
  const url = process.env.DATABASE_URL;
  if (!url) return null;

  if (!pool) {
    pool = new pg.Pool({ connectionString: url, max: 3, connectionTimeoutMillis: 5000, statement_timeout: 5000 });
    pool.on("error", () => console.error("An idle round database connection closed."));
  }
  return pool;
}

export async function requestCollectorRefresh() {
  const database = databasePool();
  if (!database) return false;
  const result = await database.query(`
    UPDATE aviator.collector_control
    SET requested = CASE WHEN requested = handled THEN requested + 1 ELSE requested END
    WHERE singleton
  `);
  return result.rowCount === 1;
}

async function queryHistory(database: pg.Pool | pg.PoolClient, filter: HistoryFilter, before: string | null): Promise<RoundHistory> {
  const parameters: (number | string)[] = [HISTORY_LIMIT + 1];
  const conditions = [];
  if (filter !== "all") conditions.push(`outcome = $${parameters.push(filter)}`);
  if (before) conditions.push(`(round_order, id) < (
    SELECT round_order, id FROM aviator.rounds WHERE id = $${parameters.push(before)}::bigint
  )`);
  const { rows } = await database.query<Round>(`
    SELECT ${roundColumns} FROM aviator.rounds
    ${conditions.length ? `WHERE ${conditions.join(" AND ")}` : ""}
    ORDER BY round_order DESC, rounds.id DESC LIMIT $1
  `, parameters);
  const history = rows.slice(0, HISTORY_LIMIT).map(preserveTimestampPrecision);
  return { history, nextCursor: rows.length > HISTORY_LIMIT ? history.at(-1)!.id : null };
}

export function getHistory(filter: HistoryFilter = "all", before: string | null = null): Promise<RoundHistory> {
  const database = databasePool();
  return database ? queryHistory(database, filter, before) : Promise.resolve(getSampleHistory(filter, before));
}

export async function getRepeats(page: number, multiplier: string | null, repeatedOnly: boolean) {
  const database = databasePool();
  const minimum = repeatedOnly ? 2 : 1;
  const rows = database ? (await database.query<MultiplierCount>(`
    SELECT trim_scale(multiplier)::text AS multiplier, occurrences::text AS occurrences
    FROM aviator.multiplier_counts
    WHERE occurrences >= $4
      AND ($1::numeric IS NULL OR multiplier = $1::numeric)
    ORDER BY multiplier_counts.occurrences DESC, multiplier_counts.multiplier
    LIMIT $2 OFFSET $3
  `, [multiplier, REPEATS_LIMIT + 1, (page - 1) * REPEATS_LIMIT, minimum])).rows : getSampleRepeats(page, multiplier, minimum);
  return { page, items: rows.slice(0, REPEATS_LIMIT), hasNext: rows.length > REPEATS_LIMIT };
}

export async function getRoundExport(query: ExportQuery): Promise<ExportPage> {
  const database = databasePool();
  if (!database) return getSampleExport(query);

  const { rows } = await database.query<ExportRound & { snapshot: string | null; export_order: string }>(`
    WITH boundary AS (SELECT COALESCE($4::bigint, (SELECT max(id) FROM aviator.rounds)) AS id)
    SELECT boundary.id::text AS snapshot, selected.*
    FROM boundary LEFT JOIN LATERAL (
      SELECT ${roundColumns},
        to_char(observed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "observedAt",
        round_order AS export_order
      FROM aviator.rounds
      WHERE id <= boundary.id
        AND ($1::date IS NULL OR COALESCE(crash_at, observed_at) >= ($1::date::timestamp AT TIME ZONE 'UTC'))
        AND ($2::date IS NULL OR COALESCE(crash_at, observed_at) < (($2::date + 1)::timestamp AT TIME ZONE 'UTC'))
        AND ($3::bigint IS NULL OR (round_order, id) < (
          SELECT round_order, id FROM aviator.rounds WHERE id = $3::bigint
        ))
      ORDER BY round_order DESC, rounds.id DESC
      LIMIT $5
    ) AS selected ON true
    ORDER BY selected.export_order DESC, selected.id::bigint DESC
  `, [query.from, query.to, query.cursor, query.snapshot, query.take + 1]);
  const page = rows.filter((row) => row.id !== null).slice(0, query.take)
    .map(({ snapshot, export_order, ...round }) => preserveTimestampPrecision(round));
  return {
    rounds: page,
    nextCursor: rows.length > query.take ? page.at(-1)!.id : null,
    snapshot: rows[0].snapshot,
    sample: false,
  };
}

export async function getDashboard(
  filter: HistoryFilter = "all", before: string | null = null, includeHistory = true,
): Promise<Dashboard> {
  const database = databasePool();
  if (!database) return getSampleDashboard(filter, before, includeHistory);
  const client = await database.connect();
  try {
    await client.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const { rows: [state] } = await client.query<StateRow>(`
      SELECT s.*, c.status, c.updated_at > now() - interval '45 seconds' AS online,
             c.updated_at AS heartbeat_at, control.refreshed_at,
             control.requested > control.handled AS refresh_pending
      FROM aviator.tracker_state s
      LEFT JOIN aviator.collector_status c USING (singleton)
      JOIN aviator.collector_control control USING (singleton)
      WHERE s.singleton
    `);
    const { rows: recent } = await client.query<Round>(`
      SELECT ${roundColumns} FROM aviator.rounds ORDER BY round_order DESC, rounds.id DESC LIMIT 24
    `);
    const history = includeHistory ? await queryHistory(client, filter, before) : { history: [], nextCursor: null };

    await client.query("COMMIT");
    return {
      sample: false,
      status: state.online || state.status === "stopped" ? state.status ?? "offline" : "offline",
      collector: {
        heartbeatAt: state.heartbeat_at?.toISOString() ?? null,
        refreshedAt: state.refreshed_at?.toISOString() ?? null,
        refreshPending: state.refresh_pending,
        canReconnect: Boolean(process.env.DASHBOARD_PASSWORD),
      },
      stats: {
        wins: Number(state.total_wins),
        losses: Number(state.total_losses),
        neutral: Number(state.total_neutral),
        cycle: state.cycle,
        cycleWins: state.cycle_wins,
        cycleLosses: state.cycle_losses,
      },
      recent: recent.map(preserveTimestampPrecision),
      ...history,
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
