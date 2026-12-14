// SPDX-License-Identifier: AGPL-3.0-only
// The web entry (web.html): the same shell with the web platform stub. `pnpm build:web` builds it to dist-web/.
import { web } from "../platform/web";
import { start } from "../start";

start(web, "web");
