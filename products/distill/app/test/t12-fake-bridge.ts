// SPDX-License-Identifier: AGPL-3.0-only
// The T12 member of the browser tests' fake bridge (Lydia): `window.distill.ink = { version: 1 }`, installed on top of the T4 multi-library bridge. Contract: test/T12-CONTRACT.md
// "Platform and bridge". Self-contained: it is serialised by `page.addInitScript(installT12)`.
export function installT12(): void {
  const w = window as unknown as { distill: Record<string, unknown> };
  w.distill.ink = { version: 1 };
}
