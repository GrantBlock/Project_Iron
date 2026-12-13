// SPDX-License-Identifier: AGPL-3.0-only
// T7 review r1 nit 3 (Hrongar, the Coder's own tests): a pulled clip's content leaves the page's state as soon as its row
// leaves Other PCs. Synthetic data only.
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Clip, Device } from "../contract";
import type { SharedApi } from "../explorer/api";
import { prunePulled } from "./pins";
import type { PeerList, PinEvent, PinSource } from "./pinSource";
import type { ClipSource } from "./source";
import { useClipboard } from "./useClipboard";

const peer = (id: string, deviceId = "dev-2", content?: string): Clip => ({
  id,
  deviceId,
  sourceApp: "other-app",
  capturedAt: "2026-12-13T10:00:00.000Z",
  type: "text",
  ...(content !== undefined ? { content } : {}),
  preview: "",
  size: 4,
  sha256: "0".repeat(64),
  filter: { status: "clean" },
});

describe("prunePulled", () => {
  it("keeps a pulled clip while its row is listed, drops it when the row leaves; same map when nothing changes", () => {
    const pulled = new Map([
      ["a", peer("a", "dev-2", "A")],
      ["b", peer("b", "dev-3", "B")],
    ]);
    expect(prunePulled(pulled, [peer("a"), peer("b", "dev-3")])).toBe(pulled);
    const r = prunePulled(pulled, [peer("a")]);
    expect([...r.keys()]).toEqual(["a"]);
    // the same id listed for another PC does not keep it
    expect(prunePulled(pulled, [peer("b", "dev-2")]).size).toBe(0);
    expect(pulled.size).toBe(2);
  });
});

describe("useClipboard: a pulled clip's content", () => {
  it("is dropped from the state when the peer clip leaves its PC's list", async () => {
    let list: Clip[] = [peer("p1")];
    let emit: (e: PinEvent) => void = () => undefined;
    const pins: PinSource = {
      pins: async () => [],
      peerClips: async (): Promise<PeerList> => ({ clips: list, stale: false }),
      pin: async () => {
        throw new Error("not used");
      },
      unpin: async () => undefined,
      pinImage: async () => new Uint8Array(),
      pull: async (deviceId, clipId) => peer(clipId, deviceId, "PULLED-BODY"),
      onEvent: (cb) => ((emit = cb), () => undefined),
      onReopen: () => () => undefined,
    };
    const source: ClipSource = {
      list: async () => [],
      onChanged: () => () => undefined,
      imageBytes: async () => new Uint8Array(),
      copyText: async () => undefined,
      copyImage: async () => undefined,
      remove: async () => undefined,
      clear: async () => undefined,
    };
    const me: Device = { id: "dev-1", name: "pc-1", os: "windows", agentVersion: "0.1.0", lastSeen: "2026-12-13T10:00:00.000Z", online: true };
    const other: Device = { ...me, id: "dev-2", name: "pc-2" };
    const api = { thisDevice: async () => me, devices: async () => [me, other] } as unknown as SharedApi;
    const devices = [other];
    const { result } = renderHook(() =>
      useClipboard({ source, pins, devices, api, netting: "connected", names: new Map(), refreshDevices: () => undefined, say: () => undefined, warn: () => undefined }),
    );
    await waitFor(() => expect(result.current.peers.map((c) => c.id)).toEqual(["p1"]));
    await act(() => result.current.pull(result.current.peers[0]!));
    expect(result.current.pulled.get("p1")?.content).toBe("PULLED-BODY");
    list = [];
    act(() => emit({ type: "peer.clips.changed", deviceId: "dev-2" }));
    await waitFor(() => expect(result.current.peers).toEqual([]));
    await waitFor(() => expect(result.current.pulled.size).toBe(0));
    expect(JSON.stringify([...result.current.pulled.values()])).not.toContain("PULLED-BODY");
  });
});
