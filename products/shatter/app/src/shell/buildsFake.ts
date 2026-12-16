// S13, test only: the in-page stand-in for this PC's demo launcher (e2e/s13-builds.spec.ts). Loaded only by builds.ts
// in a dev build with ?fake and no window.shatter; never in a production or Electron build. It answers like the
// launcher (tools/iron-demo/test/CONTRACT.md) and nothing is ever run:
//   window.__shatterFake.builds = { online, apps, startDelayMs, stopDelayMs, calls: { op, name? }[], set(patch) }
// The field is added to window.__shatterFake in place (the other fakes' fields stay).
import type { BuildApp, BuildsStatus } from "../native/bridge";
import type { BuildsBackend } from "./builds";

export interface FakeBuildsControl {
  online: boolean;
  apps: BuildApp[];
  startDelayMs: number;
  stopDelayMs: number;
  calls: { op: "status" | "start" | "stop"; name?: string }[];
  set(patch: { online?: boolean; apps?: BuildApp[]; startDelayMs?: number; stopDelayMs?: number }): void;
}

const NOT_RUNNING = "Demo launcher is not running on this PC. Start it with node tools/iron-demo/launcher.mjs.";

const row = (name: string, folder: string, port: number, path: string, version: string | null, web = true, note: string | null = null): BuildApp => ({
  name,
  folder,
  port,
  path,
  node: "[pc-1]",
  web,
  note,
  version,
  branch: "development",
  running: false,
  status: "stopped",
  output: "",
});

export const FAKE_BUILD_APPS: readonly BuildApp[] = [
  row("hoard", "products/hoard/app", 4401, "/hoard/", "0.1.0"),
  row("collide", "products/collide/app", 4402, "/", "0.2.0"),
  row("netting", "products/netting", 4403, "/", null, false, "no web build yet (desktop app only)"),
];

export function createFakeBuilds(win: Window): BuildsBackend {
  const timers = new Map<string, ReturnType<typeof setTimeout>[]>();
  const clear = (name: string) => {
    for (const t of timers.get(name) ?? []) clearTimeout(t);
    timers.delete(name);
  };
  const control: FakeBuildsControl = {
    online: true,
    apps: FAKE_BUILD_APPS.map((a) => ({ ...a })),
    startDelayMs: 300,
    stopDelayMs: 200,
    calls: [],
    set(patch) {
      if (typeof patch.online === "boolean") control.online = patch.online;
      if (Array.isArray(patch.apps)) {
        for (const name of [...timers.keys()]) clear(name);
        control.apps = patch.apps.map((a) => ({ ...a }));
      }
      if (typeof patch.startDelayMs === "number") control.startDelayMs = patch.startDelayMs;
      if (typeof patch.stopDelayMs === "number") control.stopDelayMs = patch.stopDelayMs;
    },
  };
  const w = win as unknown as { __shatterFake?: Record<string, unknown> };

  const find = (name: string) => {
    const a = control.apps.find((x) => x.name === name);
    if (!a) throw new Error(`Unknown app: ${name}.`);
    return a;
  };
  const setStatus = (name: string, status: BuildApp["status"]) => {
    const a = control.apps.find((x) => x.name === name);
    if (a) Object.assign(a, { status, running: status === "running" });
  };
  const later = (name: string, ms: number, run: () => void) => timers.set(name, [...(timers.get(name) ?? []), setTimeout(run, Math.max(0, ms))]);

  return {
    // Installed by the backend the shell keeps, so React's double effect in dev never leaves the page with the door
    // of a dropped fake.
    activate() {
      if (!w.__shatterFake) w.__shatterFake = {};
      w.__shatterFake.builds = control;
    },
    close() {
      for (const name of [...timers.keys()]) clear(name);
      if (w.__shatterFake?.builds === control) {
        delete w.__shatterFake.builds;
        if (!Object.keys(w.__shatterFake).length) delete w.__shatterFake;
      }
    },
    async status(): Promise<BuildsStatus> {
      control.calls.push({ op: "status" });
      if (!control.online) return { online: false, apps: [] };
      return { online: true, apps: control.apps.map((a) => ({ ...a })) };
    },
    async start(name: string) {
      control.calls.push({ op: "start", name });
      if (!control.online) throw new Error(NOT_RUNNING);
      const a = find(name);
      if (!a.web) throw new Error(`${name} has no web build`);
      if (a.status !== "stopped" && a.status !== "failed") return { name, status: a.status };
      clear(name);
      setStatus(name, "building");
      // building for the first half of the delay, starting for the second, then running.
      const d = control.startDelayMs;
      later(name, d / 2, () => setStatus(name, "starting"));
      later(name, d, () => setStatus(name, "running"));
      return { name, status: "building" };
    },
    async stop(name: string) {
      control.calls.push({ op: "stop", name });
      if (!control.online) throw new Error(NOT_RUNNING);
      find(name);
      clear(name);
      later(name, control.stopDelayMs, () => setStatus(name, "stopped"));
      return { name, status: "stopped" };
    },
  };
}
