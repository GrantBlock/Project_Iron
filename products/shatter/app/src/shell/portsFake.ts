// T9, test only: the in-page stand-in for the scan's sockets (e2e/t9-open-port.spec.ts). Loaded only by ports.ts in a
// dev build with ?fake or ?fakeVpn=1 and no window.shatter; never in a production or Electron build. The REAL scanner
// (src/native/ports/scanner.ts) runs over a fake `net` whose answers and log are
//   window.__shatterFake.ports = { open: Record<address, number[]>, set(open), attempts: { address, port }[] }
// The field is added to window.__shatterFake in place (the other fakes' fields stay).
import { createScanner, type TailnetNode } from "../native/ports/scanner";
import { localConnect, type PortsBackend } from "./ports";

export interface FakePortsControl {
  open: Record<string, number[]>;
  set(open: Record<string, number[]>): void;
  attempts: { address: string; port: number }[];
}

/** The little of a socket the scanner uses. */
class FakeSocket {
  private readonly handlers = new Map<string, ((...a: unknown[]) => void)[]>();
  destroyed = false;
  on(event: string, cb: (...a: unknown[]) => void) {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), cb]);
    return this;
  }
  emit(event: string, ...a: unknown[]) {
    for (const cb of this.handlers.get(event) ?? []) cb(...a);
  }
  destroy() {
    this.destroyed = true;
    return this;
  }
}

export function createFakePorts(win: Window): PortsBackend {
  const control: FakePortsControl = {
    open: {},
    set(open) {
      control.open = open && typeof open === "object" ? { ...open } : {};
    },
    attempts: [],
  };
  let current: readonly TailnetNode[] = [];
  const net = {
    createConnection({ host, port }: { host: string; port: number }) {
      control.attempts.push({ address: host, port });
      const s = new FakeSocket();
      const answers = (control.open[host] ?? []).includes(port);
      queueMicrotask(() => {
        if (s.destroyed) return;
        if (answers) s.emit("connect");
        else s.emit("error", Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }));
      });
      return s;
    },
  };
  const scanner = createScanner({ net, nodes: () => current });
  const w = win as unknown as { __shatterFake?: Record<string, unknown> };
  const install = () => {
    if (!w.__shatterFake) w.__shatterFake = {};
    w.__shatterFake.ports = control;
  };
  // Installed by the backend the shell keeps (it subscribes with onOpen), so React's double effect in dev never
  // leaves the page with the door of a closed fake.
  return {
    kind: "fake",
    scan: (node, nodes) => {
      current = nodes;
      return scanner.scan(node);
    },
    connect: (_sid, node, port, nodes) => localConnect(node, port, nodes),
    onOpen: () => {
      install();
      return () => undefined;
    },
    close() {
      if (w.__shatterFake?.ports === control) {
        delete w.__shatterFake.ports;
        if (!Object.keys(w.__shatterFake).length) delete w.__shatterFake;
      }
    },
  };
}
