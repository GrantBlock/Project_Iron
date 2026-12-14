// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
import { runContractSuite, type Call } from "./helpers";
import * as fx from "../fixtures";
const IK = { "Idempotency-Key": "idem-synthetic-0001" };
const IM = { "If-Match": "3" };

// Distill "Now": /files/* (If-Match, 412), /events?topics=files, /agent/clips and /pins, /sessions?kind=frag, /speech/status.
const calls: Call[] = [
  { name: "open a note", method: "GET", path: "/files/by-path?path=/Shared/notes.md", status: 200, schema: "Item", response: fx.item },
  { name: "save a note", method: "PUT", path: "/files/itm-1", headers: IM, status: 200, schema: "Item", response: { ...fx.item, version: 4 } },
  { name: "stale note", method: "PUT", path: "/files/itm-1", headers: IM, status: 412, schema: "ApiError", response: { code: "stale_etag", message: "The note changed." } },
  { name: "move a note with its assets", method: "POST", path: "/files/itm-1/move", headers: IK, request: { path: "/Shared/Archive/notes.md", withAssets: true }, status: 200, schema: "Item", response: { ...fx.item, path: "/Shared/Archive/notes.md" } },
  { name: "recent clips", method: "GET", path: "/agent/clips?limit=10", status: 200, schema: "Page(Clip)", response: { items: [fx.clip], nextCursor: null } },
  { name: "pinned clips", method: "GET", path: "/pins", status: 200, schema: "Page(PinnedClip)", response: { items: [fx.pinnedClip], nextCursor: null } },
  { name: "Frag sessions", method: "GET", path: "/sessions?kind=frag", status: 200, schema: "Page(SessionRecord)", response: { items: [fx.sessionRecord], nextCursor: null } },
  { name: "speech status", method: "GET", path: "/speech/status", status: 200, schema: "Health", response: fx.health },
  { name: "file changes", method: "GET", path: "/events?topics=files", status: 200, stream: "sse", schema: "FeedEvent", response: [fx.feedEvent, { ...fx.feedEvent, id: "18", type: "file.deleted" }] },
  { name: "missing note", method: "GET", path: "/files/nope/meta", status: 404, schema: "ApiError", response: fx.apiError },
];
runContractSuite("distill", calls, ["GET /files/by-path", "PUT /files/{id}", "GET /agent/clips", "GET /pins", "GET /sessions", "GET /speech/status", "GET /events"]);
