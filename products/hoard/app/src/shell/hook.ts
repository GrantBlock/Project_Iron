// window.__hoard: the test and reference hook (always present once the App is mounted). Later tasks add fields to
// HoardState; tests only read it.
import { useEffect, useRef } from "react";
import type { Tab } from "./tabs";
import type { Theme } from "./useTheme";

/** SPEC Connection model 4 (states shown). H2 reports "unknown" until pairing (H3) gives the client a token. */
export type Connection = "unknown" | "online" | "relayed" | "no-tailnet" | "server-down" | "ca-untrusted" | "revoked";
export type HoardState = {
  version: string;
  route: string;
  tab: Tab;
  theme: Theme;
  connection: Connection;
  /** pending: still to send; rejected: refused by the server for good (kept for H8 and the UI). */
  outbox: { pending: number; rejected: number };
};
export type HoardHook = { state: () => HoardState };

declare global {
  interface Window {
    __hoard?: HoardHook;
  }
}

/** Keeps window.__hoard.state() returning the latest values; removes the hook on unmount. */
export function useHoardHook(state: HoardState) {
  const latest = useRef(state);
  latest.current = state;
  useEffect(() => {
    const hook: HoardHook = { state: () => ({ ...latest.current }) };
    window.__hoard = hook;
    return () => {
      if (window.__hoard === hook) delete window.__hoard;
    };
  }, []);
}
