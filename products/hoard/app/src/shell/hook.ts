// window.__hoard: the test and reference hook (always present once the App is mounted). Later tasks add fields to
// HoardState; tests only read it.
import { useEffect, useRef } from "react";
import type { Tab } from "./tabs";
import type { Theme } from "./useTheme";

/** SPEC Connection model 4 (states shown); "unknown" until the first check. */
export type Connection = "unknown" | "online" | "relayed" | "no-tailnet" | "server-down" | "ca-untrusted" | "revoked";
export type HoardState = {
  version: string;
  route: string;
  tab: Tab;
  theme: Theme;
  connection: Connection;
  /** pending: still to send; rejected: refused by the server for good (kept for H8 and the UI). */
  outbox: { pending: number; rejected: number };
  /** H3: paired with Netting; the device name (null when unpaired). Never the token. */
  paired: boolean;
  deviceName: string | null;
  /** H7: the mobile ports shown (showOnPhones only) and the open port view, if any. */
  ports: { id: string; status: "up" | "down" | "unknown" }[];
  portView: null | { id: string; status: "loading" | "open" | "refused" };
  /** H5: the Jolt tab's folder, segment and upload queue (ids, states, progress; never names, clip text or EXIF). */
  jolt: { path: string; segment: "files" | "clipboard"; uploads: { id: string; state: "queued" | "uploading" | "done" | "failed"; progress: number }[] };
  /** H13: the Distill screen, null when not on it. */
  distill: null | { status: "loading" | "open" | "not-installed" | "offline" };
  /** H4: the computers Home shows (cached ones offline), empty until loaded. */
  nodes: { id: string; online: boolean; path: "direct" | "relayed" }[];
  /** H6: the last-used Frag session (null before sessions load), the composer mode, an answer streaming now. */
  frag: { sessionId: string | null; mode: "ask" | "note"; streaming: boolean; recording: boolean };
  /** H12: the open Talk through screen (null when none): the voice session id (null until it exists), mode, state. */
  talk: null | { sessionId: string | null; mode: "push_to_talk" | "call"; state: string };
};
/** `checkConnection` is a test hook (TEST-CONTRACT H3): run the connection check now. */
export type HoardHook = { state: () => HoardState; checkConnection: () => Promise<void> };

declare global {
  interface Window {
    __hoard?: HoardHook;
  }
}

/** Keeps window.__hoard.state() returning the latest values; removes the hook on unmount. */
export function useHoardHook(state: HoardState, checkConnection: () => Promise<void>) {
  const latest = useRef(state);
  latest.current = state;
  const check = useRef(checkConnection);
  check.current = checkConnection;
  useEffect(() => {
    const hook: HoardHook = {
      state: () => {
        const s = latest.current;
        return {
          ...s,
          outbox: { ...s.outbox },
          jolt: { ...s.jolt, uploads: s.jolt.uploads.map((u) => ({ ...u })) },
          nodes: s.nodes.map((n) => ({ ...n })),
          frag: { ...s.frag },
          ports: s.ports.map((p) => ({ ...p })),
          portView: s.portView ? { ...s.portView } : null,
          talk: s.talk ? { ...s.talk } : null,
          distill: s.distill ? { ...s.distill } : null,
        };
      },
      checkConnection: () => check.current(),
    };
    window.__hoard = hook;
    return () => {
      if (window.__hoard === hook) delete window.__hoard;
    };
  }, []);
}
