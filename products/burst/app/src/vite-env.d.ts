// SPDX-License-Identifier: AGPL-3.0-only
/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Dev / e2e only: the fake Netting server's base URL (set by playwright.config.ts). */
  readonly VITE_BURST_FAKE_URL?: string;
}
