// SPDX-License-Identifier: AGPL-3.0-only
// NT13 desktop shell (SPEC §5, C15/C16): one window, upper tab bar for the active app's tabs,
// lower taskbar Netting … Burst. The client is injected (`@netting/client` shape, see AppClient).
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import "./app.css";

/** The part of `@netting/client`'s Client the app uses (structural, so tests inject a fake). */
export interface AppClient {
  request<T = unknown>(o: { method?: string; path: string; body?: unknown; auth?: boolean }): Promise<T>;
  setToken?(token: string | null): void;
  revoked: { readonly value: boolean; subscribe(fn: () => void): () => void };
  events?: unknown;
}

export const APPS = ["Netting", "Shatter", "Collide", "Frag", "Jolt", "Distill", "Burst"] as const;
export type AppName = (typeof APPS)[number];
export const HUB_TABS = ["Devices", "Services", "Storage", "AI", "Remote", "Users", "This PC"] as const;
type HubTab = (typeof HUB_TABS)[number];
const PLACEHOLDER_TAB = "Not built here yet";

interface Device { id: string; name: string; kind?: string; os?: string; online: boolean; lastSeen?: string; path?: string; capabilities?: string[] }
interface Service { id: string; name: string; state: "ok" | "degraded" | "down"; detail?: string }
interface User { id: string; name: string; role: string; quotaBytes: number; aiService?: { kind: string; model?: string } }
interface Quota { used: number; limit: number }
interface Page<T> { items: T[] }

type Slot<T> = { data?: T; error?: string };
interface HubData { nodes: Slot<Device[]>; services: Slot<Service[]>; users: Slot<User[]>; quota: Slot<Quota>; me: Slot<User> }
type Conn = "loading" | "reachable" | "unreachable" | "revoked";

const SEVERITY: Record<Service["state"], "green" | "amber" | "red"> = { ok: "green", degraded: "red", down: "red" };

/** Decimal units, e.g. 1.5 GB, 10 GB. */
export function formatBytes(n: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = n;
  while (v >= 1000 && i < units.length - 1) { v /= 1000; i++; }
  return `${Number(v.toFixed(1))} ${units[i]}`;
}

const statusOf = (e: unknown): number | undefined =>
  typeof e === "object" && e !== null && typeof (e as { status?: unknown }).status === "number" ? (e as { status: number }).status : undefined;
const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const emptyHub = (): HubData => ({ nodes: {}, services: {}, users: {}, quota: {}, me: {} });

function isProduction(): boolean {
  return import.meta.env.MODE === "production";
}

export default function App({ client }: { client?: AppClient }) {
  const [activeApp, setActiveApp] = useState<AppName>("Netting");
  const [hubTab, setHubTab] = useState<HubTab>("Devices");
  const [conn, setConn] = useState<Conn>(client ? "loading" : "reachable");
  const [hub, setHub] = useState<HubData>(emptyHub);
  const loadSeq = useRef(0);
  const stateRef = useRef({ activeApp, hubTab, conn });
  stateRef.current = { activeApp, hubTab, conn };

  const load = useCallback(async () => {
    if (!client) return;
    const seq = ++loadSeq.current;
    const get = <T,>(path: string) => client.request<T>({ path });
    const results = await Promise.allSettled([
      get<Page<Device>>("/nodes"), get<Page<Service>>("/admin/services"), get<Page<User>>("/users"),
      get<Quota>("/quota"), get<User>("/me"),
    ]);
    if (seq !== loadSeq.current) return;
    const statuses = results.map((r) => (r.status === "rejected" ? statusOf(r.reason) : undefined));
    if (client.revoked.value || statuses.includes(401)) { setConn("revoked"); return; }
    if (statuses.includes(0)) { setConn("unreachable"); return; }
    const slot = <T,>(r: PromiseSettledResult<unknown>, pick: (v: never) => T): Slot<T> =>
      r.status === "fulfilled" ? { data: pick(r.value as never) } : { error: messageOf(r.reason) };
    setHub({
      nodes: slot(results[0], (v: Page<Device>) => v.items),
      services: slot(results[1], (v: Page<Service>) => v.items),
      users: slot(results[2], (v: Page<User>) => v.items),
      quota: slot(results[3], (v: Quota) => v),
      me: slot(results[4], (v: User) => v),
    });
    setConn("reachable");
  }, [client]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!client) return;
    if (client.revoked.value) setConn("revoked");
    return client.revoked.subscribe(() => { if (client.revoked.value) setConn("revoked"); });
  }, [client]);

  // Test hook (A): only outside production, evaluated at mount.
  useEffect(() => {
    if (isProduction()) return;
    const w = window as unknown as Record<string, unknown>;
    const hook = { state: () => ({ ...stateRef.current }), reload: () => load() };
    w.__netting = hook;
    return () => { if (w.__netting === hook) delete w.__netting; };
  }, [load]);

  if (conn === "revoked") {
    return (
      <div data-testid="netting-shell" className="netting-shell">
        <PairingScreen client={client} onPaired={() => { setConn("loading"); void load(); }} />
      </div>
    );
  }

  const unreachable = conn === "unreachable";
  const tabs: string[] = activeApp === "Netting" ? [...HUB_TABS] : [PLACEHOLDER_TAB];
  const selectedTab = activeApp === "Netting" ? hubTab : PLACEHOLDER_TAB;

  return (
    <div data-testid="netting-shell" className="netting-shell">
      <TabBar
        app={activeApp}
        tabs={tabs}
        selected={selectedTab}
        onSelect={(t) => { if (activeApp === "Netting") setHubTab(t as HubTab); }}
      />
      {unreachable && (
        <div data-testid="unreachable-banner" className="netting-banner" role="alert">
          <span>Netting core is unreachable. AI actions are hidden until it is back.</span>
          <button type="button" onClick={() => void load()}>Retry</button>
        </div>
      )}
      <main
        className="netting-view"
        id="netting-panel"
        role="tabpanel"
        aria-labelledby={tabId(activeApp, selectedTab)}
      >
        {activeApp === "Netting" ? (
          <HubPanel tab={hubTab} hub={hub} conn={conn} client={client} />
        ) : (
          <section className="netting-placeholder">
            <h1>{activeApp}</h1>
            <p>{activeApp} is not built here yet.</p>
          </section>
        )}
      </main>
      <Taskbar active={activeApp} onActivate={setActiveApp} conn={conn} />
    </div>
  );
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const tabId = (app: string, tab: string) => `tab-${slug(app)}-${slug(tab)}`;

function rovingKeys(e: KeyboardEvent, buttons: HTMLElement[], activate: (i: number) => void) {
  const i = buttons.indexOf(e.target as HTMLElement);
  if (i < 0) return;
  const n = buttons.length;
  let next: number | null = null;
  if (e.key === "ArrowRight") next = (i + 1) % n;
  else if (e.key === "ArrowLeft") next = (i - 1 + n) % n;
  else if (e.key === "Home") next = 0;
  else if (e.key === "End") next = n - 1;
  else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activate(i); return; }
  if (next !== null) { e.preventDefault(); buttons[next]!.focus(); }
}

function TabBar({ app, tabs, selected, onSelect }: { app: string; tabs: string[]; selected: string; onSelect(t: string): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent) => {
    const els = Array.from(ref.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? []);
    rovingKeys(e, els, (i) => onSelect(tabs[i]!));
  };
  return (
    <header className="netting-tabbar">
      <div ref={ref} data-testid="tab-bar" role="tablist" aria-label={`${app} tabs`} onKeyDown={onKeyDown}>
        {tabs.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            id={tabId(app, t)}
            aria-selected={t === selected ? "true" : "false"}
            aria-controls="netting-panel"
            tabIndex={t === selected ? 0 : -1}
            onClick={() => onSelect(t)}
          >
            {t}
          </button>
        ))}
      </div>
    </header>
  );
}

const CONN_TEXT: Record<Conn, string> = {
  loading: "Connecting", reachable: "Reachable", unreachable: "Unreachable", revoked: "Signed out",
};

function Taskbar({ active, onActivate, conn }: { active: AppName; onActivate(a: AppName): void; conn: Conn }) {
  const ref = useRef<HTMLDivElement>(null);
  const [focusIdx, setFocusIdx] = useState(() => APPS.indexOf(active));
  const onKeyDown = (e: KeyboardEvent) => {
    const els = Array.from(ref.current?.querySelectorAll<HTMLElement>("button") ?? []);
    rovingKeys(e, els, (i) => onActivate(APPS[i]!));
  };
  return (
    <footer className="netting-taskbar-wrap">
      <div ref={ref} data-testid="netting-taskbar" role="toolbar" aria-label="Applications" className="netting-taskbar" onKeyDown={onKeyDown}>
        {APPS.map((a, i) => (
          <button
            key={a}
            type="button"
            data-testid={`taskbar-app-${a.toLowerCase()}`}
            aria-current={a === active ? "true" : undefined}
            tabIndex={i === focusIdx ? 0 : -1}
            onFocus={() => setFocusIdx(i)}
            onClick={() => onActivate(a)}
          >
            {a}
          </button>
        ))}
      </div>
      <div className="netting-tray" role="status" aria-label="Host state">
        <span data-conn={conn}>[netting-host] · {CONN_TEXT[conn]}</span>
        <Clock />
      </div>
    </footer>
  );
}

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t); }, []);
  return <time dateTime={now.toISOString()}>{now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>;
}

function SlotView<T>({ slot, conn, children }: { slot: Slot<T>; conn: Conn; children(d: T): ReactNode }) {
  if (conn === "unreachable") return <p>No data while Netting core is unreachable.</p>;
  if (slot.error) return <p role="alert">Could not load: {slot.error}</p>;
  if (slot.data === undefined) return <p>Loading…</p>;
  return <>{children(slot.data)}</>;
}

function HubPanel({ tab, hub, conn, client }: { tab: HubTab; hub: HubData; conn: Conn; client?: AppClient }) {
  const online = conn !== "unreachable";
  switch (tab) {
    case "Devices":
      return (
        <section>
          <h1>Devices</h1>
          {online && client && <AddDevice client={client} />}
          <SlotView slot={hub.nodes} conn={conn}>
            {(items) => (
              <ul className="netting-list">
                {items.map((d) => (
                  <li key={d.id} data-testid={`device-${d.id}`}>
                    <strong>{d.name}</strong> <span>{[d.kind, d.os].filter(Boolean).join(" · ")}</span>{" "}
                    <span data-testid={`device-status-${d.id}`} data-online={d.online ? "true" : "false"} className="netting-pill">
                      {d.online ? "Online" : "Offline"}
                    </span>
                    {d.path && <span> · path {d.path}</span>}
                  </li>
                ))}
              </ul>
            )}
          </SlotView>
        </section>
      );
    case "Services":
      return (
        <section>
          <h1>Services</h1>
          <SlotView slot={hub.services} conn={conn}>
            {(items) => (
              <ul className="netting-list">
                {items.map((s) => (
                  <li key={s.id} data-testid={`service-${s.id}`} data-severity={SEVERITY[s.state]}>
                    <strong>{s.name}</strong> <span className="netting-pill">{s.state}</span> {s.detail && <span>{s.detail}</span>}
                  </li>
                ))}
              </ul>
            )}
          </SlotView>
        </section>
      );
    case "Storage":
      return (
        <section>
          <h1>Storage</h1>
          <SlotView slot={hub.quota} conn={conn}>
            {(q) => (
              <p data-testid="storage-quota">
                {formatBytes(q.used)} used of {formatBytes(q.limit)}
              </p>
            )}
          </SlotView>
        </section>
      );
    case "AI":
      return (
        <section>
          <h1>AI</h1>
          <SlotView slot={hub.me} conn={conn}>
            {(me) => <AiPanel me={me} client={client} />}
          </SlotView>
        </section>
      );
    case "Remote":
      return (
        <section>
          <h1>Remote</h1>
          <p>No live remote sessions.</p>
        </section>
      );
    case "Users":
      return (
        <section>
          <h1>Users</h1>
          <SlotView slot={hub.users} conn={conn}>
            {(items) => (
              <ul className="netting-list">
                {items.map((u) => (
                  <li key={u.id} data-testid={`user-${u.id}`}>
                    <strong>{u.name}</strong> <span>{u.role}</span> <span>quota {formatBytes(u.quotaBytes)}</span>
                  </li>
                ))}
              </ul>
            )}
          </SlotView>
        </section>
      );
    case "This PC":
      return (
        <section>
          <h1>This PC</h1>
          <p>Agent status: [not connected in this build]</p>
        </section>
      );
  }
}

function AiPanel({ me, client }: { me: User; client?: AppClient }) {
  const [result, setResult] = useState<string | null>(null);
  const ai = me.aiService;
  if (!ai) return <p>No AI service set for this user.</p>;
  const local = ai.kind === "local";
  const test = async () => {
    if (!client) return;
    setResult("Testing…");
    try { await client.request({ method: "POST", path: "/ai/config/test" }); setResult("Test passed"); }
    catch (e) { setResult(`Test failed: ${messageOf(e)}`); }
  };
  return (
    <dl className="netting-dl">
      <dt>Service</dt><dd data-testid="ai-service-kind">{ai.kind}</dd>
      <dt>Model</dt><dd data-testid="ai-model">{ai.model ?? "[default]"}</dd>
      <dt>Where data goes</dt>
      <dd data-testid="ai-data-destination">{local ? "Stays on your network" : `Leaves your network (sent to ${ai.kind})`}</dd>
      <dt>Test</dt>
      <dd>
        <button type="button" data-testid="ai-test-button" onClick={() => void test()}>Test</button>
        {result && <span role="status"> {result}</span>}
      </dd>
    </dl>
  );
}

function AddDevice({ client }: { client: AppClient }) {
  const [code, setCode] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const add = async () => {
    setErr(null);
    try {
      const r = await client.request<{ code?: string }>({ method: "POST", path: "/pairing-codes", body: {} });
      setCode(r?.code ?? "[code]");
    } catch (e) { setErr(messageOf(e)); }
  };
  return (
    <div className="netting-add-device">
      <button type="button" onClick={() => void add()}>Add device</button>
      {code && <span role="status"> Pairing code: <code>{code}</code></span>}
      {err && <span role="alert"> Could not create a code: {err}</span>}
    </div>
  );
}

function PairingScreen({ client, onPaired }: { client?: AppClient; onPaired(): void }) {
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!client || !code.trim()) return;
    setErr(null);
    try {
      const r = await client.request<{ token: string }>({
        method: "POST", path: "/devices/pair", auth: false,
        body: { code: code.trim(), name: "[pc-1]", kind: "pc", os: "windows" },
      });
      client.setToken?.(r.token);
      onPaired();
    } catch (e2) { setErr(messageOf(e2)); }
  };
  return (
    <main data-testid="pairing-screen" className="netting-pairing">
      <h1>Pair this PC with Netting</h1>
      <p>This PC is not paired, or its access was revoked. Enter a pairing code from an admin.</p>
      <form onSubmit={(e) => void submit(e)}>
        <label htmlFor="pairing-code">Pairing code</label>
        <input id="pairing-code" type="text" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} />
        <button type="submit">Pair</button>
      </form>
      {err && <p role="alert">Pairing failed: {err}</p>}
    </main>
  );
}
