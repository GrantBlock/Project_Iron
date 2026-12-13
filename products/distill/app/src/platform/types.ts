// SPDX-License-Identifier: AGPL-3.0-only
// The one `platform` interface (T1): everything that touches disk, the Netting Agent or the OS goes through it.
// desktop.ts calls the preload bridge window.distill; web.ts is a stub.

export interface PlatformInfo {
  kind: "desktop" | "web";
  version: string;
}

/** A library as the shell sees it (T3). `notes`: library-relative paths of its `.md` files, hidden folders left out. */
export interface LibraryView {
  id: string;
  name: string;
  scope: "local" | "shared";
  isObsidianVault: boolean;
  reachable: boolean;
  status: "local" | "online" | "offline" | "no-host";
  notes: string[];
}

export interface Platform {
  info(): Promise<PlatformInfo>;
  /** T3: the libraries in per-device settings. Web: throws "not available on web". */
  libraries(): Promise<LibraryView[]>;
}
