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
  /** H5: the Jolt tab's folder, segment and upload queue (ids, states, progress; never names, clip text or EXIF). */
  jolt: { path: string; segment: "files" | "clipboard"; uploads: { id: string; state: "queued" | "uploading" | "done" | "failed"; progress: number }[] };
  /** H4: the computers Home shows (cached ones offline), empty until loaded. */
  nodes: { id: string; online: boolean; path: "direct" | "relayed" }[];
  /** H6: the last-used Frag session (null before sessions load), the composer mode, an answer streaming now. */
  frag: { sessionId: string | null; mode: "ask" | "note"; streaming: boolean };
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
      state: () => ({
        ...latest.current,
        outbox: { ...latest.current.outbox },
        jolt: { ...latest.current.jolt, uploads: latest.current.jolt.uploads.map((u) => ({ ...u })) },
        nodes: latest.current.nodes.map((n) => ({ ...n })),
        frag: { ...latest.current.frag },
      }),
      checkConnection: () => check.current(),
    };
    window.__hoard = hook;
    return () => {
      if (window.__hoard === hook) delete window.__hoard;
    };
  }, []);
}
