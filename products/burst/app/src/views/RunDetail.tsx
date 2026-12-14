// SPDX-License-Identifier: AGPL-3.0-only
// The right sidebar's run detail panel (B07, SPEC "Right sidebar: run detail panel"): agent, role, status chip; planned
// vs actual start, duration, device, trigger, account; schedule in words and the next 5 occurrences; Logs (last 200
// lines, Open full log); Outputs (Open in Jolt); Summary (Send to Distill); Open in Shatter; GitHub links (iron runs).
// The buttons are contract calls to Netting core through the data client (ISSUES row 4, Draft).
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Client } from "../data/client";
import { detailOf, FULL_LOG_TAIL, LOG_TAIL } from "../data/detail";
import type { ShellState } from "../shell/store";
import { conflictsByRun, viewBlocks } from "../shell/store";
import { RULE_WORD } from "./columns";

const STATUS_WORD: Record<string, string> = {
  planned: "Planned", queued: "Queued", running: "Running", succeeded: "Succeeded", failed: "Failed",
  cancelled: "Cancelled", skipped: "Skipped", missed: "Missed", parked: "Parked",
};

type LogState = { runId: string; lines: string[] | null; full: boolean; error: string | null };
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

function Row({ label, testId, children }: { label: string; testId: string; children: ReactNode }) {
  return (
    <div className="dl-row">
      <dt>{label}</dt>
      <dd data-testid={testId}>{children}</dd>
    </div>
  );
}

export function RunDetail({ s, client }: { s: ShellState; client: { current: Client | null } }) {
  const block = s.selectedRunId ? viewBlocks(s).find((b) => b.id === s.selectedRunId) : undefined;
  const runId = block?.run?.id ?? null;
  const [log, setLog] = useState<LogState | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // Which action buttons have a call in flight (key: action label + target), so a double click sends one call.
  // The state drives `disabled`; the ref is the synchronous guard (two clicks in one React batch see the same state).
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const inFlight = useRef(new Set<string>());
  // Each log request gets an id; only the latest request's answer is shown, so a slow tail=200 answer that lands after
  // "Open full log" (or after another run is selected) is ignored.
  const logReq = useRef(0);

  const loadLog = useCallback(
    (id: string, full: boolean) => {
      const req = ++logReq.current;
      const c = client.current;
      if (!c) {
        setLog({ runId: id, lines: null, full, error: "No Netting connection is set up." });
        return;
      }
      const latest = () => logReq.current === req;
      c.log(id, full ? FULL_LOG_TAIL : LOG_TAIL).then(
        (lines) => { if (latest()) setLog({ runId: id, lines, full, error: null }); },
        (e: unknown) => { if (latest()) setLog({ runId: id, lines: null, full, error: msg(e) }); },
      );
    },
    [client],
  );

  useEffect(() => {
    setNote(null);
    inFlight.current = new Set();
    setPending(new Set());
    if (!runId) {
      logReq.current++;
      setLog(null);
      return;
    }
    setLog({ runId, lines: null, full: false, error: null });
    loadLog(runId, false);
  }, [runId, loadLog]);

  if (!block) {
    return <p className="empty-line">Select a run on the planner to see when it runs and what it produced.</p>;
  }
  const d = detailOf(block, s.data, s.now);
  const r = d.run;
  const busy = (key: string) => pending.has(key);
  const act = (key: string, label: string, call: (c: Client) => Promise<void>) => () => {
    const c = client.current;
    if (!c) return setNote("No Netting connection is set up.");
    if (inFlight.current.has(key)) return;
    const flight = inFlight.current;
    flight.add(key);
    const done = () => {
      flight.delete(key);
      setPending((cur) => { const next = new Set(cur); next.delete(key); return next; });
    };
    setPending((cur) => new Set(cur).add(key));
    setNote(`${label}…`);
    call(c).then(
      () => { done(); setNote(`${label}: sent`); },
      (e: unknown) => { done(); setNote(`${label} failed: ${msg(e)}`); },
    );
  };

  return (
    <section className="detail" data-testid="run-detail" aria-label="Run detail">
      <div className="detail-head">
        <div className="detail-agent" data-testid="detail-agent">
          <b>{d.agentName}</b>
          {d.role ? <span className="detail-role"> · {d.role}</span> : null}
        </div>
        <span className="chip" data-testid="detail-status" data-status={d.status}>{STATUS_WORD[d.status] ?? d.status}</span>
      </div>

      <dl className="dl">
        <Row label="Planned" testId="detail-planned">{d.planned ?? "—"}</Row>
        <Row label="Actual" testId="detail-actual">{d.actual ?? (r ? "Not started" : "No run yet")}</Row>
        <Row label="Duration" testId="detail-duration">{d.duration ?? "—"}</Row>
        <Row label="Device" testId="detail-device">{d.deviceName}</Row>
        <Row label="Trigger" testId="detail-trigger">{d.trigger ?? "—"}</Row>
        <Row label="Account" testId="detail-account">{d.account ?? "—"}</Row>
      </dl>

      {/* B09 (SPEC): the conflicts this run is part of. */}
      {(() => {
        const mine = conflictsByRun(s).get(block.id) ?? [];
        return mine.length ? (
          <>
            <div className="label">Conflicts</div>
            <ul className="detail-conflicts" data-testid="detail-conflicts">
              {mine.map((c) => (
                <li key={c.id} data-testid="detail-conflict" data-rule={c.rule} data-severity={c.severity}>
                  {RULE_WORD[c.rule] ?? c.rule} ({c.severity}), with {c.runIds.filter((id) => id !== block.id).join(", ") || "no other run"}
                </li>
              ))}
            </ul>
          </>
        ) : null;
      })()}

      <div className="label">Schedule</div>
      <p className="detail-text" data-testid="detail-schedule">{d.scheduleWords ?? "No schedule"}</p>
      {d.schedule ? (
        <>
          <div className="label">Next 5</div>
          <ol className="detail-next" data-testid="detail-next">
            {d.next.map((n, i) => <li key={`${i}:${n}`}>{n}</li>)}
          </ol>
        </>
      ) : null}

      {r ? (
        <>
          <div className="label">Logs</div>
          <pre className="detail-log" data-testid="detail-log">
            {log?.error ? `Could not load the log: ${log.error}` : log?.lines ? (log.lines.length ? log.lines.join("\n") : "No log lines.") : "Loading…"}
          </pre>
          {!log?.full ? (
            <button type="button" className="ctl" data-testid="open-full-log" onClick={() => loadLog(r.id, true)}>Open full log</button>
          ) : null}

          <div className="label">Outputs</div>
          {r.outputs.length ? (
            <ul className="detail-outputs">
              {r.outputs.map((o, i) => (
                <li key={`${i}:${o.joltPath}`} className="detail-output" data-testid="detail-output">
                  <span className="detail-file" title={o.joltPath}>{o.joltPath.split("/").pop()}</span>
                  <button type="button" className="ctl" disabled={busy(`jolt:${i}`)} onClick={act(`jolt:${i}`, "Open in Jolt", (c) => c.openInJolt(o.joltPath))}>Open in Jolt</button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-line">No outputs.</p>
          )}

          <div className="label">Summary</div>
          <div className="detail-summary" data-testid="detail-summary">
            <p className="detail-text">{r.summary ?? "No summary."}</p>
            <button type="button" className="ctl" data-testid="send-distill" disabled={busy("distill")} onClick={act("distill", "Send to Distill", (c) => c.sendToDistill(r.id, d.distillSummary))}>Send to Distill</button>
          </div>

          {r.sessionRef ? (
            <button type="button" className="ctl" data-testid="open-shatter" disabled={busy("shatter")} onClick={act("shatter", "Open in Shatter", (c) => c.openInShatter(r.sessionRef!))}>Open in Shatter</button>
          ) : null}

          {d.github.length ? (
            <>
              <div className="label">GitHub</div>
              <div className="detail-github" data-testid="detail-github">
                {d.github.map((g, i) => (
                  <a key={`${i}:${g.key}`} href={g.href} target="_blank" rel="noreferrer noopener">{g.label}</a>
                ))}
              </div>
            </>
          ) : null}
        </>
      ) : (
        <p className="empty-line" data-testid="detail-no-run">No run yet</p>
      )}
      {note ? <p className="empty-line" role="status">{note}</p> : null}
    </section>
  );
}
