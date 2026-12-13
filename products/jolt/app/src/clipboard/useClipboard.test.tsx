// SPDX-License-Identifier: AGPL-3.0-only
// T6 (Coder, review r1 nit 4): the panel's image cache. A clean image's blob is read once; when the same id comes back as a
// stub, or is deleted, its bytes and blob URL are dropped (revoked) and no further request is made for it.
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Clip } from "../contract";
import type { SharedApi } from "../explorer/api";
import type { ClipSource } from "./source";
import type { ClipChange } from "./strip";
import { useClipboard } from "./useClipboard";

const img: Clip = {
  id: "i1",
  deviceId: "dev-1",
  sourceApp: "other-app",
  capturedAt: "2026-12-13T10:00:00.000Z",
  type: "image",
  blobRef: "b1",
  preview: "",
  size: 3,
  sha256: "0".repeat(64),
  filter: { status: "clean" },
};
const stubOf = (c: Clip): Clip => ({ ...c, blobRef: undefined, size: 0, sha256: "", filter: { status: "masked", reason: "secret-pattern" } });

function fakeSource(initial: Clip[]) {
  let emit: (c: ClipChange) => void = () => undefined;
  const imageBytes = vi.fn(async (c: Clip) => {
    if (c.filter.status !== "clean") throw new Error("stub");
    return Uint8Array.from([1, 2, 3]);
  });
  const source: ClipSource = {
    list: async () => initial,
    onChanged: (cb) => {
      emit = cb;
      return () => undefined;
    },
    imageBytes,
    copyText: async () => undefined,
    copyImage: async () => undefined,
    remove: async () => undefined,
    clear: async () => undefined,
  };
  return { source, imageBytes, emit: (c: ClipChange) => emit(c) };
}

const created: string[] = [];
const revoked: string[] = [];
beforeEach(() => {
  created.length = 0;
  revoked.length = 0;
  let n = 0;
  URL.createObjectURL = vi.fn(() => {
    const u = `blob:test/${++n}`;
    created.push(u);
    return u;
  });
  URL.revokeObjectURL = vi.fn((u: string) => void revoked.push(u));
});
afterEach(() => vi.restoreAllMocks());

const render = (source: ClipSource) =>
  renderHook(() => useClipboard({ source, api: {} as SharedApi, netting: "connected", names: new Map(), refreshDevices: () => undefined, say: () => undefined, warn: () => undefined }));

describe("useClipboard image cache", () => {
  it("reads a clean image once, then drops and revokes it when the id comes back as a stub", async () => {
    const f = fakeSource([img]);
    const { result } = render(f.source);
    await waitFor(() => expect(result.current.thumbs.get("i1")).toBe("blob:test/1"));
    expect(f.imageBytes).toHaveBeenCalledTimes(1);

    act(() => f.emit({ type: "captured", clip: stubOf(img) }));
    await waitFor(() => expect(result.current.thumbs.has("i1")).toBe(false));
    expect(revoked).toEqual(["blob:test/1"]);
    expect(f.imageBytes).toHaveBeenCalledTimes(1);
    // Copy of the stub reads nothing either
    await act(() => result.current.copy(result.current.all[0]!));
    expect(f.imageBytes).toHaveBeenCalledTimes(1);
  });

  it("drops and revokes the picture of a deleted clip; a clean image with the same id later is read afresh", async () => {
    const f = fakeSource([img]);
    const { result } = render(f.source);
    await waitFor(() => expect(result.current.thumbs.size).toBe(1));
    act(() => f.emit({ type: "deleted", id: "i1" }));
    await waitFor(() => expect(result.current.thumbs.size).toBe(0));
    expect(revoked).toEqual(["blob:test/1"]);
    act(() => f.emit({ type: "captured", clip: img }));
    await waitFor(() => expect(result.current.thumbs.get("i1")).toBe("blob:test/2"));
    expect(f.imageBytes).toHaveBeenCalledTimes(2);
  });
});
