import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { annotationsJson, b64, collideBytes, markdownPackage, readBack, SNIP_PNG, snipPackage } from "../../../tests/fixtures/collide/make";
import { createCollideTabFiles, type CollideTabFiles } from "./files";

// S2 acceptance (Lydia, written before the code): main-side Collide files (open and save with path checks), real temp folders.
// Contract: ../../../../tickets/S2-CONTRACT.md section 3. Allowed: the session's own folder and the Collide save folders, nothing else.
// The bytes in the tests come from Collide's own writer (products/collide/app/src/io/collideFile.ts, imported read only through the fixtures).

let root: string;
let save: string; // the Shatter save location
let session: string; // <save>/<slug>
let collide: string; // a Collide save folder
let outside: string; // a folder that is neither
let files: CollideTabFiles;

const SID = "sess-1";
const clipDir = (id: string) => path.join(session, "clips", id);
function addClip(id: string, type: "snip" | "markdown" | "file", names: { name: string; bytes: Uint8Array }[], name = id) {
  fs.mkdirSync(clipDir(id), { recursive: true });
  for (const f of names) fs.writeFileSync(path.join(clipDir(id), f.name), f.bytes);
  const clip = {
    id,
    sessionId: SID,
    type,
    origin: "collide",
    name,
    sourcePC: "pc-1",
    createdAt: "2026-12-16T09:00:00.000Z",
    scope: "communal",
    pullOnly: false,
    flagged: false,
    files: names.map((f) => ({ name: f.name, size: f.bytes.length })),
  };
  fs.writeFileSync(path.join(session, "clips", `${id}.json`), JSON.stringify(clip));
}
const read = (p: string) => new Uint8Array(fs.readFileSync(p));

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "shatter-s2-")));
  save = path.join(root, "save");
  session = path.join(save, "demo-session");
  collide = path.join(root, "Documents", "Collide", "Markups");
  outside = path.join(root, "elsewhere");
  for (const d of [session, collide, outside]) fs.mkdirSync(d, { recursive: true });
  files = createCollideTabFiles({ fs, path, sessionFolder: (id: string) => (id === SID ? session : null), collideFolders: () => [collide] });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe("S2 main: open", () => {
  it("opens a .collide file clip by session id + clip id: its bytes, name and format", () => {
    const bytes = collideBytes(snipPackage({ title: "Board" }));
    addClip("c1", "file", [{ name: "board.collide", bytes }]);
    const o = files.open({ sessionId: SID, clipId: "c1" });
    expect(o).toMatchObject({ name: "board.collide", format: "collide", file: path.join(clipDir("c1"), "board.collide") });
    expect(Buffer.from(o.bytes).equals(Buffer.from(bytes))).toBe(true);
  });

  it("opens a Markdown clip as Markdown and a snip clip (a markup folder's source.png) as a PNG", () => {
    const md = new TextEncoder().encode("# Hello\n");
    addClip("m1", "markdown", [{ name: "readme.md", bytes: md }]);
    expect(files.open({ sessionId: SID, clipId: "m1" })).toMatchObject({ name: "readme.md", format: "markdown", file: path.join(clipDir("m1"), "readme.md") });
    const png = SNIP_PNG();
    addClip("s1", "snip", [
      { name: "source.png", bytes: png },
      { name: "annotations.json", bytes: new TextEncoder().encode('{"version":1,"source":{"kind":"image","width":400,"height":300},"shapes":[]}') },
      { name: "export.png", bytes: png },
    ]);
    const o = files.open({ sessionId: SID, clipId: "s1" });
    expect(o).toMatchObject({ name: "source.png", format: "png", file: path.join(clipDir("s1"), "source.png") });
    expect(Buffer.from(o.bytes).equals(Buffer.from(png))).toBe(true);
  });

  it("a snip clip's open result carries the text of its annotations.json (for the page to apply with Collide's parseAnnotations); none for other formats", () => {
    const json = annotationsJson(1);
    addClip("s2", "snip", [
      { name: "source.png", bytes: SNIP_PNG() },
      { name: "annotations.json", bytes: new TextEncoder().encode(json) },
    ]);
    const o = files.open({ sessionId: SID, clipId: "s2" });
    expect(o).toMatchObject({ format: "png", name: "source.png" });
    expect(o.annotations).toBe(json); // the file's text as stored; main does not parse it
    // the same result when the PNG is opened by file (a markup folder in a Collide save folder)
    const folder = path.join(collide, "2026-12-16_board");
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, "source.png"), SNIP_PNG());
    fs.writeFileSync(path.join(folder, "annotations.json"), json);
    expect(files.open({ sessionId: SID, file: path.join(folder, "source.png") }).annotations).toBe(json);
    // a snip folder without annotations.json: no field; a .collide or Markdown: no field
    addClip("s3", "snip", [{ name: "source.png", bytes: SNIP_PNG() }]);
    expect(files.open({ sessionId: SID, clipId: "s3" }).annotations).toBeUndefined();
    addClip("c9", "file", [{ name: "b.collide", bytes: collideBytes(snipPackage()) }]);
    expect(files.open({ sessionId: SID, clipId: "c9" }).annotations).toBeUndefined();
  });

  it("when the saved .collide wins over the PNG, the stale annotations.json is not sent (the package holds the shapes)", () => {
    addClip("s4", "snip", [
      { name: "source.png", bytes: SNIP_PNG() },
      { name: "annotations.json", bytes: new TextEncoder().encode(annotationsJson(1)) },
    ]);
    files.save({ sessionId: SID, file: path.join(clipDir("s4"), "source.png") }, collideBytes(snipPackage({ shapes: 2, title: "source" })));
    const again = files.open({ sessionId: SID, clipId: "s4" });
    expect(again).toMatchObject({ format: "collide", name: "source.collide" });
    expect(again.annotations).toBeUndefined();
  });

  it("opens a file by path inside the session folder and inside a Collide save folder", () => {
    const b = collideBytes(markdownPackage());
    fs.writeFileSync(path.join(collide, "from-collide.collide"), b);
    fs.writeFileSync(path.join(session, "in-session.collide"), b);
    expect(files.open({ sessionId: SID, file: path.join(collide, "from-collide.collide") }).format).toBe("collide");
    expect(files.open({ sessionId: SID, file: path.join(session, "in-session.collide") }).format).toBe("collide");
  });

  it("refuses a path outside the session folder and the Collide folders, with a cause-and-fix message", () => {
    fs.writeFileSync(path.join(outside, "x.collide"), collideBytes(markdownPackage()));
    expect(() => files.open({ sessionId: SID, file: path.join(outside, "x.collide") })).toThrow(/session folder or a Collide folder/);
  });

  it("refuses `..` that climbs out, however it is spelled", () => {
    fs.writeFileSync(path.join(outside, "x.collide"), collideBytes(markdownPackage()));
    for (const f of [path.join(session, "..", "..", "elsewhere", "x.collide"), `${session}/../../elsewhere/x.collide`, path.join(collide, "..", "..", "..", "elsewhere", "x.collide")]) {
      expect(() => files.open({ sessionId: SID, file: f }), f).toThrow(/session folder or a Collide folder/);
    }
  });

  it("refuses a relative path, an empty one and a non-string", () => {
    for (const f of ["x.collide", "", "./x.collide", 7, null, undefined, { a: 1 }]) expect(() => files.open({ sessionId: SID, file: f }), String(f)).toThrow();
  });

  it("refuses a symbolic link that leaves the allowed folders (file link and folder link)", (ctx) => {
    fs.writeFileSync(path.join(outside, "secret.collide"), collideBytes(markdownPackage()));
    try {
      fs.symlinkSync(path.join(outside, "secret.collide"), path.join(session, "link.collide"));
      fs.symlinkSync(outside, path.join(collide, "linked-dir"), "dir");
    } catch {
      ctx.skip(); // Windows without the symlink right: the test runs on the Linux box
    }
    expect(() => files.open({ sessionId: SID, file: path.join(session, "link.collide") })).toThrow(/session folder or a Collide folder/);
    expect(() => files.open({ sessionId: SID, file: path.join(collide, "linked-dir", "secret.collide") })).toThrow(/session folder or a Collide folder/);
  });

  it("refuses an unknown session, a clip id that climbs, a clip of a type that is not Collide's, and a name Collide cannot open", () => {
    addClip("c1", "file", [{ name: "board.collide", bytes: collideBytes(markdownPackage()) }]);
    expect(() => files.open({ sessionId: "nope", clipId: "c1" })).toThrow();
    expect(() => files.open({ sessionId: SID, clipId: "../c1" })).toThrow();
    expect(() => files.open({ sessionId: SID, clipId: "missing" })).toThrow();
    addClip("t1", "file", [{ name: "doc.pdf", bytes: new TextEncoder().encode("%PDF-1.4") }]);
    expect(() => files.open({ sessionId: SID, clipId: "t1" })).toThrow();
    fs.writeFileSync(path.join(session, "a.txt"), "x");
    expect(() => files.open({ sessionId: SID, file: path.join(session, "a.txt") })).toThrow();
  });
});

describe("S2 main: save", () => {
  it("writes EXACTLY the bytes Collide's own writer returned, to the .collide it came from", () => {
    const target = path.join(clipDir("c1"), "board.collide");
    addClip("c1", "file", [{ name: "board.collide", bytes: collideBytes(snipPackage({ shapes: 1 })) }]);
    const edited = collideBytes(snipPackage({ shapes: 2 })); // Collide's writer, after an edit
    const r = files.save({ sessionId: SID, file: target }, edited);
    expect(r).toEqual({ file: target });
    const onDisk = read(target);
    expect(Buffer.from(onDisk).equals(Buffer.from(edited))).toBe(true);
    expect(readBack(onDisk)).toMatchObject({ kind: "snip", shapes: 2 }); // the file reopens in Collide's format
    expect(fs.readdirSync(clipDir("c1"))).toEqual(["board.collide"]); // no temp file left behind
  });

  it("saves into a Collide save folder file as well", () => {
    const target = path.join(collide, "b.collide");
    fs.writeFileSync(target, collideBytes(markdownPackage()));
    const edited = collideBytes(markdownPackage({ text: "# Placeholder notes\n\nFirst line. Edited.\n" }));
    files.save({ sessionId: SID, file: target }, edited);
    expect(Buffer.from(read(target)).equals(Buffer.from(edited))).toBe(true);
  });

  it("a Markdown file saves as Markdown: the text's own bytes, not a package", () => {
    const target = path.join(clipDir("m1"), "readme.md");
    addClip("m1", "markdown", [{ name: "readme.md", bytes: new TextEncoder().encode("# Hello\n") }]);
    const text = new TextEncoder().encode("# Hello\n\nEdited line.\n");
    expect(files.save({ sessionId: SID, file: target }, text)).toEqual({ file: target });
    expect(fs.readFileSync(target, "utf8")).toBe("# Hello\n\nEdited line.\n");
    // a package is never written over a .md
    expect(() => files.save({ sessionId: SID, file: target }, collideBytes(markdownPackage()))).toThrow(/Markdown/i);
    expect(fs.readFileSync(target, "utf8")).toBe("# Hello\n\nEdited line.\n");
  });

  it("a PNG snip saves as a .collide beside it; the PNG is untouched; opening the PNG again gives the saved .collide (A)", () => {
    const png = SNIP_PNG();
    addClip("s1", "snip", [
      { name: "source.png", bytes: png },
      { name: "annotations.json", bytes: new TextEncoder().encode("{}") },
    ]);
    const pngPath = path.join(clipDir("s1"), "source.png");
    const edited = collideBytes(snipPackage({ shapes: 1, title: "source" }));
    const r = files.save({ sessionId: SID, file: pngPath }, edited);
    expect(r).toEqual({ file: path.join(clipDir("s1"), "source.collide") });
    expect(Buffer.from(read(pngPath)).equals(Buffer.from(png))).toBe(true);
    expect(Buffer.from(read(r.file)).equals(Buffer.from(edited))).toBe(true);
    const again = files.open({ sessionId: SID, clipId: "s1" });
    expect(again).toMatchObject({ format: "collide", name: "source.collide", file: r.file });
  });

  it("refuses bytes that are not a package for a .collide, and anything for a name Collide does not write", () => {
    const target = path.join(session, "b.collide");
    fs.writeFileSync(target, collideBytes(markdownPackage()));
    const before = read(target);
    for (const bad of [new Uint8Array(0), new Uint8Array(100), new TextEncoder().encode("PK but not a zip"), "text", null, undefined, [1, 2, 3]]) {
      expect(() => files.save({ sessionId: SID, file: target }, bad as never), String(bad)).toThrow();
    }
    expect(Buffer.from(read(target)).equals(Buffer.from(before))).toBe(true);
    fs.writeFileSync(path.join(session, "a.txt"), "x");
    expect(() => files.save({ sessionId: SID, file: path.join(session, "a.txt") }, collideBytes(markdownPackage()))).toThrow();
  });

  it("refuses to write outside the allowed folders (outside, `..`, unknown session) and leaves the target alone", () => {
    const target = path.join(outside, "x.collide");
    fs.writeFileSync(target, "ORIGINAL");
    const b = collideBytes(markdownPackage());
    expect(() => files.save({ sessionId: SID, file: target }, b)).toThrow(/session folder or a Collide folder/);
    expect(() => files.save({ sessionId: SID, file: path.join(session, "..", "..", "elsewhere", "x.collide") }, b)).toThrow(/session folder or a Collide folder/);
    expect(() => files.save({ sessionId: "nope", file: path.join(session, "n.collide") }, b)).toThrow();
    expect(fs.readFileSync(target, "utf8")).toBe("ORIGINAL");
    expect(fs.existsSync(path.join(session, "n.collide"))).toBe(false);
  });

  it("refuses to write through a symbolic link that leaves the allowed folders", (ctx) => {
    const victim = path.join(outside, "victim.collide");
    fs.writeFileSync(victim, "ORIGINAL");
    try {
      fs.symlinkSync(victim, path.join(session, "evil.collide"));
    } catch {
      ctx.skip();
    }
    expect(() => files.save({ sessionId: SID, file: path.join(session, "evil.collide") }, collideBytes(markdownPackage()))).toThrow(/session folder or a Collide folder/);
    expect(fs.readFileSync(victim, "utf8")).toBe("ORIGINAL");
  });

  it("works from the page's channel shape: base64 is never needed, bytes are Uint8Array; ids and paths only", () => {
    // The bridge passes { sessionId, file } and bytes; main resolves and checks the path (nothing else from the page is trusted).
    expect(b64(new Uint8Array([1]))).toBe("AQ==");
    expect(() => files.save("not-a-ref" as never, collideBytes(markdownPackage()))).toThrow();
  });
});
