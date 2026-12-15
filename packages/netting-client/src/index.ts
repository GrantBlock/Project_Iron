// SPDX-License-Identifier: Apache-2.0
// @netting/client: the client every Netting app uses (SPEC 3.1). fetch and storage are injected; DOM-free.
export { createClient, type Client, type ClientOptions, type FetchLike, type RequestOptions, type Signal } from "./client";
export { createMemoryStorage, type MemoryStorage, type Storage } from "./storage";
export { ConflictError, NettingError, type ErrorCode } from "./errors";
export { backoffDelay, BACKOFF_BASE_MS, BACKOFF_CAP_MS } from "./backoff";
export { createSseParser, type Events, type StreamState, type SubscribeOptions } from "./events";
export { createVoiceTestClient, type VoiceTestClient, type VoiceTestClientOptions, type VoiceTransport } from "./voiceTestClient";
