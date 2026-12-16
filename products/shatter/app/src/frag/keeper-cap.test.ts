// S16 (Hrongar): app threads are capped (least recently used dropped beyond MAX_APP_THREADS, A); session threads are not;
// the hook's frag field is present only when the shell gives one (desktop).
import { describe, expect, it } from "vitest";
import { createFragKeeper, MAX_APP_THREADS } from "./FragAdapter";
import { isAppThreadKey } from "./threads";
import { refState, type ShellSnapshot } from "../shell/refState";

describe("FragKeeper: app thread cap (A)", () => {
  it("keeps at most MAX_APP_THREADS app threads, dropping the least recently used; session threads stay", () => {
    expect(MAX_APP_THREADS).toBe(20);
    const keeper = createFragKeeper(3);
    keeper.get("s1");
    keeper.get("http://localhost:1/a");
    keeper.get("http://localhost:2");
    keeper.get("http://localhost:3/c");
    keeper.get("http://localhost:1/a"); // used again: now the most recent
    keeper.get("https://localhost:4/d");
    expect(keeper.all().map((k) => k.key).sort()).toEqual(["http://localhost:1/a", "http://localhost:3/c", "https://localhost:4/d", "s1"].sort());
    keeper.get("s2");
    expect(keeper.all().filter((k) => isAppThreadKey(k.key))).toHaveLength(3);
    expect(keeper.all().filter((k) => !isAppThreadKey(k.key))).toHaveLength(2);
    keeper.dispose();
  });
});

describe("FragKeeper.dropEmpty (A)", () => {
  it("drops empty session panels that are not in front; keeps the front one, app threads and panels with a question or a draft", () => {
    const keeper = createFragKeeper();
    keeper.get("s1");
    const asked = keeper.get("s2");
    const q = document.createElement("div");
    q.setAttribute("data-testid", "msg-grant");
    asked.parts.thread.append(q);
    const draft = keeper.get("s3");
    const box = document.createElement("textarea");
    box.value = "half a question";
    draft.parts.composer.append(box);
    keeper.get("s4");
    keeper.get("http://localhost:4401/hoard");
    keeper.dropEmpty("s4");
    expect(keeper.all().map((k) => k.key)).toEqual(["s2", "s3", "s4", "http://localhost:4401/hoard"]);
    keeper.dispose();
  });
});

describe("hook: frag only in the desktop app", () => {
  const base = { tabs: [], active: null, theme: "aura", aura: "lichen", left: true, right: true, mode: "host", port: 3600, sessions: [] } as unknown as ShellSnapshot;
  it("absent without frag, a plain copy with it", () => {
    expect("frag" in refState(base)).toBe(false);
    const threads = ["http://localhost:4401/hoard"];
    const st = refState({ ...base, frag: { threadKey: threads[0], label: "Shatter · hoard", threads } });
    expect(st.frag).toEqual({ threadKey: threads[0], label: "Shatter · hoard", threads });
    expect(st.frag!.threads).not.toBe(threads);
  });
});
