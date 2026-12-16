// SPDX-License-Identifier: AGPL-3.0-only
// T8 (Lydia): the reference test host. A small Node module that acts as Collide, Shatter or Frag and talks to Jolt only through
// the Apache-2.0 client kit (`products/jolt/client`), the way the real apps will in their next runs (J10). Test code; the Coder may
// extend it but the e2e specs rely on what is here. Contract: ../T8-CONTRACT.md section 5. Synthetic data only.
import { createJoltClient } from "../../../client/src/index";

export type HostApp = "collide" | "shatter" | "frag";
type Source = "recent" | "clipboard" | "local" | "shared";
export interface Grant {
  scope: "shared" | "local";
  folder: string;
}

/** What each host asks for (SPEC "Integration contract", per-app wiring). */
export const HOSTS: Record<HostApp, { label: string; purpose: string; savePurpose: string; accept: string[]; sources: Source[] }> = {
  collide: { label: "Collide", purpose: "Open from Jolt", savePurpose: "Save snip", accept: ["text/markdown", "image/png"], sources: ["recent", "shared", "local"] },
  shatter: { label: "Shatter", purpose: "Open file", savePurpose: "Pin", accept: ["*/*"], sources: ["clipboard", "recent"] },
  frag: { label: "Frag", purpose: "Add photo", savePurpose: "Share shot", accept: ["image/*"], sources: ["recent", "clipboard", "local", "shared"] },
};

let counter = 0;
const newId = (app: string) => `ref-${app}-${Date.now().toString(36)}${(counter++).toString(36)}`;

export interface PickOverrides {
  requestId?: string;
  sessionRef?: string;
  purpose?: string;
  accept?: string[];
  sources?: Source[];
  /** R2-2 (A): a Shared path or `<pc>:/…` the request tab opens at. */
  start?: string;
  /** R2-2: several files may be chosen (every one must be accepted). */
  multiple?: boolean;
}

export function createReferenceHost(app: HostApp, opts: { agentUrl: string; grants?: Grant[]; backoffMs?: number }) {
  const spec = HOSTS[app];
  const client = createJoltClient({ baseUrl: opts.agentUrl, app, retries: 3, backoffMs: opts.backoffMs ?? 20 });
  type PickResult = Awaited<ReturnType<typeof client.pick>>;

  const host = {
    app,
    label: spec.label,
    client,
    /** The old picker window title (no picker window exists for any mode since R2-3). */
    title: (purpose: string = spec.purpose, verb: "choose" | "save" = "choose") => `Jolt — ${verb} for ${spec.label}: ${purpose}`,
    /** Register with the Agent (waits for the user's approval in Jolt when the Agent asks for it). */
    register: () => client.register(app, opts.grants === undefined ? undefined : { grants: opts.grants }),
    /** Starts a pick without waiting: the request id is known at once, `result` settles when Open in <Host> is pressed in Jolt's main window or the request is cancelled/closed (R2-2). */
    startPick(over: PickOverrides = {}): { requestId: string; result: Promise<PickResult> } {
      const requestId = over.requestId ?? newId(app);
      const result = client.pick({
        requestId,
        purpose: over.purpose ?? spec.purpose,
        accept: over.accept ?? spec.accept,
        sources: over.sources ?? spec.sources,
        ...(over.sessionRef !== undefined ? { sessionRef: over.sessionRef } : {}),
        ...(over.start !== undefined ? { start: over.start } : {}),
        ...(over.multiple !== undefined ? { multiple: over.multiple } : {}),
      });
      result.catch(() => undefined);
      return { requestId, result };
    },
    /** Starts a save without waiting. */
    startSave(file: { name: string; mime: string; bytes: Uint8Array | string }, over: PickOverrides = {}): { requestId: string; result: Promise<PickResult> } {
      const requestId = over.requestId ?? newId(app);
      const result = client.save({ requestId, purpose: over.purpose ?? spec.savePurpose, accept: [], sources: [], saveAs: { name: file.name, mime: file.mime }, ...(over.sessionRef !== undefined ? { sessionRef: over.sessionRef } : {}), ...(over.start !== undefined ? { start: over.start } : {}) }, file.bytes);
      result.catch(() => undefined);
      return { requestId, result };
    },
    /** Frag, Add photo. */
    addPhoto: (over: PickOverrides = {}) => host.startPick(over),
    /** Collide, Open from Jolt. */
    openFromJolt: (over: PickOverrides = {}) => host.startPick(over),
    /** Shatter, Open file / More in Jolt. */
    openFile: (over: PickOverrides = {}) => host.startPick(over),
    /** Collide, save a snip to Shared. */
    saveSnip: (file: { name: string; bytes: Uint8Array | string; mime?: string }, over: PickOverrides = {}) =>
      host.startSave({ name: file.name, mime: file.mime ?? "image/png", bytes: file.bytes }, over),
  };
  return host;
}
export type ReferenceHost = ReturnType<typeof createReferenceHost>;
