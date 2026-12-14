// SPDX-License-Identifier: AGPL-3.0-only
// Bounded parallel store reads (T6 review r1 should-fix 8): a big library does not send thousands of reads at once.

/** How many store reads the index load and the rename batch run at once. */
export const READ_CONCURRENCY = 16;

/** `fn` over every item, at most `limit` at a time, in item order. */
export async function eachLimited<T>(items: readonly T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
}
