// SPDX-License-Identifier: AGPL-3.0-only
// Disk adapter (SPEC 8, NA15): the host's data disk and its mirror, behind an adapter with a fake.
import { statfsSync } from "node:fs";

export interface DiskStatus { used: number; total: number; mirror: "ok" | "degraded" }

export interface DiskAdapter {
  status(): Promise<DiskStatus>;
}

/** Default (A): used/total of the filesystem holding `dir`; mirror "ok" (or "degraded" if statfs fails) until the real RAID reader lands. */
export function localDisk(dir: string): DiskAdapter {
  return {
    async status() {
      try {
        const s = statfsSync(dir);
        const total = s.blocks * s.bsize;
        return { used: total - s.bfree * s.bsize, total, mirror: "ok" };
      } catch {
        return { used: 0, total: 0, mirror: "degraded" }; // (A) an unreadable disk is not green
      }
    },
  };
}
