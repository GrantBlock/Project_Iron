// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import * as nodeFs from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createLibraries } from "../src/native/libraries";
import { cleanTmps, tmpDir } from "./t14-fixtures";

// T14 acceptance (Lydia): Libraries in Settings use the T3 API: add and remove exist (T3, tests unchanged); rename is new. Contract: test/T14-CONTRACT.md
// "Libraries". A library's display name is per device (A): renaming changes `libraries.json` only, never a file inside the library.
afterEach(cleanTmps);
const mk = () => {
  const settingsDir = tmpDir();
  return { settingsDir, api: createLibraries({ fs: nodeFs, settingsDir }) };
};
const names = async (api: ReturnType<typeof mk>["api"]) => (await api.list()).map((l) => l.name);

describe("rename (T14)", () => {
  it("changes the display name, keeps the id, root, scope and place in the list, and survives a restart", async () => {
    const { settingsDir, api } = mk();
    const a = await api.add({ name: "Home", root: tmpDir(), scope: "local" });
    const b = await api.add({ name: "Plant", root: "Shared/Plant", scope: "shared" });
    const out = await api.rename(a.id, "  Shop notes  ");
    expect(out).toEqual({ ...a, name: "Shop notes" });
    expect(await api.list()).toEqual([{ ...a, name: "Shop notes" }, b]);
    expect(await createLibraries({ fs: nodeFs, settingsDir }).list()).toEqual([{ ...a, name: "Shop notes" }, b]);
  });

  it("works for a Shared library, and two libraries may share a display name (A: the id is the identity)", async () => {
    const { api } = mk();
    const a = await api.add({ name: "A", root: tmpDir(), scope: "local" });
    const b = await api.add({ name: "B", root: "Shared/B", scope: "shared" });
    await api.rename(b.id, "A");
    expect(await names(api)).toEqual(["A", "A"]);
    expect((await api.list()).map((l) => l.id)).toEqual([a.id, b.id]);
  });

  it("refuses an empty or blank name, a name over 80 characters, an unknown id: nothing changes", async () => {
    const { api } = mk();
    const a = await api.add({ name: "Home", root: tmpDir(), scope: "local" });
    for (const n of ["", "   ", "x".repeat(81)]) await expect(api.rename(a.id, n)).rejects.toMatchObject({ code: "invalid" });
    await expect(api.rename("no-such-id", "Name")).rejects.toMatchObject({ code: "not-found" });
    expect(await names(api)).toEqual(["Home"]);
    await expect(api.rename(a.id, "x".repeat(80))).resolves.toMatchObject({ name: "x".repeat(80) });
  });

  it("never touches the library's own files (a per-device name: .distill/library.json and the notes stay as they were)", async () => {
    const { api } = mk();
    const root = tmpDir();
    nodeFs.writeFileSync(join(root, "A.md"), "a");
    const lib = await api.add({ name: "Home", root, scope: "local" });
    const meta = nodeFs.readFileSync(join(root, ".distill", "library.json"), "utf8");
    await api.rename(lib.id, "Renamed");
    expect(nodeFs.readFileSync(join(root, ".distill", "library.json"), "utf8")).toBe(meta);
    expect(nodeFs.readFileSync(join(root, "A.md"), "utf8")).toBe("a");
  });
});
