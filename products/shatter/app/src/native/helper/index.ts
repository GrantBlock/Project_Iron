// T8: the Shatter helper (D18): starts this PC's VNC server only on request, asks it to bind this PC's mesh address only
// (the override program does; UltraVNC takes its binding from Grant's ultravnc.ini, see adapter.ts), and stops it on
// Disconnect. Its password is Windows Credential Manager's (target "Shatter VNC", A): reused when stored,
// else made here and stored; it goes to the adapter and nowhere else (not in a result, the status or an error text).
import { randomBytes } from "node:crypto";
import type { CredentialStore } from "../adapters/credentials";
import type { VncServerAdapter } from "./adapter";

export const VNC_CREDENTIAL = "Shatter VNC";
/** Length of a generated password (A): 16 characters from a 64-letter alphabet. */
export const PASSWORD_LENGTH = 16;

export interface VncHelperDeps {
  adapter: VncServerAdapter;
  credentials: CredentialStore;
  /** This PC's mesh address (Tailscale Self), or null while the VPN is not connected. */
  meshAddress(): string | null;
}

export type HelperStart = { ok: true; address: string; port: number } | { ok: false; error: string };

export interface VncHelper {
  /** `settingsFile`: Settings → UltraVNC settings file (the UltraVNC adapter refuses to start without it). */
  start(o: { port: number; settingsFile?: string }): Promise<HelperStart>;
  stop(): Promise<void>;
  status(): { running: boolean; address: string | null; port: number | null };
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-_.~+=";

export function newPassword(length = PASSWORD_LENGTH): string {
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

const WILDCARD = new Set(["", "0.0.0.0", "::", "[::]", "*"]);

export function createVncHelper(deps: VncHelperDeps): VncHelper {
  let running: { address: string; port: number } | null = null;
  let starting: Promise<HelperStart> | null = null;

  const scrub = (text: string, secret: string | null) => (secret ? text.split(secret).join("[hidden]") : text);

  const startNow = async (port: number, settingsFile: string | undefined): Promise<HelperStart> => {
    const address = deps.meshAddress();
    if (!address || WILDCARD.has(address.trim())) {
      return { ok: false, error: "The mesh VPN is not connected, so Shatter does not start this PC's VNC server (it listens only on the mesh address). Connect the VPN, then open the shortcut again." };
    }
    let password: string | null = null;
    try {
      password = await deps.credentials.get(VNC_CREDENTIAL);
      if (!password) {
        const made = newPassword();
        await deps.credentials.set(VNC_CREDENTIAL, made);
        password = made;
      }
      await deps.adapter.start({ bind: address, port, password, settingsFile });
      running = { address, port };
      return { ok: true, address, port };
    } catch (e) {
      running = null;
      return { ok: false, error: scrub(`Shatter could not start this PC's VNC server: ${e instanceof Error ? e.message : String(e)}`, password) };
    }
  };

  return {
    async start({ port, settingsFile }) {
      if (starting) await starting.catch(() => undefined);
      if (running) {
        if (running.port === port) return { ok: true, address: running.address, port };
        return { ok: false, error: `This PC's VNC server is already running on port ${running.port}. Disconnect that view first.` };
      }
      starting = startNow(port, settingsFile);
      try {
        return await starting;
      } finally {
        starting = null;
      }
    },
    async stop() {
      if (starting) await starting.catch(() => undefined);
      if (!running) return;
      running = null;
      await deps.adapter.stop().catch(() => undefined);
    },
    status: () => (running ? { running: true, address: running.address, port: running.port } : { running: false, address: null, port: null }),
  };
}
