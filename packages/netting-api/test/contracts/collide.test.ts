// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
import { runContractSuite, type Call } from "./helpers";
import * as fx from "../fixtures";
const IK = { "Idempotency-Key": "idem-synthetic-0001" };
const IM = { "If-Match": "3" };

// Collide "Now": Recent and Save -> /agent/jolt/*; AI -> /ai/run through the Agent.
const calls: Call[] = [
  { name: "recent files", method: "GET", path: "/agent/jolt/list?scope=shared", status: 200, schema: "Page(Item)", response: { items: [{ ...fx.item, format: "jolt", ownerApp: "collide", name: "markup.jolt" }], nextCursor: null } },
  { name: "save a markup", method: "POST", path: "/agent/jolt/save", request: { path: "/Shared/markup.jolt" }, status: 200, schema: "Item", response: { ...fx.item, format: "jolt", ownerApp: "collide", name: "markup.jolt" } },
  { name: "put a markup in Shared", method: "POST", path: "/agent/jolt/put", status: 201, schema: "Item", response: { ...fx.item, format: "jolt", ownerApp: "collide" } },
  { name: "name clash on save", method: "POST", path: "/agent/jolt/save", status: 409, schema: "ApiError", response: { code: "name_exists", message: "A file with that name exists." } },
  { name: "conflict resolve", method: "POST", path: "/agent/jolt/resolve-conflict", status: 200, schema: "Item", response: { ...fx.item, version: 5 } },
  { name: "AI service of the user", method: "GET", path: "/ai/config", status: 200, schema: "AiServiceConfig", response: fx.aiServiceConfig },
  { name: "AI not configured", method: "PUT", path: "/ai/config", headers: IM, status: 400, schema: "ApiError", response: { code: "validation", message: "model is required." } },
  { name: "agent status", method: "GET", path: "/agent/status", status: 200, schema: "Health", response: fx.health },
];
runContractSuite("collide", calls, ["GET /agent/jolt/list", "POST /agent/jolt/save", "GET /ai/config"]);
