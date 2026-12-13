// T8a: packages/frag, Frag as one in-process package (products/frag/START.md "How Frag fits the apps", SPEC.md "Hosts").
// The Host API (hostApi.ts), the mountable panel (FragPanel.tsx), the prompt builder, subjects and packs, and the engine core.
// Nothing here needs Electron or Node at import time: a host's main process passes its modules into createEngine.
// A host's main-process bundle imports "./engine" directly (no React, no import.meta.glob).
export { checkHost, FRAG_PACKAGE_VERSION, HOST_API_OPTIONAL, HOST_API_REQUIRED, HOST_API_VERSION } from "./hostApi";
export type { AskFn, HostApi, HostCapture, HostContext, HotkeyDef, PanelHost, PanelParts, Rect, ToolbarButtonDef, ViewingArea } from "./hostApi";
export { AI_OFF_MESSAGE, CLAUDE_TIMEOUT_MS, createEngine, PROMPT_CAP } from "./engine";
export type { Answer, AskRequest, Engine, EngineDeps, EngineStatus } from "./engine";
export { buildPrompt, HISTORY_START, SHARED_RULES } from "./prompt";
export type { HistoryLine } from "./prompt";
export { DEFAULT_SUBJECT_ID, getSubject, SUBJECTS } from "./subjects";
export type { Subject } from "./subjects";
export { loadPacks, parsePack } from "./packs";
export type { Pack } from "./packs";
export { bundledPacks } from "./bundledPacks";
export { FragPanel } from "./FragPanel";
export type { FragPanelProps } from "./FragPanel";
export { FragMark } from "./FragMark";
