// T11 (as Collide T51): the afterPack hook sets Shatter.exe's icon, name and version with resedit (no Wine).
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import * as ResEdit from "resedit";

const require = createRequire(import.meta.url);
const hook = require("../../scripts/after-pack.cjs") as {
  versionParts: (v: string) => number[];
  editExe: (o: Record<string, string>) => Promise<void>;
};
const icon = join(__dirname, "..", "..", "electron", "icons", "icon.ico");

describe("T11 afterPack (resedit)", () => {
  it("turns a semver version into four numbers", () => {
    expect(hook.versionParts("0.1.2")).toEqual([0, 1, 2, 0]);
    expect(hook.versionParts("1.2.3-beta.4")).toEqual([1, 2, 3, 0]);
  });

  it("writes the icon and the version strings into an exe", async () => {
    const dir = mkdtempSync(join(tmpdir(), "shatter-t11-"));
    const exePath = join(dir, "Shatter.exe");
    writeFileSync(exePath, Buffer.from(ResEdit.NtExecutable.createEmpty(false, false).generate()));

    await hook.editExe({
      exePath,
      iconPath: icon,
      version: "0.1.2",
      productName: "Shatter",
      description: "Shatter",
      copyright: "Copyright © 2026 Block Concepts LLC",
      company: "Block Concepts LLC",
    });

    const exe = ResEdit.NtExecutable.from(readFileSync(exePath));
    const res = ResEdit.NtExecutableResource.from(exe);
    const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
    const ico = ResEdit.Data.IconFile.from(readFileSync(icon));
    expect(groups).toHaveLength(1);
    expect(groups[0].icons).toHaveLength(ico.icons.length);

    const [vi] = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
    expect(vi.fixedInfo.fileVersionMS).toBe((0 << 16) | 1);
    expect(vi.fixedInfo.fileVersionLS).toBe(2 << 16);
    const strings = vi.getStringValues({ lang: 1033, codepage: 1200 });
    expect(strings.ProductName).toBe("Shatter");
    expect(strings.FileVersion).toBe("0.1.2");
    expect(strings.CompanyName).toBe("Block Concepts LLC");
  });
});
