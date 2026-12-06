"use client";

import {
  Activity, ChevronLeft, ChevronRight, CircleHelp, Crosshair, Database, Gauge, History, LayoutGrid,
  Plane, Radio, RefreshCw, TrendingDown, TrendingUp,
} from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";
import { HISTORY_LIMIT, LOSS_LIMIT, type Dashboard, type HistoryFilter, type Round } from "@/lib/dashboard-types";

const statuses = {
  sample: "Sample data",
  offline: "Collector offline",
  connecting: "Opening browser",
  waiting: "Waiting for rounds",
  collecting: "Collecting live",
  reconnecting: "Reconnecting",
  stopped: "Collector stopped",
  error: "Database unavailable",
};

const filters: { value: HistoryFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "win", label: "Wins" },
  { value: "loss", label: "Losses" },
  { value: "neutral", label: "Neutral" },
];

const formatCount = (value: number | undefined) => value === undefined ? "—" : value.toLocaleString("en-US");

function displayMultiplier(multiplier: string) {
  const [whole, fraction = ""] = multiplier.split(".");
  return `${whole}.${fraction.replace(/0+$/, "").padEnd(2, "0")}×`;
}

function displayTimestamp(timestamp: string) {
  const [date, time] = timestamp.replace(/Z$/, "").split("T");
  const [hour, fraction = ""] = time.split(".");
  return { date, time: `${hour}.${fraction.replace(/0+$/, "").padEnd(3, "0")}` };
}

function CrashChart({ rounds }: { rounds: Round[] }) {
  const [windowSize, setWindowSize] = useState(24);
  const recent = rounds.slice(0, windowSize).reverse();
  const max = Math.max(5, ...recent.map((round) => Number(round.multiplier)));
  const rawStep = max / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = ([1, 2, 2.5, 5, 10].find((candidate) => candidate * magnitude >= rawStep) ?? 10) * magnitude;
  const ceiling = step * 4;
  const gridLevels = [4, 3, 2, 1, 0].map((level) => level * step);
  const start = recent[0] && displayTimestamp(recent[0].timestamp).time.slice(0, 8);
  const end = recent.at(-1) && displayTimestamp(recent.at(-1)!.timestamp).time.slice(0, 8);

  return (
    <section className="panel chart-panel" aria-labelledby="chart-title">
      <div className="panel-heading">
        <div>
          <div className="flex items-center gap-2.5">
            <Activity size={18} className="accent" aria-hidden="true" />
            <h2 id="chart-title">Crash activity</h2>
          </div>
          <p>Final multipliers by round</p>
        </div>
        <div className="segmented" role="group" aria-label="Chart range">
          {[12, 24].map((size) => (
            <button type="button" key={size} aria-pressed={windowSize === size} onClick={() => setWindowSize(size)}>
              {size} rounds
            </button>
          ))}
        </div>
      </div>
      {recent.length ? (
        <figure className="chart" aria-label={`Final multipliers for ${recent.length} recent rounds`}>
          <div className="plot">
            {gridLevels.map((level) => (
              <div className="gridline" key={level} style={{ bottom: `${level / ceiling * 100}%` }}>
                <span>{level >= 10000 ? new Intl.NumberFormat("en", { notation: "compact" }).format(level) : level}×</span>
              </div>
            ))}
            <div className="bar-list" aria-hidden="true">
              {recent.map((round) => (
                <div
                  className={`bar bar-${round.outcome}`}
                  key={round.id}
                  style={{ height: `${Number(round.multiplier) / ceiling * 100}%` }}
                  title={`Round ${round.roundId} · ${displayMultiplier(round.multiplier)} · ${displayTimestamp(round.timestamp).time} UTC`}
                />
              ))}
            </div>
            <div className="threshold-line" style={{ bottom: `${1.4 / ceiling * 100}%` }}>
              <span>1.40×</span>
            </div>
          </div>
          <figcaption className="chart-times"><span>{start}</span><span>{end} UTC</span></figcaption>
        </figure>
      ) : <div className="chart-empty">Crash multipliers will appear as rounds are recorded.</div>}
      <div className="chart-legend">
        <span><i className="dot dot-win" />Above 1.40×</span>
        <span><i className="dot dot-loss" />Below 1.40×</span>
        <span><i className="dot dot-neutral" />Exactly 1.40×</span>
      </div>
    </section>
  );
}

function CyclePanel({ stats }: { stats: Dashboard["stats"] | undefined }) {
  const losses = stats?.cycleLosses ?? 0;
  const style = {
    "--progress": `${losses / LOSS_LIMIT * 100}%`,
  } as CSSProperties;
  return (
    <section className="panel cycle-panel" aria-labelledby="cycle-title">
      <div className="panel-heading">
        <div className="flex items-center gap-2.5">
          <Crosshair size={18} className="accent" aria-hidden="true" />
          <h2 id="cycle-title">Current cycle</h2>
        </div>
        {stats && <span className="cycle-badge">Cycle {String(stats.cycle).padStart(2, "0")}</span>}
      </div>
      <div className="progress-ring" style={style}>
        <div className="progress-center">
          <span className="ring-number">{stats ? losses : "—"}<span> / {LOSS_LIMIT}</span></span>
          <span className="ring-label">Losses</span>
        </div>
      </div>
      <div className="cycle-detail">
        <div><span className="dot dot-win" />Cycle wins <strong>{formatCount(stats?.cycleWins)}</strong></div>
        <div><span className="dot dot-loss" />Losses until reset <strong>{stats ? LOSS_LIMIT - losses : "—"}</strong></div>
      </div>
      <p className="cycle-note">At 10 losses, the cycle closes as lost and a new one starts.</p>
    </section>
  );
}

export function Monitor({ initial }: { initial: Dashboard | null }) {
  const [data, setData] = useState(initial);
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const [cursors, setCursors] = useState<string[]>([]);
  const [error, setError] = useState(!initial);
  const [refreshing, setRefreshing] = useState(false);
  const [requestingReconnect, setRequestingReconnect] = useState(false);
  const [reconnectError, setReconnectError] = useState("");
  const before = cursors.at(-1);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ outcome: filter });
    if (before) params.set("before", before);
    let timer: ReturnType<typeof setTimeout>;
    let updating = false;
    async function update() {
      if (updating || document.hidden) return;
      updating = true;
      try {
        const response = await fetch(`/api/dashboard?${params}`, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error("Dashboard refresh failed");
        const updated: Dashboard = await response.json();
        if (!controller.signal.aborted) {
          setData(updated);
          setError(false);
        }
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        updating = false;
        if (!controller.signal.aborted) {
          setRefreshing(false);
          if (!document.hidden) timer = setTimeout(update, 5000);
        }
      }
    }
    const changeVisibility = () => {
      clearTimeout(timer);
      if (!document.hidden) void update();
    };
    document.addEventListener("visibilitychange", changeVisibility);
    void update();
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", changeVisibility);
    };
  }, [filter, before]);

  async function reconnect() {
    setRequestingReconnect(true);
    setReconnectError("");
    try {
      const response = await fetch("/api/collector", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (!response.ok) throw new Error("Reconnect request failed");
      setData((current) => current?.collector ? {
        ...current,
        collector: { ...current.collector, refreshPending: true },
      } : current);
    } catch {
      setReconnectError("Could not request a reconnect. Try again.");
    } finally {
      setRequestingReconnect(false);
    }
  }

  const status = error ? "error" : data?.status ?? "offline";
  const collector = data?.collector;
  const stats = data?.stats;
  const rounds = data?.history ?? [];
  const total = stats ? stats.wins + stats.losses + stats.neutral : undefined;
  const metrics = [
    { label: "Rounds tracked", value: total, detail: "All recorded rounds", icon: Gauge, tone: "purple" },
    { label: "Total wins", value: stats?.wins, detail: "Above 1.40×", icon: TrendingUp, tone: "green" },
    { label: "Total losses", value: stats?.losses, detail: "Below 1.40×", icon: TrendingDown, tone: "red" },
    { label: "Lost cycles", value: stats ? stats.cycle - 1 : undefined, detail: "10 losses per cycle", icon: Crosshair, tone: "blue" },
  ];

  return (
    <div className="shell">
      <aside className="sidebar">
        <a href="#overview" className="brand">
          <span className="brand-mark"><Plane size={20} strokeWidth={2.2} aria-hidden="true" /></span>
          <span>Aviator<span className="brand-sub">MONITOR</span></span>
        </a>
        <nav aria-label="Dashboard" className="sidebar-nav">
          <a className="nav-primary" href="#overview"><LayoutGrid size={18} aria-hidden="true" /> Overview</a>
          <a href="#history"><History size={18} aria-hidden="true" /> Round history</a>
        </nav>
        <div className="sidebar-foot">
          <span className="sidebar-foot-icon"><Database size={16} aria-hidden="true" /></span>
          <div><strong>Round storage</strong><span>{data?.sample ? "Sample mode" : "PostgreSQL"}</span></div>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumb"><span>Aviator Monitor</span><ChevronRight size={14} aria-hidden="true" /><strong>Overview</strong></div>
          <div className={`status status-${status}`} role="status"><span className="dot" />{statuses[status]}</div>
        </header>

        <main className="main-content" id="overview">
          <div className="overview-heading">
            <div>
              <h1>Round overview</h1>
              <p>Crash multipliers, win and loss counters, and cycle history.</p>
            </div>
            <div className="source-label"><Radio size={16} aria-hidden="true" /> BetForward <span>·</span> Aviator</div>
          </div>

          <section aria-label="Round totals" className="metric-grid">
            {metrics.map(({ label, value, detail, icon: Icon, tone }) => (
              <article className="metric panel" key={label}>
                <div className="metric-top">
                  <h2>{label}</h2>
                  <span className={`metric-icon metric-${tone}`}><Icon size={16} aria-hidden="true" /></span>
                </div>
                <div className="metric-value">{formatCount(value)}</div>
                <p>{detail}</p>
              </article>
            ))}
          </section>

          {collector && (
            <section className="panel collector-panel" aria-label="Collector controls">
              <div>
                <h2>Collector</h2>
                <p>
                  Last heartbeat {collector.heartbeatAt ? `${displayTimestamp(collector.heartbeatAt).time} UTC` : "—"}
                  <span className="mx-2" aria-hidden="true">·</span>
                  Last reconnect {collector.refreshedAt ? `${displayTimestamp(collector.refreshedAt).time} UTC` : "—"}
                </p>
                {collector.refreshPending && <p role="status">Reconnect queued</p>}
                {reconnectError && <p role="alert">{reconnectError}</p>}
              </div>
              {collector.canReconnect && (
                <button className="collector-button" type="button" onClick={reconnect}
                  disabled={error || requestingReconnect || collector.refreshPending}>
                  <RefreshCw size={15} aria-hidden="true" />
                  {requestingReconnect ? "Requesting…" : "Reconnect browser"}
                </button>
              )}
            </section>
          )}

          <div className="activity-grid">
            <CrashChart rounds={data?.recent ?? []} />
            <CyclePanel stats={stats} />
          </div>

          <section className="panel history-panel" aria-labelledby="history-title" id="history">
            <div className="panel-heading">
              <div>
                <div className="flex items-center gap-2.5">
                  <History size={18} className="accent" aria-hidden="true" />
                  <h2 id="history-title">Round history</h2>
                </div>
                <p>Completed rounds and their recorded timestamps</p>
              </div>
              <div className="segmented" role="group" aria-label="Filter round history">
                {filters.map(({ value, label }) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={filter === value}
                    onClick={() => {
                      if (filter === value) return;
                      setRefreshing(true);
                      setCursors([]);
                      setFilter(value);
                    }}
                  >{label}</button>
                ))}
              </div>
            </div>
            <div className="table-scroll" aria-busy={refreshing}>
              <table>
                <thead><tr>
                  <th scope="col">Round</th>
                  <th scope="col">Crash time (UTC)</th>
                  <th scope="col">Multiplier</th>
                  <th scope="col">Outcome</th>
                  <th scope="col">Cycle</th>
                </tr></thead>
                <tbody>
                  {rounds.map((round) => {
                    const { date, time } = displayTimestamp(round.timestamp);
                    return (
                      <tr key={round.id}>
                        <td className="round-id">#{round.roundId}</td>
                        <td>
                          <time dateTime={round.timestamp} title={round.sourceTimestamp ?? "Time observed by the browser"}>{time}</time>
                          <span className="table-date">{date} · {round.timeSource === "provider" ? "Provider" : "Observed"}</span>
                        </td>
                        <td className={`multiplier multiplier-${round.outcome}`}>{displayMultiplier(round.multiplier)}</td>
                        <td><span className={`outcome outcome-${round.outcome}`}><i className={`dot dot-${round.outcome}`} />{round.outcome}</span></td>
                        <td>#{round.cycle}{round.cycleClosed && <span className="closed-badge">Lost</span>}</td>
                      </tr>
                    );
                  })}
                  {!rounds.length && <tr><td className="table-empty" colSpan={5}>{error ? "The round database is unavailable." : "No matching rounds yet."}</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="table-footer">
              <p><CircleHelp size={15} aria-hidden="true" /> Observed times come from the collector’s browser.</p>
              <div className="pagination">
                <button
                  type="button"
                  aria-label="Previous page"
                  disabled={refreshing || !cursors.length}
                  onClick={() => {
                    setRefreshing(true);
                    setCursors(cursors.slice(0, -1));
                  }}
                ><ChevronLeft size={17} aria-hidden="true" /></button>
                <span>{cursors.length * HISTORY_LIMIT + (rounds.length ? 1 : 0)}–{cursors.length * HISTORY_LIMIT + rounds.length}</span>
                <button
                  type="button"
                  aria-label="Next page"
                  disabled={refreshing || !data?.nextCursor}
                  onClick={() => {
                    if (!data?.nextCursor) return;
                    setRefreshing(true);
                    setCursors([...cursors, data.nextCursor]);
                  }}
                ><ChevronRight size={17} aria-hidden="true" /></button>
              </div>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
