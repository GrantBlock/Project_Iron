// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
import { runContractSuite, type Call } from "./helpers";
import * as fx from "../fixtures";
const IK = { "Idempotency-Key": "idem-synthetic-0001" };
const IM = { "If-Match": "3" };

// Shatter "Now" (SPEC 3.3): sessions -> /sessions?kind=shatter; clips -> /agent/clips and /pins; VNC -> /remote/sessions;
// ports -> /ports with showOnPhones; hook -> /run-events.
const calls: Call[] = [
  { name: "list sessions", method: "GET", path: "/sessions?kind=shatter", status: 200, schema: "Page(SessionRecord)", response: { items: [{ ...fx.sessionRecord, kind: "shatter", ownerApp: "shatter" }], nextCursor: null } },
  { name: "save a session", method: "PUT", path: "/sessions/ses-1", headers: IM, status: 200, schema: "SessionRecord", response: { ...fx.sessionRecord, kind: "shatter", ownerApp: "shatter", version: 4 } },
  { name: "stale save", method: "PUT", path: "/sessions/ses-1", headers: IM, status: 412, schema: "ApiError", response: { code: "stale_etag", message: "The session changed." } },
  { name: "local clips via Agent", method: "GET", path: "/agent/clips?since=2026-12-14T00:00:00.000Z&limit=20", status: 200, schema: "Page(Clip)", response: { items: [fx.clip], nextCursor: null } },
  { name: "pin a clip", method: "POST", path: "/pins", headers: IK, request: { clipId: "clp-1", deviceId: "dev-1", label: "[label-1]" }, status: 201, schema: "PinnedClip", response: fx.pinnedClip },
  { name: "pin a blocked clip", method: "POST", path: "/pins", headers: IK, status: 403, schema: "ApiError", response: { code: "clip_not_clean", message: "A blocked clip cannot be pinned." } },
  { name: "start a VNC view", method: "POST", path: "/remote/sessions", headers: IK, request: { deviceId: "dev-1", mode: "view-only" }, status: 201, schema: "RemoteSession", response: fx.remoteSession },
  { name: "list ports for phones", method: "GET", path: "/ports?mobile=true", status: 200, schema: "Page(Port)", response: { items: [fx.port], nextCursor: null } },
  { name: "add a port", method: "POST", path: "/ports", headers: IK, status: 201, schema: "Port", response: fx.port },
  { name: "session feed", method: "GET", path: "/events?topics=sessions,ports", status: 200, stream: "sse", schema: "FeedEvent", response: [{ ...fx.feedEvent, id: "21", topic: "ports", type: "port.status", subject: { kind: "port", id: "prt-1" } }] },
];
runContractSuite("shatter", calls, ["GET /sessions", "PUT /sessions/{id}", "GET /agent/clips", "POST /pins", "POST /remote/sessions", "GET /ports", "POST /ports", "GET /events"]);
