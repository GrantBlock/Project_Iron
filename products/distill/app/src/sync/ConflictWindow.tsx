// SPDX-License-Identifier: AGPL-3.0-only
// T8: the in-app stand-in for Jolt's conflict window (design screen 7, Conflict.dc.html; ISSUES 8). A modal dialog over
// the page with two steps: pick (both versions side by side, Save as a copy, Merge…, Overwrite) and merge (the
// non-overlapping changes already in, a choice per overlap). It only answers; the app applies the choice
// (src/sync/controller.ts). Escape and the close button answer null: nothing is written. When the note is missing on the
// host (`theirs: null`, round 2 choice a) only Save as a copy can be chosen.
import { useEffect, useMemo, useRef, useState } from "react";
import { diffLines, merge3, splitLines, type MergePick } from "./merge";
import type { ConflictRequest, ConflictResolution } from "./types";

interface Props {
  req: ConflictRequest;
  answer(r: ConflictResolution | null): void;
}

/** Each line of a side, and whether it changed against the base (an overlapping change in its own colour). */
function markedLines(req: ConflictRequest, side: "mine" | "theirs"): { text: string; kind: "same" | "change" | "overlap" }[] {
  const theirs = req.theirs ?? "";
  const lines = splitLines(side === "mine" ? req.mine : theirs);
  if (req.theirs === null) return lines.map((text) => ({ text, kind: "same" as const }));
  if (req.base === null) return lines.map((text) => ({ text, kind: "overlap" as const }));
  const base = splitLines(req.base);
  const own = diffLines(base, lines, side);
  const other = diffLines(base, splitLines(side === "mine" ? theirs : req.mine), side === "mine" ? "theirs" : "mine");
  // As merge3 (Planner choice b): changes that touch (neighbouring lines, an insert at the other's edge) overlap.
  const touches = (a: { b0: number; b1: number }, b: { b0: number; b1: number }) => a.b0 <= b.b1 && b.b0 <= a.b1;
  const out = lines.map((text) => ({ text, kind: "same" as "same" | "change" | "overlap" }));
  for (const h of own) {
    const kind = other.some((o) => touches(h, o)) ? "overlap" : "change";
    for (let i = h.s0; i < h.s1; i++) out[i].kind = kind;
  }
  return out;
}

function Version({ req, side }: { req: ConflictRequest; side: "mine" | "theirs" }) {
  const lines = useMemo(() => markedLines(req, side), [req, side]);
  return (
    <pre className="cw-text" data-testid={side === "mine" ? "conflict-mine-text" : "conflict-theirs-text"}>
      {lines.map((l, i) =>
        l.kind === "same" ? (
          <span key={i}>{l.text}</span>
        ) : (
          <span key={i} className={`cw-change ${l.kind}`} data-testid="conflict-change">
            {l.text.replace(/\r?\n$/, "")}
          </span>
        ),
      )}
    </pre>
  );
}

/** The heading the text before an overlap is under ("Scope"), to name the overlap's box. */
function headingBefore(text: string): string | null {
  const lines = text.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(lines[i].replace(/\r$/, ""));
    if (m) return m[1];
  }
  return null;
}

export function ConflictWindow({ req, answer }: Props) {
  const [step, setStep] = useState<"pick" | "merge">("pick");
  const missing = req.theirs === null;
  const result = useMemo(() => merge3(req.base, req.mine, req.theirs ?? req.mine), [req]);
  const [picks, setPicks] = useState<MergePick[]>(() => Array.from({ length: result.overlaps }, () => "theirs" as MergePick));
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      answer(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [answer]);

  const n = result.nonOverlapping;
  const summary = `${n} ${n === 1 ? "change" : "changes"} don't overlap · ${result.overlaps} does`;
  const before = (index: number) => {
    let acc = "";
    for (const s of result.segments) {
      if (s.kind === "overlap" && s.index === index) break;
      acc += s.kind === "text" ? s.text : s.theirs;
    }
    return headingBefore(acc);
  };
  const pickText = (i: number, p: MergePick) => {
    const s = result.segments.find((x) => x.kind === "overlap" && x.index === i);
    if (!s || s.kind !== "overlap") return "";
    return p === "mine" ? s.mine : p === "theirs" ? s.theirs : s.mine + s.theirs;
  };

  return (
    <div className="cw-scrim" data-testid="conflict-scrim">
      <div className="cw" role="dialog" aria-modal="true" aria-label="Jolt · Conflict" data-testid="conflict-window" tabIndex={-1} ref={box}>
        <div className="cw-bar" data-testid="conflict-titlebar">
          <button type="button" className="cw-close" data-testid="conflict-close" aria-label="Close" onClick={() => answer(null)}>
            ×
          </button>
          <span className="cw-mark" aria-hidden="true">
            J
          </span>
          <b className="cw-title" data-testid="conflict-title">
            Jolt · Conflict
          </b>
          <span className="cw-path" data-testid="conflict-path">
            {req.libraryName}/{req.path}
          </span>
          <span className="grow" />
          <span className="cw-revs" data-testid="conflict-revs">
            base rev {req.baseRev} · server rev {missing ? "none" : req.theirsRev}
          </span>
        </div>
        {step === "pick" ? (
          <>
            <div className="cw-cols">
              <div className="cw-col">
                <div className="cw-head" data-testid="conflict-mine">
                  <b>This PC · {req.thisPC}</b> <span className="cw-hint">· your version, kept until you choose</span>
                </div>
                <Version req={req} side="mine" />
              </div>
              <div className="cw-col">
                <div className="cw-head" data-testid="conflict-theirs">
                  <b>Netting · {missing ? "not on the host" : `from ${req.theirsPC}`}</b> {missing ? null : <span className="cw-hint">· rev {req.theirsRev}</span>}
                </div>
                {missing ? (
                  <div className="cw-missing" data-testid="conflict-host-missing">
                    This note was moved or deleted on the Netting host, so your changes could not be saved to it. Save your version as a copy to keep it; Merge and Overwrite need the host's version.
                  </div>
                ) : (
                  <Version req={req} side="theirs" />
                )}
              </div>
            </div>
            <div className="cw-foot" data-testid="conflict-footer">
              <span className="cw-summary" data-testid="conflict-summary">
                {missing ? "Only a copy can keep your version" : summary}
              </span>
              <span className="grow" />
              <button type="button" className="cw-btn" data-testid="conflict-copy" onClick={() => answer({ choice: "copy", copyPath: req.suggestedCopyPath })}>
                Save as a copy
              </button>
              <button type="button" className="cw-btn primary" data-testid="conflict-merge" disabled={missing} onClick={() => !missing && setStep("merge")}>
                Merge…
              </button>
              <button type="button" className="cw-btn danger" data-testid="conflict-overwrite" disabled={missing} onClick={() => !missing && answer({ choice: "overwrite" })}>
                Overwrite
              </button>
            </div>
          </>
        ) : (
          <div className="cw-merge" data-testid="conflict-merge-view">
            <div className="cw-intro" data-testid="conflict-merge-intro">
              {result.overlaps ? `Changes that don't overlap are already in. Choose for the ${result.overlaps === 1 ? "one that does" : "ones that do"}:` : "Changes that don't overlap are already in. Nothing overlaps: save the merged version."}
            </div>
            <pre className="cw-merged" data-testid="conflict-merged-text">
              {result.text(picks)}
            </pre>
            {Array.from({ length: result.overlaps }, (_, i) => (
              <div key={i} className="cw-overlap" data-testid="merge-overlap" data-index={i}>
                <div className="cw-overlap-title">{[`Overlap ${i + 1}`, before(i)].filter(Boolean).join(" · ")}</div>
                <div className="cw-keeps">
                  {(
                    [
                      ["mine", "keep-mine", `Keep mine (${req.thisPC})`],
                      ["theirs", "keep-theirs", `Keep theirs (${req.theirsPC})`],
                      ["both", "keep-both", "Keep both"],
                    ] as const
                  ).map(([p, id, label]) => (
                    <button key={p} type="button" className="cw-keep" data-testid={id} aria-pressed={picks[i] === p} onClick={() => setPicks((old) => old.map((x, j) => (j === i ? p : x)))}>
                      {label}
                    </button>
                  ))}
                </div>
                <pre className="cw-preview" data-testid="merge-overlap-preview">
                  {pickText(i, picks[i] ?? "theirs") || "(nothing: the lines are removed)"}
                </pre>
              </div>
            ))}
            <div className="cw-merge-foot">
              <button type="button" className="cw-btn" data-testid="conflict-back" onClick={() => setStep("pick")}>
                Back
              </button>
              <span className="grow" />
              <button type="button" className="cw-btn primary" data-testid="conflict-save-merged" onClick={() => answer({ choice: "merge", text: result.text(picks) })}>
                Save merged version
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
