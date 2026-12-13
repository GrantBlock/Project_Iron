// SPDX-License-Identifier: Apache-2.0
// @netting/jolt-format: the .jolt file format (reader, writer, manifest schema, merge, export stub). Browser, Electron and Node safe.
export { DEFAULT_LIMITS, JoltFormatError, type ErrorCode, type Limits } from "./errors";
export { ManifestSchema, ItemSchema, kindOf, type Manifest, type ManifestItem, type JoltKind } from "./manifest";
export { readJolt, readArchive, writeJolt, addEntries, type Entry, type ReadOptions, type ReadResult, type WriteInput, type NewFile } from "./jolt";
export { mergeJolt, copyName, type MergeResult } from "./merge";
export { isSafePath, MANIFEST_PATH } from "./paths";

/** `export(itemId, target, purpose)`: the export renderers are not decided yet (J-F3). Always rejects. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function exportItem(_itemId: string, _target: string, _purpose: string): Promise<never> {
  throw new Error("export is not decided (J-F3)");
}
export { exportItem as export };
