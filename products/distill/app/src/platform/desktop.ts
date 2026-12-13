// SPDX-License-Identifier: AGPL-3.0-only
// The desktop implementation of the platform interface (T1): calls the preload bridge window.distill
// (electron/preload.cjs).
import { z } from "zod";
import type { LibraryView, Platform, PlatformInfo } from "./types";

export interface DistillBridge {
  info(): Promise<PlatformInfo>;
  libraries(): Promise<unknown>;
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

const libraryView = z.object({
  id: z.string(),
  name: z.string(),
  scope: z.enum(["local", "shared"]),
  isObsidianVault: z.boolean(),
  reachable: z.boolean(),
  status: z.enum(["local", "online", "offline", "no-host"]),
  notes: z.array(z.string()),
});

export const desktop: Platform = {
  libraries: async (): Promise<LibraryView[]> => z.array(libraryView).parse(await bridge().libraries()),
  info: async () => {
    const i = await bridge().info();
    return { kind: "desktop", version: i.version };
  },
};

/** True inside the Electron window (the preload bridge is there). */
export const hasDesktopBridge = (): boolean => typeof window !== "undefined" && typeof window.distill === "object" && window.distill !== null;
