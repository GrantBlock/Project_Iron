// SPDX-License-Identifier: AGPL-3.0-only
// Headscale adapter (SPEC 2.1 revoke, 2.2 presence, SPEC 8: behind an adapter with a fake).

/** A Headscale node as the adapter reports it; `id` is the device's `headscaleNodeId`. */
export interface HeadscaleNode { id: string; online: boolean; lastSeen: string /* ISO */; tags: string[] }

export interface HeadscaleAdapter {
  /** Expire the Headscale node so the device drops off the tailnet. */
  expireNode(nodeId: string): Promise<void>;
  /** Every node with its presence (NT04). Optional so older fakes keep working; absent = []. */
  listNodes?(): Promise<HeadscaleNode[]>;
}

/** Default fake: no-op expiry, no nodes. The real client against [headscale-url] is a later ticket. */
export function noopHeadscale(): HeadscaleAdapter {
  return { async expireNode() { /* no-op */ }, async listNodes() { return []; } };
}
