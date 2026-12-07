"use client";

import { Download } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { downloadRounds } from "@/lib/download-rounds";

type ExportScope = "all" | "dates" | "latest";

export function ExportRounds() {
  const dialog = useRef<HTMLDialogElement>(null);
  const inFlight = useRef<AbortController | null>(null);
  const [scope, setScope] = useState<ExportScope>("all");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<number | null>(null);

  useEffect(() => () => inFlight.current?.abort(), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    setError("");

    const form = new FormData(event.currentTarget);
    const params = new URLSearchParams();
    let maximum: number | null = null;
    let label = "all";
    if (scope === "dates") {
      const from = String(form.get("from"));
      const to = String(form.get("to"));
      if (from > to) {
        setError("The start date must be on or before the end date.");
        return;
      }
      params.set("from", from);
      params.set("to", to);
      label = `${from}-to-${to}`;
    } else if (scope === "latest") {
      maximum = Number(form.get("count"));
      if (!Number.isSafeInteger(maximum) || maximum < 1) {
        setError("Enter a whole number of rounds greater than zero.");
        return;
      }
      label = `latest-${maximum}`;
    }

    const request = new AbortController();
    inFlight.current = request;
    setProgress(0);
    try {
      await downloadRounds(params, maximum, label, request.signal, setProgress);
      dialog.current?.close();
    } catch (issue) {
      if (!request.signal.aborted) {
        setError(issue instanceof Error ? issue.message : "The workbook could not be created. Try again.");
      }
    } finally {
      if (inFlight.current === request) {
        inFlight.current = null;
        setProgress(null);
      }
    }
  }

  return (
    <>
      <button type="button" className="collector-button" onClick={() => dialog.current?.showModal()}>
        <Download size={16} aria-hidden="true" /> Export to Excel
      </button>
      <dialog ref={dialog} className="export-dialog" aria-labelledby="export-title" onClose={() => {
        inFlight.current?.abort();
        inFlight.current = null;
        setProgress(null);
        setError("");
      }}>
        <form onSubmit={submit}>
          <h2 id="export-title">Export to Excel</h2>
          <p>Download round history and multiplier counts as an Excel workbook.</p>
          <fieldset disabled={progress !== null}>
            <label>
              Export range
              <select value={scope} onChange={(event) => {
                setScope(event.target.value as ExportScope);
                setError("");
              }}>
                <option value="all">All saved rounds</option>
                <option value="dates">Date range (UTC)</option>
                <option value="latest">Latest rounds</option>
              </select>
            </label>
            {scope === "dates" && (
              <div className="export-dates">
                <label>From (UTC)<input type="date" name="from" required /></label>
                <label>Through (UTC)<input type="date" name="to" required /></label>
              </div>
            )}
            {scope === "latest" && (
              <label>Number of recent rounds<input type="number" name="count" min="1" step="1" defaultValue="100" required /></label>
            )}
          </fieldset>
          {error && <p className="export-error" role="alert">{error}</p>}
          {progress !== null && <p role="status">{progress === 0 ? "Reading round history…" : `Preparing ${progress.toLocaleString("en-US")} rounds…`}</p>}
          <div className="export-actions">
            <button type="button" className="collector-button" onClick={() => dialog.current?.close()}>Cancel</button>
            <button type="submit" className="collector-button export-submit" disabled={progress !== null}>Download Excel</button>
          </div>
        </form>
      </dialog>
    </>
  );
}
