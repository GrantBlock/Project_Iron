// SPDX-License-Identifier: AGPL-3.0-only
// R2-3 review r1 (Hrongar, Coder's own): resolveSave refuses a protected folder of This PC by its path (not only because its
// listing fails) and a name longer than MAX_SAVE_NAME characters; the main process refuses a second Save here in flight.
import { describe, expect, it, vi } from "vitest";
import type { JoltQueuedRequest } from "../contract";
import { MAX_SAVE_NAME, resolveSave, type ResolveDeps } from "./requests";
import { ALREADY_ANSWERING, createPickerHost } from "../native/picker";

const req: JoltQueuedRequest = { requestId: "s1", hostApp: "collide", app: "collide", purpose: "Save snip", mode: "save", accept: [], sources: [], multiple: false, saveAs: { name: "snip.png", mime: "image/png", blobRef: "inline" } };
/** Every folder lists (as a careless Agent might), so only the explicit checks can refuse. */
const deps = (): ResolveDeps & { local: NonNullable<ResolveDeps["local"]> } => ({
  listShared: async () => [],
  local: { info: async () => ({ pc: "pc-1", deviceId: "dev-1", root: "/home/u" }), list: vi.fn(async () => []) },
  clips: async () => [],
});

describe("resolveSave hardening (review r1)", () => {
  it("refuses a protected folder of This PC (and below it, any case) even when it lists", async () => {
    for (const loc of ["pc-1:/.ssh", "pc-1:/.SSH/keys", "pc-1:/AppData/Roaming/Microsoft/Credentials", "pc-1:/appdata/local/netting agent/x"]) {
      const d = deps();
      await expect(resolveSave(req, { name: "a.png", loc }, d), loc).rejects.toThrow(/protected/);
    }
    await expect(resolveSave(req, { name: "a.png", loc: "pc-1:/.sshx" }, deps())).resolves.toMatchObject({ scope: "local", folder: "/home/u/.sshx" });
  });

  it("refuses a name longer than MAX_SAVE_NAME characters, with a reason; exactly MAX_SAVE_NAME is fine", async () => {
    const ok = `${"a".repeat(MAX_SAVE_NAME - 4)}.png`;
    await expect(resolveSave(req, { name: ok, loc: "/Snips" }, deps())).resolves.toMatchObject({ name: ok });
    await expect(resolveSave(req, { name: `a${ok}`, loc: "/Snips" }, deps())).rejects.toThrow(/too long.*255/);
    // characters, not UTF-16 units: 255 emoji are 255 characters
    const emoji = "😀".repeat(MAX_SAVE_NAME);
    await expect(resolveSave(req, { name: emoji, loc: "/Snips" }, deps())).resolves.toMatchObject({ name: emoji });
  });
});

describe("a second Save here in flight (review r1)", () => {
  it("is refused with a reason and sends nothing more; the first one answers", async () => {
    const posts: string[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const fetchFn = (async (url: string, init?: { method?: string }) => {
      if (init?.method === "POST") {
        posts.push(url);
        await gate;
        return { ok: true, status: 200, json: async () => ({ requestId: "s1", status: "ok", items: [] }) };
      }
      return { ok: true, status: 200, json: async () => ({ requests: [req] }) };
    }) as never;
    const host = createPickerHost({ fetch: fetchFn, agentUrl: "http://127.0.0.1:1", events: { onJoltEvent: () => () => undefined, onStreamOpen: () => () => undefined }, resolve: deps() });
    await host.sync();
    const first = host.answerSave("s1", { name: "a.png", loc: "/Snips" });
    await new Promise((r) => setTimeout(r, 0));
    await expect(host.answerSave("s1", { name: "a.png", loc: "/Snips" })).rejects.toThrow(ALREADY_ANSWERING);
    release();
    await first;
    expect(posts).toHaveLength(1);
    expect(host.requests()).toEqual([]);
  });
});
