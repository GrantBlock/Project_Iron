// SPDX-License-Identifier: AGPL-3.0-only
// window.__distill.state() (T1, version 1; reference/HOOK.md): a read-only view of the shell for tests and the
// reference harness. Every call returns a fresh plain object, so changing it changes nothing in the app.
import type { AuraGround, Theme } from "./prefs";
import type { SyncSnapshot } from "../sync/types";
import type { SettingsState } from "../settings/controller";

export type ColumnState = "expanded" | "collapsed";

export interface DistillState {
  version: 1;
  platform: "desktop" | "web";
  theme: Theme;
  aura: AuraGround;
  accent: string;
  columns: { left: ColumnState; right: ColumnState };
  /** T5: the open tabs in tab order. */
  tabs: TabState[];
  activeTab: string | null;
  /** T5: ISO 8601 UTC of the last successful save of any note this session; null before the first. */
  lastSavedAt: string | null;
  libraries: LibraryState[];
  /** No Shared library or no host configured => "no-host". */
  syncState: SyncState;
  /** T4: the left sidebar; keys are `<libraryId>:<path>`, a library root `<libraryId>:`, groups `group:local|shared`. */
  sidebar: SidebarState;
  /** T6: counts over the reachable libraries (src/index/appIndex.ts), counts only. */
  index: IndexState;
  /** T8: the main process's sync snapshot; without a `sync` bridge member `{ state: syncState, queued: 0, conflicts: [] }`. */
  sync: SyncSnapshot;
  /** T7: the Search panel and the index (src/search/service.ts), counts and the typed text only. */
  search: SearchState;
  /** T14: the saved settings without `version` and without any secret (src/settings/controller.ts). */
  settings: SettingsState;
  /** T14: the bad-file notice of the settings load, until it is dismissed. */
  settingsNotice: string | null;
  /** T14: the status bar's items joined by " · " (src/shell/statusBar.ts). */
  statusBar: string;
  /** T9: which integration backends answer, and how many clip cards the Clipboard section lists (src/integrations/controller.ts). */
  integrations: IntegrationsState;
  /**
   * T10: which AI service the page would send to ("legacy" = a bridge with no `ai` member, the old shell), whether the active note's
   * request is running, and how many AI notes the active note has (src/ai/controller.ts).
   */
  ai: AiState;
  /** T12: the ink canvas (src/ink/controller.ts): open, tool, colour, counts of the open drawing, saved, its library-relative path. */
  ink: InkState;
  /** T13: the layout class (`layoutFor(window.innerWidth)` in the web build; always "desktop" in the desktop build, A). */
  layout: "phone" | "tablet" | "desktop";
  /** T13: how the web build got its session, and the touch layout's pane and AI sheet (desktop build: page, no token, A). */
  web: WebState;
  /** T16: the recorder and the active note's transcription (src/audio/controller.ts). */
  audio: AudioStateHook;
}

export interface AudioStateHook { available: boolean; recording: boolean; seconds: number; job: string | null; transcribe: boolean }

export interface WebState { mode: "mount" | "frame" | "page"; token: boolean; host: string | null; bridge?: string[]; pane: "libraries" | "notes" | "editor" | null; sheet: boolean }

export interface InkState { open: boolean; tool: string; color: string; elements: number; selected: number; saved: boolean; path: string | null }

export interface AiState { mode: "core" | "claude" | "none" | "legacy"; busy: boolean; entries: number }

export interface IntegrationsState { agent: boolean; host: boolean; clips: number }

export interface SearchState {
  query: string;
  filters: { scope: "all" | "local" | "shared"; library: string | null; folder: string | null; tag: string | null; updatedFrom: string | null; updatedTo: string | null };
  results: number;
  indexedNotes: number;
  lastBuildMs: number | null;
  source: "cache" | "files" | null;
}

export interface IndexState { notes: number; links: number; unresolved: number; tags: Record<string, number> }

export interface SidebarState { selected: string | null; expanded: string[]; recent: string[]; pinned: string[] }

/** T8: `conflict: true` only while the tab's note has an open sync conflict. */
export interface TabState { id: string; path: string | null; title: string; dirty: boolean; view: "live" | "source"; conflict?: true }
export type SyncState = "no-host" | "online" | "offline";
export interface LibraryState {
  id: string;
  name: string;
  scope: "local" | "shared";
  isObsidianVault: boolean;
  reachable: boolean;
  /**
   * T14 round 2 (must-fix 2): a Shared library's host status, so a probe that answers late shows up ("offline" until then, then
   * "online"). Only when a host is configured: absent for Local libraries and for "no-host", which keeps T3's shape (A, ISSUES 64).
   */
  status?: "online" | "offline" | "unauthorized";
}

/** The slate accent (SPEC O17, ISSUES 5); the same value as --distill-accent in shell.css. */
export const ACCENT = "#5C7474";

let current: DistillState | null = null;
type TabsSource = () => Pick<DistillState, "tabs" | "activeTab" | "lastSavedAt">;
let tabsSource: TabsSource | null = null;

const copy = (s: DistillState): DistillState => ({
  ...s,
  columns: { ...s.columns },
  tabs: s.tabs.map((t) => ({ ...t })),
  libraries: s.libraries.map((l) => ({ ...l })),
  sidebar: { selected: s.sidebar.selected, expanded: [...s.sidebar.expanded], recent: [...s.sidebar.recent], pinned: [...s.sidebar.pinned] },
  index: { notes: s.index.notes, links: s.index.links, unresolved: s.index.unresolved, tags: { ...s.index.tags } },
  sync: { state: s.sync.state, queued: s.sync.queued, conflicts: s.sync.conflicts.map((c) => ({ ...c })) },
  search: { ...s.search, filters: { ...s.search.filters } },
  settings: JSON.parse(JSON.stringify(s.settings)) as SettingsState,
  integrations: { agent: s.integrations.agent, host: s.integrations.host, clips: s.integrations.clips },
  ai: { mode: s.ai.mode, busy: s.ai.busy, entries: s.ai.entries },
  ink: { ...s.ink },
  audio: { ...s.audio },
  web: { ...s.web, ...(s.web.bridge ? { bridge: [...s.web.bridge] } : {}) },
});
let audioSource: (() => AudioStateHook) | null = null;
/** T16: read live (a recording's state shows before React re-renders). */
export function setAudioSource(fn: () => AudioStateHook): () => void {
  audioSource = fn;
  return () => {
    if (audioSource === fn) audioSource = null;
  };
}
let inkSource: (() => InkState) | null = null;
/** T12: read live (a stroke's count shows before React re-renders). */
export function setInkSource(fn: () => InkState): () => void {
  inkSource = fn;
  return () => {
    if (inkSource === fn) inkSource = null;
  };
}
let aiSource: (() => AiState) | null = null;
/** T10: read live (a status answer or a finished request shows before React re-renders). */
export function setAiSource(fn: () => AiState): () => void {
  aiSource = fn;
  return () => {
    if (aiSource === fn) aiSource = null;
  };
}
let integrationsSource: (() => IntegrationsState) | null = null;
/** T9: read live (a status answer shows before React re-renders). */
export function setIntegrationsSource(fn: () => IntegrationsState): () => void {
  integrationsSource = fn;
  return () => {
    if (integrationsSource === fn) integrationsSource = null;
  };
}
/** T14: the settings, the notice and the status bar line are read live too (a save's result shows before React re-renders). */
type ShellSource = () => Pick<DistillState, "settings" | "settingsNotice" | "statusBar">;
let shellSource: ShellSource | null = null;
export function setShellSource(fn: ShellSource): () => void {
  shellSource = fn;
  return () => {
    if (shellSource === fn) shellSource = null;
  };
}
let searchSource: (() => SearchState) | null = null;
/** T7: the search state is read live (a keystroke's query and count show before React re-renders). */
export function setSearchSource(fn: () => SearchState): () => void {
  searchSource = fn;
  return () => {
    if (searchSource === fn) searchSource = null;
  };
}
let indexSource: (() => IndexState) | null = null;
/** T6: the index's counts are read live (a fresh object each call). */
export function setIndexSource(fn: () => IndexState): () => void {
  indexSource = fn;
  return () => {
    if (indexSource === fn) indexSource = null;
  };
}
let sidebarSource: (() => SidebarState) | null = null;
/** T4: the sidebar's state is read live too, so a click's `selected` shows before React re-renders. */
export function setSidebarSource(fn: () => SidebarState): () => void {
  sidebarSource = fn;
  return () => {
    if (sidebarSource === fn) sidebarSource = null;
  };
}

/** T5: the editor's tabs are read live from the workspace, so a keystroke's `dirty` shows before React re-renders. */
export function setTabsSource(fn: TabsSource): () => void {
  tabsSource = fn;
  return () => {
    if (tabsSource === fn) tabsSource = null;
  };
}

/** The shell reports its state here on every render. */
export function report(s: DistillState): void {
  current = copy(s);
}

export function snapshot(): DistillState | null {
  if (!current) return null;
  const live = tabsSource ? tabsSource() : null;
  const withTabs = live ? { ...current, tabs: live.tabs, activeTab: live.activeTab, lastSavedAt: live.lastSavedAt } : current;
  const withSidebar = sidebarSource ? { ...withTabs, sidebar: sidebarSource() } : withTabs;
  const withIndex = indexSource ? { ...withSidebar, index: indexSource() } : withSidebar;
  const withSearch = searchSource ? { ...withIndex, search: searchSource() } : withIndex;
  const withShell = shellSource ? { ...withSearch, ...shellSource() } : withSearch;
  const withIntegrations = integrationsSource ? { ...withShell, integrations: integrationsSource() } : withShell;
  const withAi = aiSource ? { ...withIntegrations, ai: aiSource() } : withIntegrations;
  const withInk = inkSource ? { ...withAi, ink: inkSource() } : withAi;
  return copy(audioSource ? { ...withInk, audio: audioSource() } : withInk);
}

/** Put the hook on window: one own key, `state`, nothing that writes. */
export function installHook(target: Window = window): void {
  const hook = Object.freeze({ state: () => snapshot() });
  Object.defineProperty(target, "__distill", { value: hook, writable: false, configurable: false, enumerable: false });
}
