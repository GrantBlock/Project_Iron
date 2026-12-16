// @vitest-environment node
// S2 review hardening (Hrongar's own tests; Lydia's files.test.ts is the contract): the clip record read, the saved-size cap
// and the temporary file of main's Save.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { collideBytes, markdownPackage } from "../../../tests/fixtures/collide/make";
import { createCollideTabFiles, MAX_CLIP_RECORD_BYTES, MAX_OPEN_BYTES, type CollideTabFilesDeps } from "./files";

let root: string;
let session: string;
const SID = "s1";
const make = (over: Partial<CollideTabFilesDeps["fs"]> = {}) =>
  createCollideTabFiles({ fs: { ...fs, ...over } as CollideTabFilesDeps["fs"], path, sessionFolder: (id) => (id === SID ? session : null), collideFolders: () => [] });

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "shatter-s2h-")));
  session = path.join(root, "session");
  fs.mkdirSync(path.join(session, "clips"), { recursive: true });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe("S2 main: a clip record that cannot be read", () => {
  it("a record that is not JSON, or too large, gets the cause-and-fix message (no parser error text)", () => {
    fs.writeFileSync(path.join(session, "clips", "c1.json"), "{ not json");
    expect(() => make().open({ sessionId: SID, clipId: "c1" })).toThrow("That clip's record cannot be read. Pin it again from the PC it came from.");
    fs.writeFileSync(path.join(session, "clips", "c2.json"), " ".repeat(MAX_CLIP_RECORD_BYTES + 1));
    expect(() => make().open({ sessionId: SID, clipId: "c2" })).toThrow("That clip's record cannot be read.");
    fs.writeFileSync(path.join(session, "clips", "c3.json"), JSON.stringify({ id: "c3" }));
    expect(() => make().open({ sessionId: SID, clipId: "c3" })).toThrow("That clip's record cannot be read.");
  });
});

describe("S2 main: Save's size cap and temporary file", () => {
  it("refuses bytes larger than the open cap and leaves the target alone", () => {
    const target = path.join(session, "big.md");
    fs.writeFileSync(target, "# Original\n");
    const big = new Uint8Array(MAX_OPEN_BYTES + 1).fill(0x61);
    expect(() => make().save({ sessionId: SID, file: target }, big)).toThrow(/larger than 256 MB/);
    expect(fs.readFileSync(target, "utf8")).toBe("# Original\n");
    expect(fs.readdirSync(session).sort()).toEqual(["big.md", "clips"]);
  });

  it("writes the temporary file exclusively (wx) and removes it when the rename fails", () => {
    const target = path.join(session, "b.collide");
    const before = collideBytes(markdownPackage());
    fs.writeFileSync(target, before);
    const flags: unknown[] = [];
    const files = make({
      writeFileSync: ((p: fs.PathOrFileDescriptor, d: string | NodeJS.ArrayBufferView, o?: fs.WriteFileOptions) => {
        flags.push(typeof o === "object" && o ? o.flag : o);
        return fs.writeFileSync(p, d, o);
      }) as typeof fs.writeFileSync,
      renameSync: () => {
        throw new Error("disk full");
      },
    });
    expect(() => files.save({ sessionId: SID, file: target }, collideBytes(markdownPackage({ text: "# Edited\n" })))).toThrow("disk full");
    expect(flags).toEqual(["wx"]);
    expect(Buffer.from(fs.readFileSync(target)).equals(Buffer.from(before))).toBe(true);
    expect(fs.readdirSync(session).sort()).toEqual(["b.collide", "clips"]);
  });

  it("removes a partial temporary file when the write itself fails", () => {
    const target = path.join(session, "c.collide");
    fs.writeFileSync(target, collideBytes(markdownPackage()));
    const files = make({
      writeFileSync: ((p: fs.PathOrFileDescriptor) => {
        fs.writeFileSync(p, "PK partial", { flag: "wx" });
        throw new Error("write failed");
      }) as typeof fs.writeFileSync,
    });
    expect(() => files.save({ sessionId: SID, file: target }, collideBytes(markdownPackage()))).toThrow("write failed");
    expect(fs.readdirSync(session).sort()).toEqual(["c.collide", "clips"]);
  });
});
