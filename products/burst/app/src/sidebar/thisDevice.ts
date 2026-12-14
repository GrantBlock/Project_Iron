// SPDX-License-Identifier: AGPL-3.0-only
// B06: which device is "this device" (Local scope, O9). In order: `?thisDevice=<device id>` (every build), the desktop
// shell's config (dev: BURST_THIS_DEVICE), `VITE_BURST_THIS_DEVICE` (browser dev/e2e builds), else "" — the store then
// uses the first device Netting lists (A). The id is not checked against the device list here.
const ID = /^[A-Za-z0-9._:-]{1,128}$/;

export function pickThisDevice(sources: { search: string; shell?: string | null; env?: string | null }): string {
  const q = new URLSearchParams(sources.search).get("thisDevice");
  for (const v of [q, sources.shell, sources.env]) if (v && ID.test(v.trim())) return v.trim();
  return "";
}
