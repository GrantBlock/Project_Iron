// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
import { runContractSuite, type Call } from "./helpers";
import * as fx from "../fixtures";
const IK = { "Idempotency-Key": "idem-synthetic-0001" };
const IM = { "If-Match": "3" };

// Jolt "Now": /files/* (If-Match, 412), /pins, /nodes/{id}/clips/{clipId}/pull, /nodes, file.changed; Agent /agent/*.
const calls: Call[] = [
  { name: "list a folder", method: "GET", path: "/files?path=/Shared&cursor=", status: 200, schema: "Page(Item)", response: { items: [fx.item], nextCursor: null } },
  { name: "file meta", method: "GET", path: "/files/itm-1/meta", status: 200, schema: "Item", response: fx.item },
  { name: "by path", method: "GET", path: "/files/by-path?path=/Shared/notes.md", status: 200, schema: "Item", response: fx.item },
  { name: "create a file", method: "POST", path: "/files", headers: IK, request: { path: "/Shared/new.md", body: "x" }, status: 201, schema: "Item", response: fx.item },
  { name: "name clash", method: "POST", path: "/files", headers: IK, status: 409, schema: "ApiError", response: { code: "name_exists", message: "Name exists." } },
  { name: "update a file", method: "PUT", path: "/files/itm-1", headers: IM, status: 200, schema: "Item", response: { ...fx.item, version: 4 } },
  { name: "stale update", method: "PUT", path: "/files/itm-1", headers: IM, status: 412, schema: "ApiError", response: { code: "stale_etag", message: "The file changed." } },
  { name: "move", method: "POST", path: "/files/itm-1/move", headers: IK, request: { path: "/Shared/b.md" }, status: 200, schema: "Item", response: { ...fx.item, path: "/Shared/b.md" } },
  { name: "versions", method: "GET", path: "/files/itm-1/versions", status: 200, schema: "Page(ItemVersion)", response: { items: [fx.itemVersion], nextCursor: null } },
  { name: "trash", method: "GET", path: "/trash", status: 200, schema: "Page(TrashEntry)", response: { items: [fx.trashEntry], nextCursor: null } },
  { name: "start an upload", method: "POST", path: "/uploads", headers: IK, status: 201, schema: "Upload", response: fx.upload },
  { name: "nodes", method: "GET", path: "/nodes", status: 200, schema: "Page(Device)", response: { items: [fx.device], nextCursor: null } },
  { name: "another PC's clips", method: "GET", path: "/nodes/dev-1/clips?since=2026-12-14T00:00:00.000Z&limit=10&type=text", status: 200, schema: "Page(Clip)", response: { items: [fx.clip], nextCursor: null } },
  { name: "pull a clip", method: "POST", path: "/nodes/dev-1/clips/clp-1/pull", headers: IK, status: 200, schema: "Clip", response: fx.clip },
  { name: "list pins", method: "GET", path: "/pins", status: 200, schema: "Page(PinnedClip)", response: { items: [fx.pinnedClip], nextCursor: null } },
  { name: "local roots via Agent", method: "GET", path: "/agent/local/roots", status: 200, schema: "Page(AuthorizedRoot)", response: { items: [fx.authorizedRoot], nextCursor: null } },
  { name: "file feed", method: "GET", path: "/events?topics=files,devices", status: 200, stream: "sse", schema: "FeedEvent", response: [fx.feedEvent] },
];
runContractSuite("jolt", calls, ["GET /files", "POST /files", "PUT /files/{id}", "GET /pins", "GET /nodes", "POST /nodes/{id}/clips/{clipId}/pull", "GET /agent/local/roots", "GET /events"]);
