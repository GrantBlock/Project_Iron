// SPDX-License-Identifier: AGPL-3.0-only
// The right sidebar's run detail panel (B07, SPEC "Right sidebar: run detail panel"): agent, role, status chip; planned
// vs actual start, duration, device, trigger, account; schedule in words and the next 5 occurrences; Logs (last 200
// lines, Open full log); Outputs (Open in Jolt); Summary (Send to Distill); Open in Shatter; GitHub links (iron runs).
// The buttons are contract calls to Netting core through the data client (ISSUES row 4, Draft).
import { useEffect, useState, type ReactNode } from "react";
import type { Client } from "../data/client";
import { detailOf, FULL_LOG_TAIL, LOG_TAIL } from "../data/detail";
import type { ShellState } from "../shell/store";
import { weekBlocks } from "../shell/store";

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
  const block = s.selectedRunId ? weekBlocks(s).find((b) => b.id === s.selectedRunId) : undefined;
  const runId = block?.run?.id ?? null;
  const [log, setLog] = useState<LogState | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const loadLog = (id: string, full: boolean) => {
    const c = client.current;
    if (!c) {
      setLog({ runId: id, lines: null, full, error: "No Netting connection is set up." });
      return;
    }
    c.log(id, full ? FULL_LOG_TAIL : LOG_TAIL).then(
      (lines) => setLog((cur) => (cur?.runId === id ? { runId: id, lines, full, error: null } : cur)),
      (e: unknown) => setLog((cur) => (cur?.runId === id ? { runId: id, lines: null, full, error: msg(e) } : cur)),
    );
  };

  useEffect(() => {
    setNote(null);
    if (!runId) {
      setLog(null);
      return;
    }
    setLog({ runId, lines: null, full: false, error: null });
    loadLog(runId, false);
    // loadLog reads only the client ref: re-run on a new run only.
  }, [runId]);

  if (!block) {
    return <p className="empty-line">Select a run on the planner to see when it runs and what it produced.</p>;
  }
  const d = detailOf(block, s.data, s.now);
  const r = d.run;
  const act = (label: string, call: (c: Client) => Promise<void>) => () => {
    const c = client.current;
    if (!c) return setNote("No Netting connection is set up.");
    setNote(`${label}…`);
    call(c).then(
      () => setNote(`${label}: sent`),
      (e: unknown) => setNote(`${label} failed: ${msg(e)}`),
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

      <div className="label">Schedule</div>
      <p className="detail-text" data-testid="detail-schedule">{d.scheduleWords ?? "No schedule"}</p>
      {d.schedule ? (
        <>
          <div className="label">Next 5</div>
          <ol className="detail-next" data-testid="detail-next">
            {d.next.map((n) => <li key={n}>{n}</li>)}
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
              {r.outputs.map((o) => (
                <li key={o.joltPath} className="detail-output" data-testid="detail-output">
                  <span className="detail-file" title={o.joltPath}>{o.joltPath.split("/").pop()}</span>
                  <button type="button" className="ctl" onClick={act("Open in Jolt", (c) => c.openInJolt(o.joltPath))}>Open in Jolt</button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-line">No outputs.</p>
          )}

          <div className="label">Summary</div>
          <div className="detail-summary" data-testid="detail-summary">
            <p className="detail-text">{r.summary ?? "No summary."}</p>
            <button type="button" className="ctl" data-testid="send-distill" onClick={act("Send to Distill", (c) => c.sendToDistill(r.id, d.distillSummary))}>Send to Distill</button>
          </div>

          {r.sessionRef ? (
            <button type="button" className="ctl" data-testid="open-shatter" onClick={act("Open in Shatter", (c) => c.openInShatter(r.sessionRef!))}>Open in Shatter</button>
          ) : null}

          {d.github.length ? (
            <>
              <div className="label">GitHub</div>
              <div className="detail-github" data-testid="detail-github">
                {d.github.map((g) => (
                  <a key={g.key} href={g.href} target="_blank" rel="noreferrer noopener">{g.label}</a>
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
