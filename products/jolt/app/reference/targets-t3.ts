// SPDX-License-Identifier: AGPL-3.0-only
// T3 (Hrongar): where the reference harness's fakes listen (reference/global-setup.ts) and the app address that uses them.
export const REF_CORE_PORT = 17820;
export const REF_AGENT_PORT = 17821;
export const REF_APP_QUERY = `?agent=${encodeURIComponent(`http://127.0.0.1:${REF_AGENT_PORT}`)}`;
