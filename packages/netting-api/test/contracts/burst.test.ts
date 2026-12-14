// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
import { runContractSuite, type Call } from "./helpers";
import * as fx from "../fixtures";
const IK = { "Idempotency-Key": "idem-synthetic-0001" };
const IM = { "If-Match": "3" };

// Burst "Now": /api/v1/*, /events?topics=runs,devices, /run-agents. Run and schedule bodies are Burst's own (BURST SPEC),
// so only Netting models are checked here: devices, ports and the feed.
const calls: Call[] = [
  { name: "devices", method: "GET", path: "/devices", status: 200, schema: "Page(Device)", response: { items: [fx.device], nextCursor: null } },
  { name: "device reports", method: "GET", path: "/nodes/dev-1/reports?from=2026-12-07T00:00:00.000Z&to=2026-12-14T00:00:00.000Z", status: 200, schema: "Page(DeviceReport)", response: { items: [fx.deviceReport], nextCursor: null } },
  { name: "one node", method: "GET", path: "/nodes/dev-1", status: 200, schema: "Device", response: fx.device },
  { name: "revoked token", method: "GET", path: "/nodes", status: 401, schema: "ApiError", response: { code: "unauthorized", message: "Token revoked." } },
  { name: "missing scope", method: "GET", path: "/schedules", status: 403, schema: "ApiError", response: { code: "forbidden", message: "Scope schedules needed." } },
  { name: "run events feed", method: "GET", path: "/events?topics=runs,devices", status: 200, stream: "sse", schema: "FeedEvent", response: [{ ...fx.feedEvent, id: "40", topic: "runs", type: "run.updated", subject: { kind: "run", id: "run-1" } }, { ...fx.feedEvent, id: "41", topic: "devices", type: "device.status", subject: { kind: "device", id: "dev-1" } }] },
  { name: "hook posts a run event", method: "POST", path: "/run-events", headers: IK, status: 202, schema: "FeedEvent", response: { ...fx.feedEvent, id: "42", topic: "runs", type: "run.updated", subject: { kind: "run", id: "run-1" } } },
];
runContractSuite("burst", calls, ["GET /devices", "GET /nodes/{id}/reports", "GET /schedules", "POST /run-events", "GET /events"]);
