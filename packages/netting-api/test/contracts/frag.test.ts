// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
import { runContractSuite, type Call } from "./helpers";
import * as fx from "../fixtures";
const IK = { "Idempotency-Key": "idem-synthetic-0001" };
const IM = { "If-Match": "3" };

// Frag "Now": /health, /ai/run through the Agent; Shared threads -> /sessions?kind=frag, session.updated events.
const calls: Call[] = [
  { name: "health", method: "GET", path: "/health", status: 200, schema: "Health", response: fx.health },
  { name: "list shared threads", method: "GET", path: "/sessions?kind=frag&app=frag", status: 200, schema: "Page(SessionRecord)", response: { items: [fx.sessionRecord], nextCursor: "c2" } },
  { name: "read a thread", method: "GET", path: "/sessions/ses-1", status: 200, schema: "SessionRecord", response: fx.sessionRecord },
  { name: "start a thread", method: "POST", path: "/sessions", headers: IK, status: 201, schema: "SessionRecord", response: fx.sessionRecord },
  { name: "append an item", method: "POST", path: "/sessions/ses-1/items", headers: IK, status: 201, schema: "SessionRecord", response: { ...fx.sessionRecord, version: 2 } },
  { name: "save a thread", method: "PUT", path: "/sessions/ses-1", headers: IM, status: 200, schema: "SessionRecord", response: { ...fx.sessionRecord, version: 3 } },
  { name: "thread missing", method: "GET", path: "/sessions/nope", status: 404, schema: "ApiError", response: apiErr() },
  { name: "AI service", method: "GET", path: "/ai/config", status: 200, schema: "AiServiceConfig", response: fx.aiServiceConfig },
  { name: "thread events", method: "GET", path: "/events?topics=sessions", status: 200, stream: "sse", schema: "FeedEvent", response: [{ ...fx.feedEvent, id: "30", topic: "sessions", type: "session.updated", subject: { kind: "session", id: "ses-1" } }, { ...fx.feedEvent, id: "31", topic: "sessions", type: "frag.done", subject: { kind: "session", id: "ses-1" } }] },
];
function apiErr() { return fx.apiError; }
runContractSuite("frag", calls, ["GET /health", "GET /sessions", "POST /sessions", "PUT /sessions/{id}", "GET /ai/config", "GET /events"]);
