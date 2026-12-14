// SPDX-License-Identifier: Apache-2.0
// Figures: nvidia-smi CSV parsing (A: MiB -> bytes). Any failure or unparsable output gives no GPUs.
export interface Gpu { name: string; utilPct: number; vramUsed: number; vramTotal: number }

const MiB = 1048576;

/** Parses `--query-gpu=name,utilization.gpu,memory.used,memory.total --format=csv,noheader,nounits`. */
export function parseNvidiaSmi(csv: unknown): Gpu[] {
  if (typeof csv !== "string") return [];
  const out: Gpu[] = [];
  for (const line of csv.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cells = line.split(",").map((c) => c.trim());
    if (cells.length !== 4) return [];
    const [name, util, used, total] = cells;
    const nums = [util, used, total].map((v) => (/^\d+(\.\d+)?$/.test(v) ? Number(v) : NaN));
    if (!name || nums.some((n) => !Number.isFinite(n))) return [];
    out.push({ name, utilPct: nums[0], vramUsed: nums[1] * MiB, vramTotal: nums[2] * MiB });
  }
  return out;
}

export async function gpusFrom(nvidiaSmi: () => Promise<string>): Promise<Gpu[]> {
  try {
    return parseNvidiaSmi(await nvidiaSmi());
  } catch {
    return [];
  }
}
