// SPDX-License-Identifier: AGPL-3.0-only
// Entry of the main-process bundle (`pnpm build:electron` -> dist-electron/native.cjs), loaded by electron/main.cjs.
// Nothing here imports Electron or Node modules: main.cjs passes them in.
export { registerBridge } from "./ipc";
export { APP_NAME, SCHEME, devServerUrl, distFile, sameOrigin, testHookEnabled } from "./shell";
export { createSettings } from "./settings";
export { createTray, WINDOW_ICON_FILE } from "./tray";
