// SPDX-License-Identifier: AGPL-3.0-only
// T8: the approval prompt in the main window (test/T8-CONTRACT.md section 4): one registration at a time, oldest first.
// "Allow <Host> to use Jolt?", the folders the app asks to write into without asking (its grants), Allow and Deny.
import { useCallback, useEffect, useState } from "react";
import type { JoltRegistration } from "../contract";
import type { HostAppsSource } from "./hostApps";
import { hostLabel } from "./model";

export function useApprovals(source: HostAppsSource | undefined) {
  const [list, setList] = useState<JoltRegistration[]>([]);
  const [busy, setBusy] = useState(false);
  const reload = useCallback(() => {
    if (!source) return;
    // Only a real change re-renders the window.
    source.registrations().then(
      (next) => setList((cur) => (JSON.stringify(cur) === JSON.stringify(next) ? cur : next)),
      () => undefined,
    );
  }, [source]);
  useEffect(() => {
    if (!source) return;
    const off = source.onChanged(reload);
    reload();
    // A slow event stream must not hide a prompt for long: read again now and then while the window is open (A).
    const t = setInterval(reload, 3000);
    return () => {
      off();
      clearInterval(t);
    };
  }, [source, reload]);
  const decide = useCallback(
    async (id: string, allow: boolean) => {
      if (!source) return;
      setBusy(true);
      try {
        await source.decide(id, allow);
        setList((l) => l.filter((r) => r.id !== id));
      } finally {
        setBusy(false);
        reload();
      }
    },
    [source, reload],
  );
  return { current: list[0] ?? null, busy, decide };
}

export function ApprovalPrompt({ reg, busy, decide }: { reg: JoltRegistration; busy: boolean; decide: (id: string, allow: boolean) => void }) {
  const host = hostLabel(reg.app);
  const grants = reg.grants ?? null;
  return (
    <div className="modalback">
      <div className="modal approve" role="dialog" aria-modal="true" aria-labelledby="approval-title" data-testid="approval-prompt" data-app={reg.app}>
        <b className="mtitle" id="approval-title">
          Allow {host} to use Jolt?
        </b>
        <span className="hint">
          {host} wants to open Jolt&apos;s picker, save into Jolt and read the items it put there. You choose every file it gets.
        </span>
        <div data-testid="approval-grants">
          {grants === null ? (
            <span className="hint">It names no folders, so it may write anywhere in Shared and on this PC without asking.</span>
          ) : grants.length === 0 ? (
            <span className="hint">It may not write into any folder without asking.</span>
          ) : (
            <>
              <span className="hint">It may write into these folders without asking:</span>
              <ul className="agrants">
                {grants.map((g) => (
                  <li key={`${g.scope}:${g.folder}`}>
                    {g.scope === "shared" ? "Shared" : "Local"} <code>{g.folder}</code>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div className="mfoot">
          <button type="button" className="btn" data-testid="approval-deny" disabled={busy} onClick={() => decide(reg.id, false)}>
            Deny
          </button>
          <button type="button" className="btn primary" data-testid="approval-allow" disabled={busy} onClick={() => decide(reg.id, true)}>
            Allow
          </button>
        </div>
      </div>
    </div>
  );
}
