// SPDX-License-Identifier: AGPL-3.0-only
// T13: `node:crypto` for the web build. Only randomUUID is used on the web (library ids); Local libraries (createHash, randomBytes) are
// desktop only and refuse here.
export const randomUUID = (): string => globalThis.crypto.randomUUID();
export const createHash = (): never => {
  throw new Error("Local libraries are not available on web");
};
export const randomBytes = (): never => {
  throw new Error("Local libraries are not available on web");
};
export default { randomUUID, createHash, randomBytes };
