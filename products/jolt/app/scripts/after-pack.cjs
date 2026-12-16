// SPDX-License-Identifier: AGPL-3.0-only
/* global require, exports, Buffer, console */
/* eslint-disable @typescript-eslint/no-require-imports */
// Jolt build fix (Grant 2026-12-16), copied from Shatter T51: set Jolt.exe (and Jolt Demo.exe)'s icon, name and version without Wine. electron-builder's own step
// (`win.signAndEditExecutable`) runs rcedit, a Windows exe, so it needs Wine on Linux; it is off in package.json and
// this afterPack hook does the same edit with resedit (pure JavaScript). The installers' icons are set by NSIS itself.
const { readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

/** Version as four numbers for the VERSIONINFO block, e.g. "0.1.2" → [0, 1, 2, 0]. */
function versionParts(version) {
  const nums = String(version).split(/[.+-]/).slice(0, 4).map((n) => Number.parseInt(n, 10) || 0);
  while (nums.length < 4) nums.push(0);
  return nums;
}

async function editExe({ exePath, iconPath, version, productName, description, copyright, company }) {
  const ResEdit = await import("resedit");
  const exe = ResEdit.NtExecutable.from(readFileSync(exePath));
  const res = ResEdit.NtExecutableResource.from(exe);

  const ico = ResEdit.Data.IconFile.from(readFileSync(iconPath));
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  const groupId = groups.length > 0 ? groups[0].id : 1;
  const lang = groups.length > 0 ? groups[0].lang : 1033;
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    groupId,
    lang,
    ico.icons.map((i) => i.data),
  );

  const infos = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
  const vi = infos.length > 0 ? infos[0] : ResEdit.Resource.VersionInfo.createEmpty();
  const [a, b, c, d] = versionParts(version);
  vi.setFileVersion(a, b, c, d, 1033);
  vi.setProductVersion(a, b, c, d, 1033);
  const strings = {
    FileDescription: description,
    ProductName: productName,
    InternalName: productName,
    OriginalFilename: `${productName}.exe`,
    CompanyName: company,
    LegalCopyright: copyright,
    FileVersion: version,
    ProductVersion: version,
  };
  const langs = vi.getAllLanguagesForStringValues();
  const targets = langs.length > 0 ? langs : [{ lang: 1033, codepage: 1200 }];
  for (const t of targets) vi.setStringValues(t, strings);
  vi.outputToResourceEntries(res.entries);

  res.outputResource(exe);
  writeFileSync(exePath, Buffer.from(exe.generate()));
}

exports.versionParts = versionParts;
exports.editExe = editExe;

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== "win32") return;
  const info = context.packager.appInfo;
  const exePath = join(context.appOutDir, `${info.productFilename}.exe`);
  const iconPath = join(context.packager.projectDir, "electron", "icons", "icon.ico");
  await editExe({
    exePath,
    iconPath,
    version: info.version,
    productName: info.productName,
    description: info.description || info.productName,
    copyright: info.copyright,
    company: info.companyName || "Block Concepts LLC",
  });
  console.log(`  • resedit  set icon and version ${info.version} on ${exePath}`);
};
