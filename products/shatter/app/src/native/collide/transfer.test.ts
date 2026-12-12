// @vitest-environment node
// T4 acceptance (Lydia, written before the code), success criterion 1: a Collide snip or Markdown file saved on one PC
// is on the other two within 5 s, with no manual export. "3 PCs" = three Shatter instances on this machine (RUN.md):
// the Shatter host (server + its save location), PC 2 (a Connected PC client + a Collide watcher on its own Collide
// folder) and PC 3 (a Connected PC client subscribed to /events). Real HTTP on 127.0.0.1, ephemeral port, real fs.watch,
// real timers, temp folders.
//
// What the app must provide (besides watcher.test.ts and host/clips.test.ts):
//   `src/native/collide/index.ts`
//     sendToHost(opts: {
//       client: Pick<ShatterClient, "addClip">;          src/native/client/index.ts
//       fs: { readFileSync(p: string): Uint8Array };
//       sessionId: () => string | null;                   the active session (A: Unsorted when null)
//       sourcePC: string;                                 this PC's node name
//     }): (item: CollideItem) => Promise<void>
//       Posts the item as a communal clip: type = item.kind, origin "collide", name = item.name, sourcePC, files read
//       as base64 (or, for a pullOnly item, only names and sizes with pullOnly: true). Rejects when the host refuses,
//       so the watcher retries.
//   createCollideWatcher(...) with the real node:fs, node:path and global timers (the app's wiring).
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import * as http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { ClipSchema, type Clip } from "../clip";
import { createClient } from "../client/index";
import { hashPassword } from "../host/access";
import { createHostServer } from "../host/server";
import { createStorage } from "../host/storage";
import { createCollideWatcher, sendToHost } from "./index";

const PASSWORD = "t4-three-pcs";
const fixtures = fileURLToPath(new URL("../../../tests/fixtures/collide/", import.meta.url));
const ANNOTATIONS = readFileSync(fixtures + "annotations.json");
const NOTES = readFileSync(fixtures + "notes.md");
const PNG = readFileSync(fileURLToPath(new URL("../../../../../collide/app/tests/fixtures/sample-400x300.png", import.meta.url)));

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

const tempDir = (label: string) => {
  const d = realpathSync(mkdtempSync(path.join(tmpdir(), `shatter-t4-${label}-`)));
  cleanups.push(() => rmSync(d, { recursive: true, force: true }));
  return d;
};

/** A listing of every file under `dir` with its bytes' sha256, to prove nothing in it changed. */
function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rel of fs.readdirSync(dir, { recursive: true }) as string[]) {
    const p = path.join(dir, rel);
    const st = fs.statSync(p);
    out[rel] = st.isDirectory() ? "dir" : crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex") + `@${st.mtimeMs}`;
  }
  return out;
}

async function threePcs() {
  // Host
  const saveLocation = tempDir("host");
  const storage = createStorage({ fs, path, root: saveLocation });
  const server = createHostServer({ http, crypto, storage, accessHash: hashPassword(PASSWORD, crypto) });
  const port = await server.listen(0, "127.0.0.1");
  cleanups.push(() => server.close());
  const baseUrl = `http://127.0.0.1:${port}`;

  // PC 2: client + watcher on its Collide folder; its user-data folder holds the seen-index.
  const pc2 = createClient({ baseUrl, password: PASSWORD });
  const session = await pc2.create({ name: "Bracket redesign" });
  const collide2 = tempDir("pc2-collide");
  const userData2 = tempDir("pc2-userdata");
  const watcher = createCollideWatcher({
    fs: fs as never,
    path,
    folders: [collide2],
    seenFile: path.join(userData2, "collide-seen.json"),
    send: sendToHost({ client: pc2, fs, sessionId: () => session.id, sourcePC: "pc-2" }),
  });
  watcher.start();
  cleanups.push(() => watcher.stop());

  // PC 3: subscribed to the host's pushes.
  const pc3 = createClient({ baseUrl, password: PASSWORD });
  const added: { clip: Clip; at: number }[] = [];
  const stop = await pc3.subscribe((e) => {
    const ev = e as { type: string; clip?: Clip };
    if (ev.type === "clip-added" && ev.clip) added.push({ clip: ev.clip, at: Date.now() });
  });
  cleanups.push(() => stop());

  // Let the watcher's first start settle (an empty folder: nothing to send).
  await new Promise((r) => setTimeout(r, 300));
  return { saveLocation, session, collide2, userData2, pc3, added, watcher };
}

async function waitFor<T>(what: string, get: () => T | undefined, ms: number): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = get();
    if (v !== undefined) return v;
    if (Date.now() > end) throw new Error(`${what}: not within ${ms} ms`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

describe("T4 Collide transfer across three PCs", () => {
  it("a snip folder saved on PC 2 is on the host and reaches PC 3 within 5 s", { timeout: 15_000 }, async () => {
    const pcs = await threePcs();
    const t0 = Date.now();
    // As Collide's Save writes it.
    const dir = path.join(pcs.collide2, "markup-2026-12-11-0930");
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "source.png"), PNG);
    fs.writeFileSync(path.join(dir, "annotations.json"), ANNOTATIONS);
    fs.writeFileSync(path.join(dir, "export.png"), PNG);
    const before = snapshot(pcs.collide2);

    const got = await waitFor("clip-added on PC 3", () => pcs.added.find((a) => a.clip.name === "markup-2026-12-11-0930"), 5000);
    expect(got.at - t0).toBeLessThan(5000);
    const clip = ClipSchema.parse(got.clip);
    expect(clip).toMatchObject({ sessionId: pcs.session.id, type: "snip", origin: "collide", sourcePC: "pc-2", scope: "communal", pullOnly: false, flagged: false });
    expect(Date.parse(clip.createdAt)).toBeGreaterThanOrEqual(t0 - 1000);
    expect(new Date(clip.createdAt).toISOString()).toBe(clip.createdAt);
    expect(clip.files.map((f) => f.name)).toEqual(["source.png", "annotations.json", "export.png"]);

    // On the host, in the session's clips/ folder.
    const stored = path.join(pcs.saveLocation, pcs.session.slug, "clips");
    expect(JSON.parse(fs.readFileSync(path.join(stored, `${clip.id}.json`), "utf8"))).toEqual(clip);
    expect(Buffer.compare(fs.readFileSync(path.join(stored, clip.id, "source.png")), PNG)).toBe(0);
    expect(Buffer.compare(fs.readFileSync(path.join(stored, clip.id, "annotations.json")), ANNOTATIONS)).toBe(0);

    // PC 3 can fetch it, and the host lists it once.
    expect(Buffer.compare(Buffer.from(await pcs.pc3.clipFile(pcs.session.id, clip.id, "export.png")), PNG)).toBe(0);
    await new Promise((r) => setTimeout(r, 1500));
    expect((await pcs.pc3.listClips(pcs.session.id)).map((c) => c.id)).toEqual([clip.id]);
    expect(pcs.added.filter((a) => a.clip.name === clip.name)).toHaveLength(1);

    // Collide's folder is untouched.
    expect(snapshot(pcs.collide2)).toEqual(before);
  });

  it("a .md saved on PC 2 is on the host and reaches PC 3 within 5 s", { timeout: 15_000 }, async () => {
    const pcs = await threePcs();
    const t0 = Date.now();
    fs.writeFileSync(path.join(pcs.collide2, "review-notes.md"), NOTES);
    const before = snapshot(pcs.collide2);

    const got = await waitFor("clip-added on PC 3", () => pcs.added.find((a) => a.clip.name === "review-notes.md"), 5000);
    expect(got.at - t0).toBeLessThan(5000);
    const clip = ClipSchema.parse(got.clip);
    expect(clip).toMatchObject({ sessionId: pcs.session.id, type: "markdown", origin: "collide", sourcePC: "pc-2", pullOnly: false, files: [{ name: "review-notes.md", size: NOTES.length }] });
    expect(Date.parse(clip.createdAt)).toBeGreaterThanOrEqual(t0 - 1000);
    const stored = path.join(pcs.saveLocation, pcs.session.slug, "clips");
    expect(fs.readFileSync(path.join(stored, clip.id, "review-notes.md"))).toEqual(NOTES);
    expect(Buffer.from(await pcs.pc3.clipFile(pcs.session.id, clip.id, "review-notes.md")).toString("utf8")).toBe(NOTES.toString("utf8"));
    expect(snapshot(pcs.collide2)).toEqual(before);
  });

  it("a .md with a secret never leaves PC 2", { timeout: 15_000 }, async () => {
    const pcs = await threePcs();
    const token = "sk-" + "proj-" + "Z9y8X7w6V5u4T3s2R1q0P9o8N7m6";
    fs.writeFileSync(path.join(pcs.collide2, "keys.md"), `# Keys\n\n${token}\n`);
    fs.writeFileSync(path.join(pcs.collide2, "after.md"), NOTES);
    await waitFor("after.md on PC 3", () => pcs.added.find((a) => a.clip.name === "after.md"), 5000);
    await new Promise((r) => setTimeout(r, 1000));
    expect(pcs.added.map((a) => a.clip.name)).toEqual(["after.md"]);
    const all = fs.readdirSync(pcs.saveLocation, { recursive: true }) as string[];
    for (const rel of all) {
      const p = path.join(pcs.saveLocation, rel);
      if (fs.statSync(p).isFile()) expect(fs.readFileSync(p, "utf8")).not.toContain(token);
    }
  });

  it("restarting PC 2's watcher sends nothing twice", { timeout: 15_000 }, async () => {
    const pcs = await threePcs();
    fs.writeFileSync(path.join(pcs.collide2, "once.md"), NOTES);
    await waitFor("once.md on PC 3", () => pcs.added.find((a) => a.clip.name === "once.md"), 5000);
    pcs.watcher.stop();
    const sentAgain: string[] = [];
    const again = createCollideWatcher({
      fs: fs as never,
      path,
      folders: [pcs.collide2],
      seenFile: path.join(pcs.userData2, "collide-seen.json"),
      send: (item) => void sentAgain.push(item.name),
    });
    again.start();
    cleanups.push(() => again.stop());
    await new Promise((r) => setTimeout(r, 3500));
    expect(sentAgain).toEqual([]);
  });
});
