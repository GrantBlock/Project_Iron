// SPDX-License-Identifier: Apache-2.0
// @netting/jolt-client: the client kit host apps use to reach Jolt through the Netting Agent (README.md has the contract).
export { createJoltClient, agentBase, toBase64, DEFAULT_PORT, DEFAULT_RETRIES, DEFAULT_BACKOFF_MS } from "./client";
export type { Grant, JoltClient, JoltClientOptions, ListQuery, PickArgs, PutArgs, SaveArgs, SubscribeFilters, SubscribeOptions } from "./client";
export { JoltBadRequest, JoltError, JoltForbidden, JoltNotFound, JoltProtocolError, JoltUnauthorized, JoltUnavailable } from "./errors";
export {
  ClipSchema,
  ItemSchema,
  JoltEventSchema,
  PickRequestSchema,
  PickResultSchema,
  PinnedClipSchema,
  SourceAppSchema,
  type Clip,
  type Item,
  type JoltEvent,
  type PickRequest,
  type PickResult,
  type PickSource,
  type PinnedClip,
  type Scope,
  type SourceApp,
} from "./schemas";
