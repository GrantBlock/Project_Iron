// SPDX-License-Identifier: AGPL-3.0-only
// The desktop implementation of the platform interface (T1): calls the preload bridge window.distill
// (electron/preload.cjs).
import type { Platform, PlatformInfo } from "./types";

export interface DistillBridge {
  info(): Promise<PlatformInfo>;
}

declare global {
  interface Window {
    distill?: DistillBridge;
  }
}

const bridge = (): DistillBridge => {
  if (typeof window === "undefined" || !window.distill) throw new Error("The Distill desktop shell is not available: start Distill from its app.");
  return window.distill;
};

export const desktop: Platform = {
  info: async () => {
    const i = await bridge().info();
    return { kind: "desktop", version: i.version };
  },
};

/** True inside the Electron window (the preload bridge is there). */
export const hasDesktopBridge = (): boolean => typeof window !== "undefined" && typeof window.distill === "object" && window.distill !== null;
