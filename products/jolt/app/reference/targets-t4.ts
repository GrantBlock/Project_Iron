// SPDX-License-Identifier: AGPL-3.0-only
// T4 (Lydia): the reference harness's app project has a tiny control server next to its fakes (reference/t4-control.ts), so a spec
// can make a device offline (the prototype has an offline device, shop-pc, by itself). Apart from `pnpm e2e`'s 17812.
export const REF_CONTROL_PORT = 17822;
export const REF_CONTROL_URL = `http://127.0.0.1:${REF_CONTROL_PORT}`;
