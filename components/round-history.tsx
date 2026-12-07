"use client";

import { RefreshCw } from "lucide-react";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import type { HistoryFilter, Round, RoundHistory as HistoryPage } from "@/lib/dashboard-types";
import { displayMultiplier, displayTimestamp } from "@/lib/format-round";

const filters: { value: HistoryFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "win", label: "Wins" },
  { value: "loss", label: "Losses" },
];

const RoundRows = memo(function RoundRows({ rounds }: { rounds: Round[] }) {
  return (
    <tbody className="history-batch">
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
            <td>losestreak{round.loseStreak}</td>
            <td>{round.totalWins}</td>
            <td>#{round.cycle}{round.cycleClosed && <span className="closed-badge">10-loss streak</span>}</td>
          </tr>
        );
      })}
    </tbody>
  );
});

function HistoryFeed({ filter, initial }: { filter: HistoryFilter; initial: HistoryPage | null }) {
  const [batches, setBatches] = useState<Round[][]>(initial?.history.length ? [initial.history] : []);
  const [cursor, setCursor] = useState(initial?.nextCursor ?? null);
  const [state, setState] = useState<"idle" | "loading" | "error">(initial ? "idle" : "loading");
  const inFlight = useRef<{ controller: AbortController; background: boolean } | null>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const head = useRef(initial?.history ?? []);

  const loadPage = useCallback(async (before: string | null, background = false) => {
    if (inFlight.current) {
      if (background || !inFlight.current.background) return;
      inFlight.current.controller.abort();
    }
    const request = new AbortController();
    inFlight.current = { controller: request, background };
    if (!background) setState("loading");
    try {
      const params = new URLSearchParams({ outcome: filter });
      if (before) params.set("before", before);
      const response = await fetch(`/api/history?${params}`, { signal: request.signal });
      if (!response.ok) throw new Error("History request failed");
      const page: HistoryPage = await response.json();
      if (request.signal.aborted) return;
      if (before) {
        if (page.history.length) setBatches((current) => [...current, page.history]);
      } else {
        if (background && (window.scrollY > 120 || JSON.stringify(head.current) === JSON.stringify(page.history))) return;
        head.current = page.history;
        setBatches(page.history.length ? [page.history] : []);
      }
      setCursor(page.nextCursor);
      setState("idle");
    } catch {
      if (!request.signal.aborted && !background) setState("error");
    } finally {
      if (inFlight.current?.controller === request) inFlight.current = null;
    }
  }, [filter]);

  useEffect(() => {
    if (!initial) void loadPage(null);
    return () => {
      inFlight.current?.controller.abort();
      inFlight.current = null;
    };
  }, [initial, loadPage]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden && window.scrollY <= 120) void loadPage(null, true);
    }, 5000);
    return () => clearInterval(timer);
  }, [loadPage]);

  useEffect(() => {
    if (!cursor || state !== "idle" || !sentinel.current || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        observer.disconnect();
        void loadPage(cursor);
      }
    }, { rootMargin: "0px 0px 320px" });
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [cursor, loadPage, state]);

  return (
    <>
      <div className="table-scroll" aria-busy={state === "loading"}>
        <table aria-label="Round history">
          <thead><tr>
            <th scope="col">Round</th>
            <th scope="col">Crash time (UTC)</th>
            <th scope="col">Multiplier</th>
            <th scope="col">Outcome</th>
            <th scope="col">Lose streak</th>
            <th scope="col">Win</th>
            <th scope="col">Cycle</th>
          </tr></thead>
          {batches.map((rounds) => <RoundRows key={rounds[0].id} rounds={rounds} />)}
          {!batches.length && (
            <tbody><tr><td className="table-empty" colSpan={7}>
              {state === "idle" ? "No matching rounds yet." : state === "loading" ? "Loading rounds…" : "Round history is unavailable."}
            </td></tr></tbody>
          )}
        </table>
      </div>
      <div className="table-footer" ref={sentinel}>
        <span role="status">
          {state === "loading" ? "Loading rounds…" : state === "error" ? "Could not load rounds." : cursor ? "" : batches.length ? "End of history" : ""}
        </span>
        {(cursor || state === "error") && (
          <button type="button" className="collector-button" disabled={state === "loading"} onClick={() => void loadPage(cursor)}>
            {state === "error" ? "Try again" : "Load more"}
          </button>
        )}
      </div>
    </>
  );
}

export function RoundHistory({ initial }: { initial: HistoryPage | null }) {
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const [revision, setRevision] = useState(0);

  return (
    <section className="panel history-panel" aria-label="History">
      <div className="panel-heading">
        <div className="segmented" role="group" aria-label="Filter round history">
          {filters.map(({ value, label }) => (
            <button type="button" key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>
              {label}
            </button>
          ))}
        </div>
        <button type="button" className="collector-button" onClick={() => setRevision((value) => value + 1)}>
          <RefreshCw size={15} aria-hidden="true" /> Refresh latest
        </button>
      </div>
      <HistoryFeed key={`${filter}-${revision}`} filter={filter} initial={filter === "all" && revision === 0 ? initial : null} />
    </section>
  );
}
