// SPDX-License-Identifier: AGPL-3.0-only
// R2-5 (Coder's own): the footer note's text and numbers, and the hook's refresh rules.
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DEFAULT_FOOT_LIMITS, footLimits, footnoteText, useClipLimits } from "./limits";

const MIB = 1_048_576;

describe("footer note", () => {
  it("states the clips kept and the whole MB with v2's fixed text", () => {
    expect(footnoteText(DEFAULT_FOOT_LIMITS)).toBe("Each PC keeps its last 10 clips (5–15, up to 250 MB). Pinned clips never expire. Blocked clips keep only a stub.");
    expect(footLimits({ historyMax: 7, maxBytes: 100 * MIB })).toEqual({ historyMax: 7, maxMb: 100 });
  });

  it("reads at start, keeps the last numbers when the Agent fails, and reads again on refresh and on reopen", async () => {
    let answer: () => Promise<{ historyMax: number; maxBytes: number }> = async () => ({ historyMax: 12, maxBytes: 120 * MIB });
    let reopen: (() => void) | null = null;
    const read = () => answer();
    const onReopen = (cb: () => void) => {
      reopen = cb;
      return () => undefined;
    };
    const { result } = renderHook(() => useClipLimits({ read, onReopen, connected: false }));
    await waitFor(() => expect(result.current.limits).toEqual({ historyMax: 12, maxMb: 120 }));
    answer = async () => Promise.reject(new Error("no Agent"));
    act(() => result.current.refresh());
    await new Promise((r) => setTimeout(r, 10));
    expect(result.current.limits).toEqual({ historyMax: 12, maxMb: 120 });
    answer = async () => ({ historyMax: 5, maxBytes: 50 * MIB });
    act(() => reopen!());
    await waitFor(() => expect(result.current.limits).toEqual({ historyMax: 5, maxMb: 50 }));
  });

  it("shows the defaults without a reader", () => {
    const { result } = renderHook(() => useClipLimits({ connected: true }));
    expect(result.current.limits).toEqual(DEFAULT_FOOT_LIMITS);
  });
});
