// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
import { runContractSuite, type Call } from "./helpers";
import * as fx from "../fixtures";
const IK = { "Idempotency-Key": "idem-synthetic-0001" };
const IM = { "If-Match": "3" };

// Netting desktop app "Now": the same contract, with admin scope in the hub.
const calls: Call[] = [
  { name: "users", method: "GET", path: "/users", status: 200, schema: "Page(User)", response: { items: [{ ...fx.user, role: "admin" }], nextCursor: null } },
  { name: "add a user", method: "POST", path: "/users", headers: IK, request: { name: "[user-2]", role: "member" }, status: 201, schema: "User", response: fx.user },
  { name: "change a user", method: "PATCH", path: "/users/usr-1", headers: IM, status: 200, schema: "User", response: { ...fx.user, quotaBytes: 5_368_709_120 } },
  { name: "devices", method: "GET", path: "/devices", status: 200, schema: "Page(Device)", response: { items: [fx.device], nextCursor: null } },
  { name: "revoke a device", method: "DELETE", path: "/devices/dev-1", status: 200, schema: "Device", response: { ...fx.device, online: false, revokedAt: fx.ISO } },
  { name: "member calls admin", method: "GET", path: "/admin/services", status: 403, schema: "ApiError", response: { code: "forbidden", message: "Scope admin needed." } },
  { name: "node roots", method: "GET", path: "/nodes/dev-1/roots", status: 200, schema: "Page(AuthorizedRoot)", response: { items: [fx.authorizedRoot], nextCursor: null } },
  { name: "set roots", method: "PUT", path: "/nodes/dev-1/roots", headers: IM, status: 200, schema: "Page(AuthorizedRoot)", response: { items: [fx.authorizedRoot], nextCursor: null } },
  { name: "AI config", method: "GET", path: "/ai/config", status: 200, schema: "AiServiceConfig", response: fx.aiServiceConfig },
  { name: "remote sessions", method: "GET", path: "/remote/sessions", status: 200, schema: "Page(RemoteSession)", response: { items: [fx.remoteSession], nextCursor: null } },
  { name: "hub feed", method: "GET", path: "/events?topics=devices,remote", status: 200, stream: "sse", schema: "FeedEvent", response: [{ ...fx.feedEvent, id: "60", topic: "remote", type: "remote.session.updated", subject: { kind: "remote-session", id: "rem-1" } }] },
];
runContractSuite("desktop", calls, ["GET /users", "POST /users", "GET /devices", "DELETE /devices/{id}", "GET /admin/services", "GET /nodes/{id}/roots", "PUT /nodes/{id}/roots", "GET /remote/sessions", "GET /events"]);
