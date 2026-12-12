// T10: where the window's saved chats and the helper request come from (the pattern of sessions.ts / ports.ts).
//   - desktop app: window.shatter.chats (saved-chats.json on the host; main reads the chat by id and asks the helper);
//   - browser build: localStorage "shatter.savedChats" = { [sessionId]: SavedChat[] } (A); no helper (R9: the VNC
//     desktop opens), except in a dev build with ?fake or ?fakeVpn=1, where the test-only helper door
//     (savedChatsFake.ts, window.__shatterFake.chatHelper) stands in for it.
import type { ShatterBridge } from "../native/bridge";
import { createChatOpener, type ChatOpenResult, type ChatWindowAdapter } from "../native/helper/chat";
import { parseChatRef, SavedChatSchema, SavedChatsSchema, type ChatKind, type SavedChat } from "../native/savedChat";
import { validateNodePort, validNode } from "../native/ports/parse";
import { findNode, type TailnetNode } from "../native/ports/scanner";
import { check } from "../native/session";
import { NOT_A_NODE } from "./ports";

export interface ChatsBackend {
  readonly kind: "desktop" | "browser";
  list(sessionId: string): Promise<SavedChat[]>;
  save(sessionId: string, list: SavedChat[]): Promise<SavedChat[]>;
  /** The helper request (never rejects for a missing or failing helper: the result says so). */
  showChat(sessionId: string, chat: SavedChat): Promise<ChatOpenResult>;
  /** Called on the backend the shell keeps (the dev fake installs its test door then). */
  activate?(): void;
  close(): void;
}

export const SAVED_CHATS_KEY = "shatter.savedChats";

type Store = Pick<Storage, "getItem" | "setItem">;
const local = (): Store | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

/** Everything kept in the browser; each entry zod-checked (chatRef included), a bad one dropped (A). */
export function readStoredChats(raw: string | null): Record<string, SavedChat[]> {
  const out = Object.create(null) as Record<string, SavedChat[]>;
  if (!raw) return out;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return out;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [sid, list] of Object.entries(value as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    const ok: SavedChat[] = [];
    for (const v of list) {
      const r = SavedChatSchema.safeParse(v);
      if (r.success && !ok.some((c) => c.id === r.data.id)) ok.push(r.data);
    }
    out[sid] = ok;
  }
  return out;
}

export function browserChats(helper: () => ChatWindowAdapter | null, store: Store | null = local()): ChatsBackend {
  const read = () => {
    try {
      return readStoredChats(store?.getItem(SAVED_CHATS_KEY) ?? null);
    } catch {
      return readStoredChats(null);
    }
  };
  return {
    kind: "browser",
    list: async (sid) => read()[sid] ?? [],
    async save(sid, list) {
      const checked = check(SavedChatsSchema, list, "The saved chats");
      if (new Set(checked.map((c) => c.id)).size !== checked.length) throw new Error("Two saved chats have the same id.");
      const all = read();
      all[sid] = checked;
      try {
        store?.setItem(SAVED_CHATS_KEY, JSON.stringify(all));
      } catch {
        /* storage full or blocked: the list still works until the tab closes */
      }
      return checked;
    },
    showChat: (_sid, chat) => createChatOpener({ adapter: helper() }).open(chat),
    close: () => undefined,
  };
}

export function desktopChats(api: ShatterBridge["chats"]): ChatsBackend {
  return {
    kind: "desktop",
    list: (sid) => api.list(sid),
    save: (sid, list) => api.save(sid, list),
    showChat: (sid, chat) => api.showChat(sid, chat.id),
    close: () => undefined,
  };
}

/** The test-only helper door is wanted: dev build, not Electron, ?fake or ?fakeVpn=1. */
export const wantsFakeChats = (search: string, dev: boolean, bridge: unknown) => {
  if (!dev || bridge) return false;
  const q = new URLSearchParams(search);
  return q.has("fake") || q.get("fakeVpn") === "1";
};

export async function loadChatsBackend(search: string, bridge: Partial<ShatterBridge> | undefined): Promise<ChatsBackend> {
  if (bridge?.chats) return desktopChats(bridge.chats);
  if (bridge?.sessions) {
    // An older preload without chats: nothing to keep them in.
    return { kind: "desktop", list: async () => [], save: async () => Promise.reject(new Error("This version of Shatter cannot save chats. Restart Shatter.")), showChat: (_s, chat) => createChatOpener({ adapter: null }).open(chat), close: () => undefined };
  }
  if (import.meta.env.DEV && wantsFakeChats(search, true, bridge)) {
    const { createFakeChatHelper } = await import("./savedChatsFake");
    const fake = createFakeChatHelper(window);
    const b = browserChats(fake.adapter);
    return { ...b, activate: fake.install, close: fake.close };
  }
  return browserChats(() => null);
}

const LOOPBACK = new Set(["127.0.0.1", "localhost"]);
export const isLoopback = (node: string) => LOOPBACK.has(node.toLowerCase());

export interface ChatInput {
  name: string;
  kind: ChatKind;
  nodePort: string;
  chatRef: string;
}
export type CheckedChat = { ok: true; label: string; kind: ChatKind; node: string; port: number; chatRef: string } | { ok: false; error: string };

/** The Save chat dialog's check: a name, a node of the mesh (desktop: or this PC's loopback) with a port (a bare node
 *  takes `defaultPort`), and a chat reference its type allows. */
export function checkChatInput(input: ChatInput, o: { nodes: readonly TailnetNode[]; allowLoopback: boolean; defaultPort: number }): CheckedChat {
  const label = input.name.trim();
  if (!label) return { ok: false, error: "Type a name for the chat." };
  if (label.length > 120) return { ok: false, error: "The name is longer than 120 characters." };
  const t = input.nodePort.trim();
  let node: string;
  let port: number;
  if (t && !t.includes(":") && validNode(t)) {
    node = t;
    port = o.defaultPort;
  } else {
    const r = validateNodePort(t);
    if (!r.ok) return { ok: false, error: r.error };
    node = r.node;
    port = r.port;
  }
  const mesh = findNode(o.nodes, node);
  if (mesh) node = mesh.name;
  else if (!(o.allowLoopback && isLoopback(node))) return { ok: false, error: NOT_A_NODE(node) };
  const ref = parseChatRef(input.kind, input.chatRef);
  if (!ref.ok) return { ok: false, error: ref.error };
  return { ok: true, label, kind: input.kind, node, port, chatRef: ref.chatRef };
}

/** A new chat's id (no "/" or "\\"). */
export function newChatId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  return c?.randomUUID ? c.randomUUID() : `chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
