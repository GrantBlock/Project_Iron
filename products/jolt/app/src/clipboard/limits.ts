// SPDX-License-Identifier: AGPL-3.0-only
// R2-5: the Clipboard column's footer note (test/R2-5-CONTRACT.md section 5): the Agent's current limits, read with
// GET /v1/settings/clips at start, whenever the event stream (re)opens or Netting connects again, and after Settings saves.
// While the Agent does not answer the note keeps the last known numbers (10 and 250 before the first answer, A).
import { useCallback, useEffect, useRef, useState } from "react";
import type { ClipLimits } from "../contract";

const MIB = 1_048_576;

/** The footer's numbers: clips kept and the size limit in whole MB. */
export interface FootLimits {
  historyMax: number;
  maxMb: number;
}

/** The fresh Agent's defaults (T9), shown until the first answer. */
export const DEFAULT_FOOT_LIMITS: Readonly<FootLimits> = Object.freeze({ historyMax: 10, maxMb: 250 });

export function footLimits(l: ClipLimits): FootLimits {
  return { historyMax: l.historyMax, maxMb: Math.round(l.maxBytes / MIB) };
}

/** v2's note; the 5–15 range is fixed text. */
export function footnoteText(l: FootLimits): string {
  return `Each PC keeps its last ${l.historyMax} clips (5–15, up to ${l.maxMb} MB). Pinned clips never expire. Blocked clips keep only a stub.`;
}

export interface ClipLimitsDeps {
  /** GET /v1/settings/clips (absent: the defaults for good). */
  read?: () => Promise<ClipLimits>;
  /** The event stream (re)opened (the browser build's; Electron reads again when Netting connects). */
  onReopen?: (cb: () => void) => () => void;
  connected: boolean;
}

/** The footer's limits and `refresh` (called after Settings saved). Only the newest answer is applied. */
export function useClipLimits({ read, onReopen, connected }: ClipLimitsDeps): { limits: FootLimits; refresh: () => void } {
  const [limits, setLimits] = useState<FootLimits>(DEFAULT_FOOT_LIMITS);
  const seq = useRef(0);
  const refresh = useCallback(() => {
    if (!read) return;
    const n = ++seq.current;
    read().then(
      (l) => {
        if (n !== seq.current) return;
        const next = footLimits(l);
        setLimits((p) => (p.historyMax === next.historyMax && p.maxMb === next.maxMb ? p : next));
      },
      () => undefined /* keep the last known numbers */,
    );
  }, [read]);
  useEffect(() => {
    refresh();
    return onReopen?.(refresh);
  }, [refresh, onReopen]);
  useEffect(() => {
    if (connected) refresh();
  }, [connected, refresh]);
  return { limits, refresh };
}
