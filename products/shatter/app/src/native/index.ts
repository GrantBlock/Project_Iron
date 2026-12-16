// Entry of the main-process bundle (`pnpm build:electron` -> dist-electron/native.cjs), loaded by electron/main.cjs.
// Nothing here imports Electron or Node modules: main.cjs passes them in.
export { registerBridge } from "./ipc";
export { EVENT_CHANNELS } from "./bridge";
export { APP_NAME, devServerUrl, distFile, sameOrigin } from "./shell";
export { createSettings } from "./settings";
export { createRuntime, saveLocationOf } from "./runtime";
export { createTray, WINDOW_ICON_FILE } from "./tray";
export { createVpnService } from "./vpn";
export { createCollideService } from "./collide/service";
export { createCollideTabFiles } from "./collide/files";
export { createClipboardService } from "./clipboard/service";
export { createClipboardReader, createForegroundWatcher, createPrivacyCheck } from "./adapters/clipboard";
export { createHandoffService } from "./handoff/service";
export { openShortcut } from "./shortcuts/opener";
export { isWebUrl } from "./shortcuts/paths";
export { confirmText, createTrustStore } from "./shortcuts/trust";
export { createVncBridge } from "./vnc/bridge";
export { createVncService } from "./vnc/service";
export { connectWs } from "./vnc/ws";
export { createVncHelper } from "./helper";
export { createVncServerAdapter, probe, ultravncArgs, ULTRAVNC_BIN } from "./helper/adapter";
export { createCredentialStore } from "./adapters/credentials";
export { createPortsService, readScanEnv } from "./ports/service";
export { localChatAdapter, logChatAdapter } from "./helper/chat";
export { createBuildsService } from "./builds/service";
export { createFragEngine, createFragMain, registerFragIpc, FRAG_CHANNELS, windowsSpawnPlan } from "../frag/main";
export { createFragSettings } from "../frag/settings";
