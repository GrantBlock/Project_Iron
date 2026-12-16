// T3: the mesh VPN in the main process: the watcher (vpnWatcher.ts) over the Tailscale CLI adapter
// (adapters/tailscale.ts), every change sent to the window, and the Shatter host's bind address kept in step: while
// connected the host server listens on this PC's own tailnet IPv4 (Tailscale Self), otherwise on 127.0.0.1 (never a
// wildcard). The address goes through host.json (hostConfig.ts); the runtime restarts the server when it changed.
// Node pieces (exec, fs, path) are passed in, so this is tested with fakes.
import { createTailscale, tailscaleBin, type Exec } from "./adapters/tailscale";
import { readBindAddress, tailnetBindAddress, writeBindAddress, type HostConfigWriteDeps } from "./hostConfig";
import { createVpnWatcher, type VpnAdapter, type VpnSnapshot } from "./vpnWatcher";

export interface VpnServiceDeps {
  /** Runs the CLI without a shell (node:child_process execFile). Not needed when `adapter` is given. */
  exec?: Exec;
  /** process.env: SHATTER_TAILSCALE_BIN (A). */
  env?: Record<string, string | undefined>;
  /** app.isPackaged: a packaged app ignores SHATTER_TAILSCALE_BIN. */
  packaged?: boolean;
  /** For tests: the adapter itself. */
  adapter?: VpnAdapter;
  /** Every snapshot change (to the window). */
  onChange: (s: VpnSnapshot) => void;
  /** host.json in the user-data folder. */
  hostConfig: HostConfigWriteDeps;
  /** Re-apply the runtime (it restarts the host server when the bind address changed). */
  applyBind: () => Promise<unknown>;
  /** S1: the saved Headscale server (settings.json headscaleUrl), read on every Connect. */
  headscaleUrl?: () => string;
  /** A failure to write host.json or to restart the server. */
  onError?: (e: unknown) => void;
}

export interface VpnService {
  start(): void;
  stop(): void;
  current(): VpnSnapshot;
  connect(): Promise<VpnSnapshot>;
  disconnect(): Promise<VpnSnapshot>;
  /** Resolves when the last bind address change has been applied (tests). */
  settled(): Promise<void>;
}

export function createVpnService(deps: VpnServiceDeps): VpnService {
  const adapter = deps.adapter ?? createTailscale({ exec: deps.exec ?? (() => Promise.reject(new Error("No exec"))), bin: tailscaleBin(deps.env ?? {}, deps.packaged ?? true), ...(deps.headscaleUrl ? { headscaleUrl: deps.headscaleUrl } : {}) });
  let chain: Promise<void> = Promise.resolve();

  /** host.json follows the VPN; the runtime is re-applied only when the address changed. */
  const syncBind = (s: VpnSnapshot) => {
    const want = tailnetBindAddress(s);
    let changed = false;
    try {
      if (readBindAddress(deps.hostConfig) !== want) {
        writeBindAddress(deps.hostConfig, want);
        changed = true;
      }
    } catch (e) {
      deps.onError?.(e);
    }
    if (changed) chain = chain.then(() => deps.applyBind()).then(() => undefined, (e: unknown) => deps.onError?.(e));
  };

  const watcher = createVpnWatcher({
    adapter,
    onChange: (s) => {
      deps.onChange(s);
      syncBind(s);
    },
  });

  return {
    start() {
      // Before the first answer: not connected, so 127.0.0.1 (a tailnet address left from the last run may be gone).
      syncBind(watcher.current());
      watcher.start();
    },
    stop: () => watcher.stop(),
    current: () => watcher.current(),
    async connect() {
      await watcher.connect();
      return watcher.current();
    },
    async disconnect() {
      await watcher.disconnect();
      return watcher.current();
    },
    settled: () => chain,
  };
}
