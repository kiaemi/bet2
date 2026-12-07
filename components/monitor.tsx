"use client";

import {
  Activity, Crosshair, Gauge, Radio, RefreshCw, TrendingDown, TrendingUp,
} from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";
import { DashboardHeader } from "@/components/dashboard-header";
import { ExportRounds } from "@/components/export-rounds";
import { LOSS_LIMIT, type Dashboard, type Round } from "@/lib/dashboard-types";
import { displayMultiplier, displayTimestamp } from "@/lib/format-round";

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

const formatCount = (value: number | undefined) => value === undefined ? "—" : value.toLocaleString("en-US");

function CrashChart({ rounds }: { rounds: Round[] }) {
  const [windowSize, setWindowSize] = useState(24);
  const [activeRoundId, setActiveRoundId] = useState<string | null>(null);
  const recent = rounds.slice(0, windowSize).reverse();
  const max = Math.max(5, ...recent.map((round) => Number(round.multiplier)));
  const rawStep = max / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = ([1, 2, 2.5, 5, 10].find((candidate) => candidate * magnitude >= rawStep) ?? 10) * magnitude;
  const ceiling = step * 4;
  const gridLevels = [4, 3, 2, 1, 0].map((level) => level * step);
  const activeIndex = recent.findIndex((round) => round.id === activeRoundId);
  const activeRound = recent[activeIndex];
  const activeTime = activeRound && displayTimestamp(activeRound.timestamp);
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
            <div className="bar-list" onPointerLeave={() => setActiveRoundId(null)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setActiveRoundId(null);
              }}>
              {recent.map((round) => (
                <button
                  type="button"
                  className="bar-target"
                  key={round.id}
                  aria-label={`Round ${round.roundId}, ${displayMultiplier(round.multiplier)}, ${round.outcome}`}
                  aria-describedby={activeRoundId === round.id ? "chart-round-tooltip" : undefined}
                  onPointerEnter={() => setActiveRoundId(round.id)}
                  onFocus={() => setActiveRoundId(round.id)}
                  onBlur={() => setActiveRoundId((current) => current === round.id ? null : current)}
                  onClick={() => setActiveRoundId(round.id)}
                >
                  <span className={`bar bar-${round.outcome}`} aria-hidden="true"
                    style={{ height: `${Number(round.multiplier) / ceiling * 100}%` }} />
                </button>
              ))}
            </div>
            <div className="threshold-line" style={{ bottom: `${1.4 / ceiling * 100}%` }}>
              <span>1.40×</span>
            </div>
            {activeRound && activeTime && (
              <div id="chart-round-tooltip" role="tooltip" className="chart-tooltip" style={{
                "--round-position": (activeIndex + 0.5) / recent.length,
                "--bar-height": `${Number(activeRound.multiplier) / ceiling * 100}%`,
              } as CSSProperties}>
                <div className="chart-tooltip-heading">
                  <strong>Round #{activeRound.roundId}</strong>
                  <span className={`outcome outcome-${activeRound.outcome}`}>{activeRound.outcome}</span>
                </div>
                <strong className={`chart-tooltip-multiplier multiplier-${activeRound.outcome}`}>
                  {displayMultiplier(activeRound.multiplier)}
                </strong>
                <dl>
                  <div className="chart-tooltip-time">
                    <dt>{activeRound.timeSource === "provider" ? "Crash time" : "Observed time"} (UTC)</dt>
                    <dd><time dateTime={activeRound.timestamp}>{activeTime.date} · {activeTime.time}</time></dd>
                  </div>
                  <div><dt>Loss streak</dt><dd>{activeRound.loseStreak}</dd></div>
                  <div><dt>Total wins</dt><dd>{activeRound.totalWins}</dd></div>
                </dl>
              </div>
            )}
          </div>
          <figcaption className="chart-times"><span>{start}</span><span>{end} UTC</span></figcaption>
        </figure>
      ) : <div className="chart-empty">Crash multipliers will appear as rounds are recorded.</div>}
      <div className="chart-legend">
        <span><i className="dot dot-win" />Above 1.40×</span>
        <span><i className="dot dot-loss" />1.40× or below</span>
      </div>
    </section>
  );
}

function CyclePanel({ stats }: { stats: Dashboard["stats"] | undefined }) {
  const losses = stats?.cycleLosses ?? 0;
  const style = {
    "--progress": `${Math.min(losses / LOSS_LIMIT, 1) * 100}%`,
  } as CSSProperties;
  return (
    <section className="panel cycle-panel" aria-labelledby="cycle-title">
      <div className="panel-heading">
        <div className="flex items-center gap-2.5">
          <Crosshair size={18} className="accent" aria-hidden="true" />
          <h2 id="cycle-title">Loss streak</h2>
        </div>
        {stats && <span className="cycle-badge">Cycle {String(stats.cycle).padStart(2, "0")}</span>}
      </div>
      <div className="progress-ring" style={style}>
        <div className="progress-center">
          <span className="ring-number">{stats ? losses : "—"}<span> / {LOSS_LIMIT}</span></span>
          <span className="ring-label">Consecutive losses</span>
        </div>
      </div>
      <div className="cycle-detail">
        <div><span className="dot dot-win" />Cycle wins <strong>{formatCount(stats?.cycleWins)}</strong></div>
        <div><span className="dot dot-loss" />Losses until alert <strong>{stats ? Math.max(0, LOSS_LIMIT - losses) : "—"}</strong></div>
      </div>
      <p className="cycle-note" role="status">
        {losses >= LOSS_LIMIT ? "10-loss streak recorded." : "A win resets the streak."}
      </p>
    </section>
  );
}

export function Monitor({ initial }: { initial: Dashboard | null }) {
  const [data, setData] = useState(initial);
  const [error, setError] = useState(!initial);
  const [requestingReconnect, setRequestingReconnect] = useState(false);
  const [reconnectError, setReconnectError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let updating = false;
    async function update() {
      if (updating || document.hidden) return;
      updating = true;
      try {
        const response = await fetch("/api/dashboard?view=overview", { signal: controller.signal, cache: "no-store" });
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
          if (!document.hidden) timer = setTimeout(update, 5000);
        }
      }
    }
    const changeVisibility = () => {
      clearTimeout(timer);
      if (!document.hidden) void update();
    };
    document.addEventListener("visibilitychange", changeVisibility);
    if (initial) timer = setTimeout(update, 5000);
    else void update();
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", changeVisibility);
    };
  }, [initial]);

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
  const total = stats ? stats.wins + stats.losses + stats.neutral : undefined;
  const metrics = [
    { label: "Rounds tracked", value: total, detail: "All recorded rounds", icon: Gauge, tone: "purple" },
    { label: "Total wins", value: stats?.wins, detail: "Above 1.40×", icon: TrendingUp, tone: "green" },
    { label: "Total losses", value: stats?.losses, detail: "1.40× or below", icon: TrendingDown, tone: "red" },
    { label: "Lost cycles", value: stats ? stats.cycle - 1 : undefined, detail: "10 consecutive losses", icon: Crosshair, tone: "blue" },
  ];

  return (
    <>
      <DashboardHeader section="Overview">
        <div className={`status status-${status}`} role="status"><span className="dot" />{statuses[status]}</div>
      </DashboardHeader>
      <main className="main-content page-enter">
        <div className="overview-heading">
          <div>
            <h1>Round overview</h1>
            <p>Crash multipliers, win and loss counters, and cycle history.</p>
          </div>
          <div className="overview-actions">
            <div className="source-label"><Radio size={16} aria-hidden="true" /> BetForward <span>·</span> Aviator</div>
            <ExportRounds />
          </div>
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
      </main>
    </>
  );
}
