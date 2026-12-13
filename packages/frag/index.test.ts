// T8a (Lydia, written before the code): packages/frag, the Host API contract. Ticket: products/frag/tickets/T8-host-adapters.md.
// Spec: products/frag/SPEC.md "Hosts"; START.md "How Frag fits the apps" (Host API block), D2, D14, D23.
// This file tests ONLY what `packages/frag/index.ts` exports (import "./index"), so how the package is split into files is
// Hrongar's choice (A). Move the code or re-export it from products/frag/app/src (A: prefer moving, and leaving a one-line
// re-export file at each old path so the Frag app's existing tests keep their import paths; list any path you do change).
//
// ===================== THE CONTRACT (for Hrongar) =====================
//
// packages/frag/package.json   { "name": "@iron/frag", "private": true, "version": "0.1.0", "type": "module" } and no dependencies
//                              (React comes from the host app; no new dependency). Its `version` is the version Collide and
//                              Shatter pin (D23).
// packages/frag/index.ts exports:
//
//   export const HOST_API_VERSION = "1.0";
//   export const FRAG_PACKAGE_VERSION: string;           // the package.json version, as a literal constant ("0.1.0")
//   export const HOST_API_REQUIRED: readonly string[];   // the members every host must have (list below, this order not required)
//   export const HOST_API_OPTIONAL: readonly string[];   // ["mountPanelParts"]
//   export function checkHost(host: unknown): string | null;   // null = usable; else a plain-language reason (see "checkHost")
//
//   export interface Rect { x: number; y: number; width: number; height: number }       // CSS px, relative to the host window's page
//   export interface ViewingArea { id: string; label: string; webContentsId: number; rect: Rect }
//   export interface HostCapture {
//     path: string;      // the PNG the host saved in Frag/Local/captures/ (the engine only reads files there)
//     dataUrl: string;   // the same PNG as a data: URL, for the thumbnail
//     width: number; height: number;   // pixels of the PNG
//     label: string;     // "Collide", or "Shatter" + node:port: shown under the thumbnail (D14)
//   }
//   (A) START.md says capture() returns "PNG buffer"; the panel runs in the page and the engine in the main process, so the host
//   saves the PNG (webContents.capturePage(rect)) into Local/captures and hands back its path and a data URL instead.
//   export interface HostContext { app: string; area: string; title?: string; detail?: string }   // e.g. { app: "Collide", area: "Collide" }
//   export interface ToolbarButtonDef { id: string; label: string; title?: string; onClick: () => void }
//   export interface HotkeyDef { id: string; accelerator: string; onPress: () => void }
//   export interface PanelParts { header: HTMLElement; thread: HTMLElement; composer: HTMLElement }
//   export interface HostApi {
//     apiVersion: string;                                        // "1.0"
//     listViewingAreas(): ViewingArea[];
//     activeViewingArea(): string;                               // an id of listViewingAreas()
//     capture(id: string, rect?: Rect): Promise<HostCapture>;    // rect: a sub-rectangle of that area; rejects for an unknown id
//     getContext(id: string): HostContext;
//     mountPanel(el: HTMLElement): void;  unmountPanel(): void;
//     mountPanelParts?(parts: PanelParts): void;                 // optional (Shatter)
//     addToolbarButton(def: ToolbarButtonDef): () => void;       // returns a remover
//     registerHotkey(def: HotkeyDef): () => void;                // returns a remover
//     scope(): unknown;                                          // the app's Local/Shared store and host connection (packages/scope); null when the host has none
//   }
//   export type AskFn = (req: { prompt: string; imagePath?: string }) => Promise<{ answer: string; seen: string[]; assumed: string[] }>;
//   export type PanelHost = Pick<HostApi, "listViewingAreas" | "activeViewingArea" | "capture" | "getContext">;
//
//   Moved or re-exported from the Frag app (same names, same behaviour; their own tests stay green):
//     createEngine, AI_OFF_MESSAGE, PROMPT_CAP, CLAUDE_TIMEOUT_MS      (src/native/engine.ts: a host main process can use the engine)
//     buildPrompt, SHARED_RULES, HISTORY_START                         (src/frag/prompt.ts)
//     SUBJECTS, DEFAULT_SUBJECT_ID, getSubject                         (src/frag/subjects.ts)
//     loadPacks, parsePack, bundledPacks, type Pack                    (src/frag/packs.ts, bundledPacks.ts; the glob now points at products/frag/packs/)
//     FragPanel                                                        (FragPanel.test.tsx)
//
// checkHost(host):
//   - not an object, or a required member missing / of the wrong kind (apiVersion must be a string, the others functions) -> a string
//     that names the missing member (e.g. "capture");
//   - apiVersion with a different MAJOR than HOST_API_VERSION ("2.0", "0.9") -> a string containing both versions;
//   - same major with another minor ("1.3") is fine; an optional member that is missing is fine; an optional member that is present
//     but not a function -> a string naming it;
//   - otherwise null.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as frag from "./index";
import { AI_OFF_MESSAGE, bundledPacks, buildPrompt, checkHost, createEngine, DEFAULT_SUBJECT_ID, FRAG_PACKAGE_VERSION, getSubject, HISTORY_START, HOST_API_OPTIONAL, HOST_API_REQUIRED, HOST_API_VERSION, loadPacks, parsePack, PROMPT_CAP, SUBJECTS } from "./index";

const REQUIRED = ["activeViewingArea", "addToolbarButton", "apiVersion", "capture", "getContext", "listViewingAreas", "mountPanel", "registerHotkey", "scope", "unmountPanel"];

/** A complete host (what Collide's adapter must look like). */
const fakeHost = (over: Record<string, unknown> = {}) => ({
  apiVersion: "1.0",
  listViewingAreas: () => [{ id: "collide", label: "Collide", webContentsId: 1, rect: { x: 0, y: 0, width: 10, height: 10 } }],
  activeViewingArea: () => "collide",
  capture: async () => ({ path: "/x.png", dataUrl: "data:image/png;base64,AA==", width: 10, height: 10, label: "Collide" }),
  getContext: () => ({ app: "Collide", area: "Collide" }),
  mountPanel: () => undefined,
  unmountPanel: () => undefined,
  addToolbarButton: () => () => undefined,
  registerHotkey: () => () => undefined,
  scope: () => null,
  ...over,
});

describe("versions", () => {
  it('HOST_API_VERSION is "1.0" (D2, START.md Host API)', () => {
    expect(HOST_API_VERSION).toBe("1.0");
  });

  it("FRAG_PACKAGE_VERSION is the version in packages/frag/package.json (what hosts pin, D23)", () => {
    const pkg = JSON.parse(readFileSync(fileURLToPath(new URL("./package.json", import.meta.url)), "utf8")) as { version: string; dependencies?: unknown };
    expect(FRAG_PACKAGE_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(FRAG_PACKAGE_VERSION).toBe(pkg.version);
    // No dependencies of its own: React and Electron come from the host app.
    expect(pkg.dependencies ?? {}).toEqual({});
  });
});

describe("the Host API shape", () => {
  it("lists the required members exactly, and mountPanelParts as the one optional member", () => {
    expect([...HOST_API_REQUIRED].sort()).toEqual(REQUIRED);
    expect([...HOST_API_OPTIONAL]).toEqual(["mountPanelParts"]);
  });

  it("checkHost accepts a complete host, with or without mountPanelParts, and any 1.x", () => {
    expect(checkHost(fakeHost())).toBeNull();
    expect(checkHost(fakeHost({ mountPanelParts: () => undefined }))).toBeNull();
    expect(checkHost(fakeHost({ apiVersion: "1.3" }))).toBeNull();
  });

  it.each(REQUIRED)("checkHost names the missing member %s", (member) => {
    const host = fakeHost() as Record<string, unknown>;
    delete host[member];
    const reason = checkHost(host);
    expect(typeof reason).toBe("string");
    expect(reason).toContain(member);
  });

  it("checkHost refuses a member of the wrong kind, an optional one that is not a function, and a non-object", () => {
    expect(checkHost(fakeHost({ capture: "nope" }))).toContain("capture");
    expect(checkHost(fakeHost({ apiVersion: 1 }))).toContain("apiVersion");
    expect(checkHost(fakeHost({ mountPanelParts: 5 }))).toContain("mountPanelParts");
    for (const bad of [null, undefined, 3, "host", []]) expect(typeof checkHost(bad)).toBe("string");
  });

  it("checkHost refuses another major version and says both versions", () => {
    for (const v of ["2.0", "0.9"]) {
      const reason = checkHost(fakeHost({ apiVersion: v }));
      expect(reason).toContain(v);
      expect(reason).toContain(HOST_API_VERSION);
    }
  });
});

describe("what the package carries over from the Frag app", () => {
  it("the engine core: createEngine is usable from a host's main process (no Electron import)", async () => {
    const engine = createEngine({
      settings: () => ({ nettingHost: "", claudePath: "" }),
      fetch: async () => {
        throw new Error("no network in this test");
      },
      spawn: () => {
        const cb: { error?: (e: { code?: string; message: string }) => void } = {};
        setTimeout(() => cb.error?.({ code: "ENOENT", message: "spawn claude ENOENT" }), 1);
        return { writeStdin: () => undefined, closeStdin: () => undefined, onStdout: () => undefined, onStderr: () => undefined, onExit: () => undefined, onError: (f) => void (cb.error = f), kill: () => undefined };
      },
      env: {},
      isPackaged: false,
      capturesDir: "/ud/Frag/Local/captures",
      path: { resolve: (...p) => p.join("/"), relative: () => "", isAbsolute: (p) => p.startsWith("/"), sep: "/" },
      timers: { setTimeout: () => 0, clearTimeout: () => undefined },
    });
    expect((await engine.status()).route).toBe("off");
    await expect(engine.ask({ prompt: "What is this?" })).rejects.toThrow(AI_OFF_MESSAGE);
    expect(PROMPT_CAP).toBe(20000);
  });

  it("the prompt builder, subjects and packs", () => {
    expect(SUBJECTS.map((s) => s.id)).toEqual(["general", "cad", "plc", "windows", "documents"]);
    expect(DEFAULT_SUBJECT_ID).toBe("general");
    expect(getSubject("nope").id).toBe("general");
    expect(typeof loadPacks).toBe("function");
    expect(typeof parsePack).toBe("function");
    const pack = bundledPacks.find((p) => p.id === "frag");
    expect(pack?.name).toBe("Frag");
    const prompt = buildPrompt({ pack: pack!, subject: getSubject("cad"), context: "Collide, a snip", question: "What is this?", history: [{ role: "grant", text: "Hi" }] });
    expect(prompt).toContain("What is this?");
    expect(prompt).toContain(getSubject("cad").promptNotes);
    expect(prompt).toContain("Collide, a snip");
    expect(prompt).toContain(HISTORY_START);
  });

  it("exports FragPanel and nothing that needs Electron at import time", () => {
    expect(typeof frag.FragPanel).toBe("function");
    expect(Object.keys(frag)).toEqual(expect.arrayContaining(["HOST_API_VERSION", "FRAG_PACKAGE_VERSION", "checkHost", "createEngine", "buildPrompt", "FragPanel"]));
  });
});
