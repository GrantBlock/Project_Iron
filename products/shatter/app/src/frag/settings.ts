// S6: Settings → Frag (S6-CONTRACT.md section 2). Per PC, in `<user data>/frag.json` beside settings.json: the Netting host
// and the Claude Code path the Frag engine (packages/frag/engine.ts) reads through its `settings()` on every call. Never in a
// session folder, never in settings.json, never synced. Nothing here imports Node or Electron: `fs` and `path` are passed in,
// and the checks are shared with the page (Settings → Frag card in src/shell/parts.tsx).

export const FRAG_SETTINGS_FILE = "frag.json";

export interface FragSettings {
  /** "" = none; `host`, `host:port` or `http(s)://host[:port]`, no credentials, no path. */
  nettingHost: string;
  /** "" = `claude` on PATH. */
  claudePath: string;
}

export const EMPTY_FRAG_SETTINGS: FragSettings = { nettingHost: "", claudePath: "" };
export const CLAUDE_PATH_MAX = 1024;

type Check = { ok: true; value: string } | { ok: false; error: string };

/** A control character (code below 32, or DEL): new line, NUL, tab, ... */
const hasControl = (v: string) => [...v].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);

const HOST_HINT = "use host, host:port or http(s)://host:port";

/** The Netting host as typed: trimmed, a trailing "/" dropped. Messages never repeat what was typed (it may hold a password). */
export function checkNettingHost(raw: unknown): Check {
  if (typeof raw !== "string") return { ok: false, error: "Netting host: Shatter could not read the value." };
  const v = raw.trim();
  if (!v) return { ok: true, value: "" };
  if (/\s/.test(v) || hasControl(v)) return { ok: false, error: `Netting host: no spaces or line breaks; ${HOST_HINT}.` };
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(v);
  if (scheme && !/^https?$/i.test(scheme[1])) return { ok: false, error: `Netting host: only http:// or https:// addresses; ${HOST_HINT}.` };
  const value = v.replace(/\/+$/, "");
  const rest = scheme ? value.slice(scheme[0].length) : value;
  if (rest.includes("@")) return { ok: false, error: "Netting host: no user name or password in the address." };
  if (/[/?#]/.test(rest)) return { ok: false, error: `Netting host: no path, query or fragment; ${HOST_HINT}.` };
  const m = /^([A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?|\[[0-9A-Fa-f:.]+\])(?::(\d+))?$/.exec(rest);
  if (!m) return { ok: false, error: `Netting host: not a host name; ${HOST_HINT}.` };
  if (m[2] !== undefined) {
    const port = Number(m[2]);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return { ok: false, error: "Netting host: the port must be a whole number from 1 to 65535." };
  }
  return { ok: true, value };
}

/** The Claude Code program: trimmed; "" = `claude` on PATH. */
export function checkClaudePath(raw: unknown): Check {
  if (typeof raw !== "string") return { ok: false, error: "Claude Code path: Shatter could not read the value." };
  const v = raw.trim();
  if (hasControl(v)) return { ok: false, error: "Claude Code path: no line breaks or control characters." };
  if (v.length > CLAUDE_PATH_MAX) return { ok: false, error: `Claude Code path: at most ${CLAUDE_PATH_MAX} characters.` };
  return { ok: true, value: v };
}

export interface FragSettingsFs {
  readFileSync(p: string, encoding: "utf8"): string;
  writeFileSync(p: string, data: string, encoding: "utf8"): void;
  mkdirSync(p: string, options: { recursive: true }): unknown;
}

export interface FragSettingsStore {
  /** Reads frag.json on every call; never throws (anything unreadable or invalid reads as ""). */
  read(): FragSettings;
  /** Checks both fields first; a bad one writes nothing and throws an Error naming the field. Returns what it stored. */
  save(v: unknown): FragSettings;
}

export function createFragSettings(deps: { fs: FragSettingsFs; path: { join(...p: string[]): string }; userData: () => string }): FragSettingsStore {
  const file = () => deps.path.join(deps.userData(), FRAG_SETTINGS_FILE);
  return {
    read() {
      let raw: unknown;
      try {
        raw = JSON.parse(deps.fs.readFileSync(file(), "utf8"));
      } catch {
        return { ...EMPTY_FRAG_SETTINGS };
      }
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...EMPTY_FRAG_SETTINGS };
      const r = raw as Record<string, unknown>;
      const host = checkNettingHost(r.nettingHost);
      const program = checkClaudePath(r.claudePath);
      // A hand-edited host that fails the check reads as none, so credentials never reach a request (A).
      return { nettingHost: host.ok ? host.value : "", claudePath: program.ok ? program.value : "" };
    },
    save(v) {
      if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("Frag settings: Shatter could not read the values. Try again.");
      const r = v as Record<string, unknown>;
      const host = checkNettingHost(r.nettingHost);
      if (!host.ok) throw new Error(host.error);
      const program = checkClaudePath(r.claudePath);
      if (!program.ok) throw new Error(program.error);
      const stored: FragSettings = { nettingHost: host.value, claudePath: program.value };
      deps.fs.mkdirSync(deps.userData(), { recursive: true });
      deps.fs.writeFileSync(file(), `${JSON.stringify(stored, null, 2)}\n`, "utf8");
      return stored;
    },
  };
}
