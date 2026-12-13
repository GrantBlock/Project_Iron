// SPDX-License-Identifier: AGPL-3.0-only
// The one `platform` interface (T1): everything that touches disk, the Netting Agent or the OS goes through it.
// desktop.ts calls the preload bridge window.distill; web.ts is a stub. T1 has only info(); later tasks add methods.

export interface PlatformInfo {
  kind: "desktop" | "web";
  version: string;
}

export interface Platform {
  info(): Promise<PlatformInfo>;
}
