// SPDX-License-Identifier: AGPL-3.0-only
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createClient, createMemoryStorage } from "@netting/client";
import App from "./App";

// (A) Core URL from VITE_NETTING_URL, else the local core; the token arrives through pairing.
const baseUrl = (import.meta.env.VITE_NETTING_URL as string | undefined) ?? "http://127.0.0.1:3800";
const client = createClient({ baseUrl, token: null, fetch: (i, init) => fetch(i, init), storage: createMemoryStorage() });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App client={client} />
  </StrictMode>,
);
