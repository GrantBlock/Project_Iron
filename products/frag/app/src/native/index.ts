// Entry of the main-process bundle (`pnpm build:electron` -> dist-electron/native.cjs), loaded by electron/main.cjs.
// Nothing here imports Electron or Node modules: main.cjs passes them in.
export { registerBridge } from "./ipc";
export { APP_NAME, devServerUrl, distFile, sameOrigin } from "./shell";
export { createSettings } from "./settings";
export { createTray, WINDOW_ICON_FILE } from "./tray";
export { overlayOptions, takeSnapshot } from "./snap";
export { AI_OFF_MESSAGE, createEngine, windowsSpawnPlan } from "./engine";
export { createThreads } from "./threads";
export { createViewCapture } from "./view";
export { createHostSync } from "./hostSync";
export { pruneCaptures, scheduleRetention } from "./retention";
