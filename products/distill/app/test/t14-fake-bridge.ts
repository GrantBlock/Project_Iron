// SPDX-License-Identifier: AGPL-3.0-only
// The T14 members of the browser tests' fake bridge (Lydia): `window.distill.settings` ({ load, save }), `window.distill.libraryAdmin`
// ({ list, add, remove, rename, pick }) and a fake OS credential store, installed on top of the T4 multi-library bridge (test/t4-fake-bridge.ts,
// installed first) and, for the pill, the T8 sync fake (test/t8-fake-bridge.ts). Contract: test/T14-CONTRACT.md "The credential bridge" and
// "Platform and bridge". The fake keeps settings in memory, validates a Save the way the contract says (all or nothing), keeps the key only in
// its own credential map and never hands it back. Node side: `installT14` is serialised by `page.addInitScript(installT14, options)`, so its body
// uses nothing from this file; `t14(page)` is the test's handle on it.
import type { Page } from "@playwright/test";

export interface T14Options {
  /** Start with these stored settings (default: none stored, so the app loads the defaults). Must be valid. */
  stored?: Record<string, unknown> | null;
  /** The notice the first load carries (a bad file was found), or null. */
  notice?: string | null;
  /** Start with these credentials (account -> secret). */
  credentials?: Record<string, string>;
}

export interface SaveCall {
  settings: unknown;
  /** "keep" (no property), "remove" (null) or "set" (a string): the value itself is never recorded here. */
  key: "keep" | "remove" | "set";
}

export interface T14Handle {
  /** The settings as stored now, or null before the first successful Save. */
  stored(): Record<string, unknown> | null;
  /** Every `settings.save` the page made, oldest first (whether it was accepted or not). */
  saves(): SaveCall[];
  /** Everything in the fake credential store (account -> secret). The page never gets this. */
  credentials(): Record<string, string>;
  /** Every credential-store call that was made, oldest first (`secret` only on a set). */
  credentialCalls(): { op: "set" | "delete"; account: string; secret?: string }[];
  /** The next credential `set` fails with this message. */
  failCredentialSet(message?: string): void;
  /** The next settings write fails (after validation), so the key must not be stored either. */
  failSettingsWrite(): void;
  /** The library-admin calls the page made (add / remove / rename), oldest first. */
  libraryOps(): { op: "add" | "remove" | "rename"; id?: string; name?: string; root?: string; scope?: string }[];
  /** Everything that was ever returned to the page, as one string (the grep test looks for a secret in it). */
  replies(): string;
}

/** Runs in the page (before the app's scripts, after installFakeBridge4). Self-contained. */
export function installT14(opts: T14Options = {}): void {
  type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const w = window as unknown as { distill: Record<string, any>; __t14: unknown }; // eslint-disable-line @typescript-eslint/no-explicit-any
  const GROUNDS = ["sage", "stone", "slate", "ash", "umber", "cobalt", "bone", "moss", "jade", "linen", "fog", "olive", "lichen", "paper"];
  const DEFAULTS: Json = {
    version: 1,
    defaultScope: "shared",
    netting: { host: "" },
    claudeConnection: { enabled: false },
    editor: { fontSize: 15, lineWidth: "normal", sourceByDefault: false, spellcheck: true },
    pen: { defaultTool: "pen", pressure: true },
    theme: { mode: "system", aura: "sage" },
  };
  const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
  let stored: Json | null = opts.stored ? copy(opts.stored) : null;
  let notice: string | null = opts.notice ?? null;
  const creds = new Map<string, string>(Object.entries(opts.credentials ?? {}));
  const credCalls: { op: "set" | "delete"; account: string; secret?: string }[] = [];
  const saves: SaveCall[] = [];
  const ops: ReturnType<T14Handle["libraryOps"]> = [];
  const replied: string[] = [];
  let failSet: string | null = null;
  let failWrite = false;
  const ACCOUNT = "claude-api-key";

  const validate = (s: Json): { field: string; message: string }[] => {
    const errs: { field: string; message: string }[] = [];
    const bad = (field: string, message: string) => errs.push({ field, message });
    const obj = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
    if (!obj(s)) return [{ field: "settings", message: "Settings must be an object." }];
    const shape: Record<string, string[]> = { "": ["version", "defaultScope", "netting", "claudeConnection", "editor", "pen", "theme"], netting: ["host"], claudeConnection: ["enabled"], editor: ["fontSize", "lineWidth", "sourceByDefault", "spellcheck"], pen: ["defaultTool", "pressure"], theme: ["mode", "aura"] };
    for (const [sec, keys] of Object.entries(shape)) {
      const o = sec ? s[sec] : s;
      if (!obj(o)) {
        bad(sec || "settings", "Missing section.");
        continue;
      }
      for (const k of Object.keys(o)) if (!keys.includes(k)) bad(sec ? `${sec}.${k}` : k, "Unknown setting.");
      for (const k of keys) if (!(k in o)) bad(sec ? `${sec}.${k}` : k, "Missing setting.");
    }
    if (s.version !== 1) bad("version", "Version must be 1.");
    if (!["local", "shared"].includes(s.defaultScope)) bad("defaultScope", "Default scope is Local or Shared.");
    const host = s.netting?.host;
    const hostOk = ((h: unknown): boolean => {
      if (typeof h !== "string") return false;
      if (h === "") return true;
      const m = /^(?:https:\/\/)?([A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?)(?::(\d{1,5}))?$/.exec(h);
      return !!m && h.length <= 253 && (m[2] === undefined || (Number(m[2]) >= 1 && Number(m[2]) <= 65535));
    })(host);
    if (!hostOk) bad("netting.host", "Enter a host name, optionally with a port.");
    if (typeof s.claudeConnection?.enabled !== "boolean") bad("claudeConnection.enabled", "Must be on or off.");
    const fs = s.editor?.fontSize;
    if (!Number.isInteger(fs) || fs < 12 || fs > 24) bad("editor.fontSize", "Font size is a whole number from 12 to 24.");
    if (!["narrow", "normal", "wide"].includes(s.editor?.lineWidth)) bad("editor.lineWidth", "Line width is narrow, normal or wide.");
    if (typeof s.editor?.sourceByDefault !== "boolean") bad("editor.sourceByDefault", "Must be on or off.");
    if (typeof s.editor?.spellcheck !== "boolean") bad("editor.spellcheck", "Must be on or off.");
    if (!["pen", "highlighter", "eraser", "lasso"].includes(s.pen?.defaultTool)) bad("pen.defaultTool", "Unknown pen tool.");
    if (typeof s.pen?.pressure !== "boolean") bad("pen.pressure", "Must be on or off.");
    if (!["system", "light", "dark", "aura"].includes(s.theme?.mode)) bad("theme.mode", "Unknown theme.");
    if (!GROUNDS.includes(s.theme?.aura)) bad("theme.aura", "Unknown Aura ground.");
    return errs;
  };
  const reply = <T>(v: T): T => {
    replied.push(JSON.stringify(v));
    return copy(v);
  };

  w.distill.settings = {
    load: async () => reply({ settings: copy(stored ?? DEFAULTS), notice: ((n) => ((notice = null), n))(notice), claudeKeySet: creds.has(ACCOUNT) }),
    save: async (input: { settings: Json; claudeKey?: string | null }) => {
      saves.push({ settings: copy(input.settings), key: input.claudeKey === undefined ? "keep" : input.claudeKey === null ? "remove" : "set" });
      const errs = validate(input.settings);
      const k = input.claudeKey;
      if (typeof k === "string" && (k.length === 0 || k.length > 512 || /\s/.test(k))) errs.push({ field: "claudeKey", message: "The key is not valid." });
      if (errs.length) return reply({ ok: false, errors: errs });
      const before = new Map(creds);
      try {
        if (typeof k === "string") {
          credCalls.push({ op: "set", account: ACCOUNT, secret: k });
          if (failSet !== null) {
            failSet = null;
            throw new Error("credential store unavailable");
          }
          creds.set(ACCOUNT, k);
        } else if (k === null) {
          credCalls.push({ op: "delete", account: ACCOUNT });
          creds.delete(ACCOUNT);
        }
      } catch {
        return reply({ ok: false, errors: [{ field: "claudeKey", message: "The key could not be stored in the OS credential store. Nothing was saved." }] });
      }
      if (failWrite) {
        failWrite = false;
        creds.clear();
        for (const [a, s] of before) creds.set(a, s);
        return reply({ ok: false, errors: [{ field: "settings", message: "Settings could not be written. Nothing was saved." }] });
      }
      stored = copy(input.settings);
      return reply({ ok: true, settings: copy(stored), claudeKeySet: creds.has(ACCOUNT) });
    },
  };

  // Library admin, over whatever libraries the T4 fake serves: added ones are Local or Shared with no notes; removed ones disappear; renamed ones change name.
  const orig = w.distill.libraries as () => Promise<Json[]>;
  const added: Json[] = [];
  const removed = new Set<string>();
  const renamed = new Map<string, string>();
  let nextId = 1;
  const view = (l: Json) => ({ ...l, name: renamed.get(l.id) ?? l.name });
  const all = async (): Promise<Json[]> => [...(await orig()), ...added].filter((l) => !removed.has(l.id)).map(view);
  w.distill.libraries = async () => all();
  const roots = new Map<string, string>();
  const adminView = (l: Json) => ({ id: l.id, name: l.name, root: roots.get(l.id) ?? (l.scope === "shared" ? `Shared/${l.name}` : `/fake/${l.id}`), scope: l.scope, isObsidianVault: false });
  w.distill.libraryAdmin = {
    list: async () => (await all()).map(adminView),
    add: async (i: { name: string; root: string; scope: "local" | "shared" }) => {
      ops.push({ op: "add", name: i.name, root: i.root, scope: i.scope });
      if (!i.name.trim() || !i.root) throw new Error("invalid: name and folder are needed");
      if (i.scope === "local" && /missing/i.test(i.root)) throw new Error("not-found: that folder does not exist");
      for (const l of await all()) if (l.scope === i.scope && roots.get(l.id) === i.root) throw new Error("duplicate: that folder is already a library");
      const id = `lib-new-${nextId++}`;
      const l = { id, name: i.name.trim(), scope: i.scope, isObsidianVault: false, reachable: i.scope === "local", status: i.scope === "local" ? "local" : "no-host", notes: [] };
      added.push(l);
      roots.set(id, i.root);
      return reply(adminView(l));
    },
    remove: async (id: string) => {
      ops.push({ op: "remove", id });
      removed.add(id);
    },
    rename: async (id: string, name: string) => {
      ops.push({ op: "rename", id, name });
      const l = (await all()).find((x) => x.id === id);
      if (!l) throw new Error("not-found: no such library");
      if (!name.trim() || name.trim().length > 80) throw new Error("invalid: the name is empty or too long");
      renamed.set(id, name.trim());
      return reply(adminView({ ...l, name: name.trim() }));
    },
    pick: async () => null,
  };

  const handle: T14Handle = {
    stored: () => (stored ? copy(stored) : null),
    saves: () => copy(saves),
    credentials: () => Object.fromEntries(creds),
    credentialCalls: () => copy(credCalls),
    failCredentialSet: (m) => void (failSet = m ?? "credential store unavailable"),
    failSettingsWrite: () => void (failWrite = true),
    libraryOps: () => copy(ops),
    replies: () => replied.join("\n"),
  };
  Object.defineProperty(window, "__t14", { value: handle, configurable: true });
}

/** The test's handle on the fake (page.evaluate). */
export const t14 = (page: Page) => {
  type H = { __t14: T14Handle };
  return {
    stored: () => page.evaluate(() => (window as unknown as H).__t14.stored()),
    saves: () => page.evaluate(() => (window as unknown as H).__t14.saves()),
    credentials: () => page.evaluate(() => (window as unknown as H).__t14.credentials()),
    credentialCalls: () => page.evaluate(() => (window as unknown as H).__t14.credentialCalls()),
    failCredentialSet: (m?: string) => page.evaluate((x) => (window as unknown as H).__t14.failCredentialSet(x), m),
    failSettingsWrite: () => page.evaluate(() => (window as unknown as H).__t14.failSettingsWrite()),
    libraryOps: () => page.evaluate(() => (window as unknown as H).__t14.libraryOps()),
    replies: () => page.evaluate(() => (window as unknown as H).__t14.replies()),
  };
};
