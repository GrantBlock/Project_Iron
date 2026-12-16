// SPDX-License-Identifier: AGPL-3.0-only
// Entry of the main-process bundle (`pnpm build:electron` -> dist-electron/native.cjs), loaded by electron/main.cjs.
// Nothing here imports Electron or Node modules: main.cjs passes them in.
export { forwardClipChanges, forwardHostApps, forwardItemChanged, forwardNetting, forwardPins, registerBridge, sendConflictRequest, sendRequestsChanged } from "./ipc";
export { createPinsMain } from "./pins";
export { createPickerHost } from "./picker";
export { httpHostApps } from "../picker/hostApps";
export { pickerWindowOptions, pickerUrl } from "./shell";
export { createClipboardMain } from "./clipboard";
export { agentAddress, createAgentClient, DEFAULT_AGENT_URL } from "./agentClient";
export { DEMO_FLAG, createDemoControl, demoEnabled, demoStartUrl, joltDemoOf, userDataName } from "./demo";
export { APP_NAME, SCHEME, agentUrlFromEnv, devServerUrl, distFile, sameOrigin, fakesEnabled, testHookEnabled } from "./shell";
export { createSettings } from "./settings";
export { createAgentRoute, createSettingsMain, startAgentUrl } from "./settingsMain";
export { createTray, WINDOW_ICON_FILE } from "./tray";
export { createHttpApi } from "../explorer/api";
export { createExplorerStore } from "./explorerStore";
export { createFilesBridge } from "./files";
export { createConflictAsker, createResolveConflict } from "./conflict";
export { createHttpLocalApi } from "../explorer/local";
export { createKeyfileLog } from "./keyfileLog";
export { DEMO_CONTROL_ARG } from "./bridge";
