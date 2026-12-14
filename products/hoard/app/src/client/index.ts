// The app's one Netting client (H2). Created on first use (at App mount, not at import), on the page's own origin:
// Hoard is served by Netting at https://[netting-host]/hoard/, so the API is same-origin. No token until pairing (H3),
// so no API request is made and the connection stays "unknown".
import { createClient, type Client } from "@hoard/netting-client";
import { createAppStorage } from "./idbStorage";

let client: Client | null = null;

export function getClient(): Client {
  client ??= createClient({
    baseUrl: window.location.origin,
    token: null,
    fetch: (input: string, init?: RequestInit) => window.fetch(input, init),
    storage: createAppStorage(),
  });
  return client;
}
