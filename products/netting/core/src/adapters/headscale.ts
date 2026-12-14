// SPDX-License-Identifier: AGPL-3.0-only
// Headscale adapter (SPEC 2.1 revoke, SPEC 8: behind an adapter with a fake).

export interface HeadscaleAdapter {
  /** Expire the Headscale node so the device drops off the tailnet. */
  expireNode(nodeId: string): Promise<void>;
}

/** Default no-op fake; the real client against [headscale-url] is a later ticket. */
export function noopHeadscale(): HeadscaleAdapter {
  return { async expireNode() { /* no-op */ } };
}
