import { describe, expect, it } from "vitest";
import { installHook, refState, type ShellSnapshot } from "./refState";

// T2 adds fields to the snapshot (sessions, the active session); these T1 checks give only the T1 ones.
const snap = (extra: Partial<ShellSnapshot> = {}): ShellSnapshot => ({
  tabs: [],
  active: null,
  theme: "aura",
  aura: "lichen",
  left: true,
  right: true,
  mode: "host",
  port: 3600,
  ...extra,
}) as ShellSnapshot;

describe("window.__shatter.state() (reference/HOOK.md, version 1)", () => {
  it("the T1 defaults", () => {
    expect(refState(snap())).toMatchObject({ version: 1, view: "empty", tabs: [], theme: "aura", aura: "lichen", sidebar: { left: true, right: true }, mode: "host", port: 3600 });
  });

  it("view is the kind of the tab in front", () => {
    const tabs = [{ id: "settings", key: "settings", kind: "settings" as const, title: "Settings", dirty: false }];
    expect(refState(snap({ tabs, active: "settings" }))).toMatchObject({ view: "settings", tabs: [{ id: "settings", kind: "settings", title: "Settings" }] });
    expect(refState(snap({ tabs, active: null })).view).toBe("empty");
  });

  it("the hook gives a fresh plain copy each call, and removing it leaves window as it was", () => {
    let s = snap();
    const target = {} as unknown as Window;
    const remove = installHook(() => s, target);
    const hook = (target as unknown as { __shatter: { state(): ReturnType<typeof refState> } }).__shatter;
    const a = hook.state();
    const b = hook.state();
    expect(a).not.toBe(b);
    expect(a.sidebar).not.toBe(b.sidebar);
    a.sidebar.left = false;
    expect(hook.state().sidebar.left).toBe(true);
    s = snap({ right: false });
    expect(hook.state().sidebar).toEqual({ left: true, right: false });
    expect(Object.isFrozen(hook)).toBe(true);
    remove();
    expect("__shatter" in target).toBe(false);
  });
});
