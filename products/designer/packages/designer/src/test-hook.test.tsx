import { cleanup, render } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Designer } from "./Designer";
import { fakeHost } from "../test/fake-host";
import { demoDesign } from "./demo/frame";
import { hookState, initialUiState } from "./state";
import {
  emptyDesignerState,
  installDesignerTestHook,
  normalizeDesignerState,
  useDesignerTestHook,
  type DesignerState,
} from "./test-hook";

const host = fakeHost({ user: null });

/** What the Designer reports right after mounting the sample design (jsdom: desktop, no layout). */
const opened = () => hookState(initialUiState(demoDesign()), { phone: false, canvas: { width: 0, height: 0 } });

/** The HOOK.md keys, in order. */
const HOOK_KEYS = [
  "version", "versions", "parts", "selected", "hidden", "view", "display",
  "camera", "tab", "details", "messages", "busy", "phone", "canvas",
];

const sample: DesignerState = {
  version: "Original",
  versions: ["Original", "Alternative A"],
  parts: [
    { name: "Frame", bodies: 10, shown: true },
    { name: "Gearbox", bodies: 1, shown: false },
  ],
  selected: "Frame",
  hidden: ["Gearbox"],
  view: "iso",
  display: "wire",
  camera: { yaw: -35.4, pitch: 23.6 },
  tab: "details",
  details: { title: "Frame", rows: { Bodies: "10", Material: "Steel" } },
  messages: [{ role: "user", text: "<b>wider</b>" }],
  busy: true,
  phone: false,
  canvas: { width: 800, height: 600 },
};

afterEach(() => {
  cleanup();
  delete window.__designer;
});

describe("emptyDesignerState", () => {
  it("has exactly the HOOK.md fields, with honest empty values", () => {
    const s = emptyDesignerState();
    expect(Object.keys(s)).toEqual(HOOK_KEYS);
    expect(s).toMatchObject({ version: "", versions: [], parts: [], selected: null, view: null, camera: null, canvas: null, busy: false, phone: false });
    expect(s.display).toBe("shaded");
    expect(s.tab).toBe("chat");
  });

  it("returns a new object each time", () => {
    const a = emptyDesignerState();
    a.versions.push("x");
    expect(emptyDesignerState().versions).toEqual([]);
  });
});

describe("normalizeDesignerState", () => {
  it("keeps a well-formed state, rounding the camera to whole degrees", () => {
    expect(normalizeDesignerState(sample)).toEqual({ ...sample, camera: { yaw: -35, pitch: 24 } });
  });

  it("returns a copy that shares no objects with the input", () => {
    const out = normalizeDesignerState(sample);
    out.parts[0].shown = false;
    out.versions.push("Alternative Z");
    out.details.rows.Material = "Wood";
    out.messages[0].text = "changed";
    expect(sample.parts[0].shown).toBe(true);
    expect(sample.versions).toHaveLength(2);
    expect(sample.details.rows.Material).toBe("Steel");
    expect(sample.messages[0].text).toBe("<b>wider</b>");
  });

  it("turns missing or malformed fields into the defaults", () => {
    expect(normalizeDesignerState(undefined)).toEqual(emptyDesignerState());
    expect(normalizeDesignerState(null)).toEqual(emptyDesignerState());
    const bad = {
      version: 3,
      versions: ["Original", 4],
      parts: [{ name: "Frame", bodies: "ten" }, null, { bodies: 1 }],
      view: "side",
      display: "glow",
      tab: "settings",
      camera: { yaw: Number.NaN },
      details: { rows: { Bodies: 10, Units: "mm" } },
      messages: [{ role: "system", text: "x" }, { role: "assistant" }],
      busy: "yes",
    } as unknown as Partial<DesignerState>;
    expect(normalizeDesignerState(bad)).toEqual({
      ...emptyDesignerState(),
      versions: ["Original"],
      parts: [{ name: "Frame", bodies: 0, shown: true }],
      camera: { yaw: 0, pitch: 0 },
      details: { title: "", rows: { Units: "mm" } },
      messages: [{ role: "assistant", text: "" }],
    });
  });
});

describe("installDesignerTestHook", () => {
  it("installs window.__designer.state() reading the current state", () => {
    let current: Partial<DesignerState> = { version: "Original" };
    const uninstall = installDesignerTestHook(() => current);
    expect(window.__designer?.state().version).toBe("Original");
    current = { version: "Alternative A" };
    expect(window.__designer?.state().version).toBe("Alternative A");
    uninstall();
    expect(window.__designer).toBeUndefined();
    expect("__designer" in window).toBe(false);
  });

  it("is read-only: the property cannot be reassigned and the hook object is frozen", () => {
    installDesignerTestHook(() => sample);
    const hook = window.__designer;
    expect(() => {
      (window as { __designer?: unknown }).__designer = { state: () => null };
    }).toThrow(TypeError);
    expect(window.__designer).toBe(hook);
    expect(Object.isFrozen(hook)).toBe(true);
  });

  it("never throws: returns the empty state when reading fails", () => {
    installDesignerTestHook(() => {
      throw new Error("boom");
    });
    expect(window.__designer?.state()).toEqual(emptyDesignerState());
  });

  it("removes only its own hook on uninstall", () => {
    const first = installDesignerTestHook(() => ({ version: "first" }));
    const second = installDesignerTestHook(() => ({ version: "second" }));
    first();
    expect(window.__designer?.state().version).toBe("second");
    second();
    expect(window.__designer).toBeUndefined();
  });
});

describe("Designer and the test hook", () => {
  it("installs the hook on mount with the sample design's state and removes it on unmount", () => {
    expect(window.__designer).toBeUndefined();
    const { unmount } = render(<Designer host={host} />);
    const s = window.__designer?.state();
    expect(s).toEqual(opened());
    expect(s?.parts).toHaveLength(6);
    expect(Object.keys(s ?? {})).toEqual(HOOK_KEYS);
    unmount();
    expect(window.__designer).toBeUndefined();
  });

  it("returns a fresh copy on every call, so a caller cannot change the Designer's state", () => {
    render(<Designer host={host} />);
    const a = window.__designer!.state();
    a.versions.push("Alternative Z");
    a.parts[0].shown = false;
    a.busy = true;
    expect(window.__designer!.state()).toEqual(opened());
  });
});

describe("useDesignerTestHook", () => {
  function Owner({ version }: { version: string }) {
    useDesignerTestHook({ version });
    return null;
  }
  /** Rendered after Owner: its layout effect runs right after Owner's, in the same commit. */
  function Reader({ seen }: { seen: string[] }) {
    useLayoutEffect(() => {
      seen.push(window.__designer?.state().version ?? "(no hook)");
    });
    return null;
  }

  it("is never one render behind: the committed state is readable in the same commit", () => {
    const seen: string[] = [];
    const { rerender, unmount } = render(
      <>
        <Owner version="Original" />
        <Reader seen={seen} />
      </>,
    );
    rerender(
      <>
        <Owner version="Alternative A" />
        <Reader seen={seen} />
      </>,
    );
    rerender(
      <>
        <Owner version="Alternative B" />
        <Reader seen={seen} />
      </>,
    );
    expect(seen).toEqual(["Original", "Alternative A", "Alternative B"]);
    unmount();
    expect(window.__designer).toBeUndefined();
  });
});
