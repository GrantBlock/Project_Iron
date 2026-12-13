// SPDX-License-Identifier: AGPL-3.0-only
// The desktop entry (index.html): inside Electron the preload bridge window.distill is there and the desktop
// platform is used; in a plain browser (dev server, e2e) the web stub.
import { desktop, hasDesktopBridge } from "./platform/desktop";
import { web } from "./platform/web";
import { start } from "./start";

if (hasDesktopBridge()) start(desktop, "desktop");
else start(web, "web");
