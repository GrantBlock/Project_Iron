// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
import { runContractSuite, type Call } from "./helpers";
import * as fx from "../fixtures";
const IK = { "Idempotency-Key": "idem-synthetic-0001" };
const IM = { "If-Match": "3" };

// Hoard "Now": the same base; /jolt/* -> /files/*, /pins; /frag/sessions* -> /sessions*; node.status -> device.status;
// clip.added -> clip.pinned.
const calls: Call[] = [
  { name: "pair this phone", method: "POST", path: "/devices/pair", headers: IK, request: { code: "123456", name: "[phone-1]", kind: "phone", os: "ios" }, status: 200, schema: "PairResponse", response: fx.pairResponse },
  { name: "bad pairing code", method: "POST", path: "/devices/pair", headers: IK, status: 401, schema: "ApiError", response: { code: "bad_code", message: "Code unknown or used." } },
  { name: "health", method: "GET", path: "/health", status: 200, schema: "Health", response: fx.health },
  { name: "who am I", method: "GET", path: "/me", status: 200, schema: "User", response: fx.user },
  { name: "nodes", method: "GET", path: "/nodes", status: 200, schema: "Page(Device)", response: { items: [fx.device], nextCursor: null } },
  { name: "files", method: "GET", path: "/files?path=/Shared&q=notes", status: 200, schema: "Page(Item)", response: { items: [fx.item], nextCursor: null } },
  { name: "save a markdown file", method: "PUT", path: "/files/itm-1", headers: IM, status: 200, schema: "Item", response: { ...fx.item, version: 4 } },
  { name: "send a text clip", method: "POST", path: "/pins/text", headers: IK, request: { text: "hello" }, status: 201, schema: "PinnedClip", response: fx.pinnedClip },
  { name: "shared clips", method: "GET", path: "/pins", status: 200, schema: "Page(PinnedClip)", response: { items: [fx.pinnedClip], nextCursor: null } },
  { name: "Frag threads", method: "GET", path: "/sessions?kind=frag", status: 200, schema: "Page(SessionRecord)", response: { items: [fx.sessionRecord], nextCursor: null } },
  { name: "Frag note", method: "POST", path: "/sessions/ses-1/notes", headers: IK, status: 201, schema: "SessionRecord", response: { ...fx.sessionRecord, version: 2 } },
  { name: "ports for phones", method: "GET", path: "/ports?mobile=true", status: 200, schema: "Page(Port)", response: { items: [fx.port], nextCursor: null } },
  { name: "start an upload", method: "POST", path: "/uploads", headers: IK, status: 201, schema: "Upload", response: fx.upload },
  { name: "events", method: "GET", path: "/events?topics=devices,clips,sessions,ports,files", status: 200, stream: "sse", schema: "FeedEvent", response: [{ ...fx.feedEvent, id: "50", topic: "devices", type: "device.status", subject: { kind: "device", id: "dev-1" } }, { ...fx.feedEvent, id: "51", topic: "clips", type: "clip.pinned", subject: { kind: "pin", id: "pin-1" } }] },
];
runContractSuite("hoard", calls, ["POST /devices/pair", "GET /me", "GET /nodes", "GET /files", "PUT /files/{id}", "POST /pins/text", "GET /pins", "GET /sessions", "POST /sessions/{id}/notes", "GET /ports", "POST /uploads", "GET /events"]);
