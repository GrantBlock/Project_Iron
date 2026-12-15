// SPDX-License-Identifier: AGPL-3.0-only
// T13: `node:os` for the web build: the device name the host sees (X-Distill-PC) is "web" (A).
export const hostname = (): string => "web";
export default { hostname };
