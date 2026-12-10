/**
 * The Designer's UI state and its reducer: current version, open tab, selected and hidden parts,
 * view tools and the chat thread. Pure functions, so they are tested without React.
 */
import { detailsFor, nextAlternativeName, type Design, type DesignVersion } from "./design";
import type { DesignerDisplay, DesignerState, DesignerTab, DesignerView } from "./test-hook";

export interface DesignerUiState {
  design: Design;
  /** Id of the current version. */
  versionId: string;
  tab: DesignerTab;
  /** Name of the selected part, or null. Kept across versions. */
  selected: string | null;
  /** Names of hidden parts. Kept across versions. */
  hidden: string[];
  /** The pressed standard-view button. */
  view: DesignerView | null;
  display: DesignerDisplay;
  /**
   * Camera angles in degrees: the viewer reports them from its camera (D04); a standard view sets
   * its target at once (what is reported without WebGL).
   */
  camera: { yaw: number; pitch: number };
  /** A reply is pending. */
  busy: boolean;
}

/** Camera angles of the standard views (HOOK.md): yaw, pitch in degrees. */
export const VIEW_ANGLES: Record<DesignerView, { yaw: number; pitch: number }> = {
  iso: { yaw: -35, pitch: 24 },
  front: { yaw: 0, pitch: 0 },
  top: { yaw: 0, pitch: 90 },
  right: { yaw: -90, pitch: 0 },
};

export type DesignerAction =
  | { type: "tab"; tab: DesignerTab }
  | { type: "version"; id: string }
  | { type: "select"; name: string }
  /** A click in the 3D view: a part (selects it, or clears it when already selected) or empty space (null, clears). */
  | { type: "pick"; name: string | null }
  /** The viewer's camera moved (rounded degrees); `orbited` (drag, arrow keys) un-presses the view button. */
  | { type: "camera"; yaw: number; pitch: number; orbited: boolean }
  | { type: "toggleHidden"; name: string }
  | { type: "view"; view: DesignerView }
  | { type: "display"; display: DesignerDisplay }
  | { type: "send"; text: string }
  | { type: "reply" };

export function initialUiState(design: Design): DesignerUiState {
  return {
    design,
    versionId: design.versions[0]?.id ?? "",
    tab: "chat",
    selected: null,
    hidden: [],
    view: "iso",
    display: "shaded",
    camera: { ...VIEW_ANGLES.iso },
    busy: false,
  };
}

/** The current version (the first one if the id is unknown); undefined for a design with none. */
export function currentVersion(s: DesignerUiState): DesignVersion | undefined {
  return s.design.versions.find((v) => v.id === s.versionId) ?? s.design.versions[0];
}

/** True when `send` would be accepted: some text and no reply pending. */
export function canSend(s: DesignerUiState, text: string): boolean {
  return !s.busy && text.trim().length > 0;
}

/**
 * The recorded reply in Demo mode (the prototype's): a new alternative made from the current
 * version, same geometry. D07 replaces it with the host's chat client (Claude or recorded replies).
 */
function demoReply(s: DesignerUiState): DesignerUiState {
  const from = currentVersion(s);
  if (!from) return { ...s, busy: false };
  const name = nextAlternativeName(s.design.versions.length);
  const version: DesignVersion = { ...from, id: `v${s.design.versions.length + 1}`, name, note: `From ${from.name}` };
  return {
    ...s,
    busy: false,
    design: {
      ...s.design,
      versions: [...s.design.versions, version],
      messages: [
        ...s.design.messages,
        { role: "assistant", text: `I added ${name} from ${from.name}. In Demo mode the geometry does not change.` },
      ],
    },
  };
}

export function designerReducer(s: DesignerUiState, a: DesignerAction): DesignerUiState {
  switch (a.type) {
    case "tab":
      return s.tab === a.tab ? s : { ...s, tab: a.tab };
    case "version":
      return s.design.versions.some((v) => v.id === a.id) ? { ...s, versionId: a.id } : s;
    case "select": {
      const version = currentVersion(s);
      if (!version?.parts.some((p) => p.name === a.name)) return s;
      return { ...s, selected: s.selected === a.name ? null : a.name };
    }
    case "pick":
      if (a.name === null) return s.selected === null ? s : { ...s, selected: null };
      return designerReducer(s, { type: "select", name: a.name });
    case "camera": {
      const view = a.orbited ? null : s.view;
      if (s.camera.yaw === a.yaw && s.camera.pitch === a.pitch && s.view === view) return s;
      return { ...s, view, camera: { yaw: a.yaw, pitch: a.pitch } };
    }
    case "toggleHidden": {
      if (s.hidden.includes(a.name)) return { ...s, hidden: s.hidden.filter((n) => n !== a.name) };
      return { ...s, hidden: [...s.hidden, a.name], selected: s.selected === a.name ? null : s.selected };
    }
    case "view":
      return { ...s, view: a.view, camera: { ...VIEW_ANGLES[a.view] } };
    case "display":
      return { ...s, display: a.display };
    case "send": {
      if (!canSend(s, a.text)) return s;
      return {
        ...s,
        tab: "chat",
        busy: true,
        design: { ...s.design, messages: [...s.design.messages, { role: "user", text: a.text.trim() }] },
      };
    }
    case "reply":
      return s.busy ? demoReply(s) : s;
  }
}

/** What `window.__designer.state()` reports for `s` (HOOK.md). */
export function hookState(
  s: DesignerUiState,
  layout: { phone: boolean; canvas: { width: number; height: number } | null },
): DesignerState {
  const version = currentVersion(s);
  const parts = version?.parts ?? [];
  return {
    version: version?.name ?? "",
    versions: s.design.versions.map((v) => v.name),
    parts: parts.map((p) => ({ name: p.name, bodies: p.bodies, shown: !s.hidden.includes(p.name) })),
    selected: s.selected,
    hidden: parts.filter((p) => s.hidden.includes(p.name)).map((p) => p.name),
    view: s.view,
    display: s.display,
    camera: { ...s.camera },
    tab: s.tab,
    details: version ? detailsFor(version, s.selected) : { title: "", rows: {} },
    messages: s.design.messages.map((m) => ({ role: m.role, text: m.text })),
    busy: s.busy,
    phone: layout.phone,
    canvas: layout.canvas,
  };
}
