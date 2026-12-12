// T10: the saved chat (D25, D26): a Claude Code session or an Agent Chat chat on a node of the mesh, kept per session
// on the host (`<slug>/saved-chats.json`). Shared by the host storage, main's helper request and the renderer: no Node
// or Electron imports.
//
// chatRef (A): a saved chat can arrive from another PC (the host stores it, every PC reads it), so the Shatter helper is
// only ever handed one of these shapes, compared as typed (no trimming, no case or URL normalisation):
//   - claude-code: exactly `https://claude.ai/code/<id>` or `https://claude.ai/chat/<id>`;
//   - agent-chat: a plain chat id;
//   <id> = A-Z a-z 0-9 _ - (claude-code 4..128, agent-chat 1..128), never starting with "-" (A: not an option).
import { z } from "zod";

export const CHAT_KINDS = ["claude-code", "agent-chat"] as const;
export type ChatKind = (typeof CHAT_KINDS)[number];
export const CHAT_KIND_LABEL: Record<ChatKind, string> = { "claude-code": "Claude Code", "agent-chat": "Agent Chat" };

export const MAX_CHAT_LABEL = 120;
export const MAX_CHAT_REF = 2048;

const CLAUDE_URL = /^https:\/\/claude\.ai\/(?:code|chat)\/[A-Za-z0-9_][A-Za-z0-9_-]{3,127}$/;
const AGENT_ID = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,127}$/;
/** A node: a mesh name or address (the T9 rule: letters, digits, "." and "-"). */
const NODE = /^[A-Za-z0-9.-]{1,253}$/;

/** T10 review (Planner): a saved chat's node is a mesh node only, never loopback (127.0.0.0/8, 0.0.0.0, localhost,
 *  *.localhost; "::1" fails NODE already). This PC itself is reached by its mesh name or address like any node. */
export function isLoopbackNode(node: string): boolean {
  const n = String(node).trim().toLowerCase().replace(/\.$/, "");
  return n === "localhost" || n.endsWith(".localhost") || n === "0.0.0.0" || n === "::1" || /^127(\.\d{1,3}){3}$/.test(n);
}

/** Why a node is refused for a saved chat on this PC (loopback, or this PC's own computer name), else null. */
export function chatNodeProblem(node: string, localNames: readonly string[] = []): string | null {
  const n = String(node).trim().toLowerCase();
  if (isLoopbackNode(n) || localNames.some((x) => x && x.toLowerCase() === n)) return `${node} is this PC by a name the mesh does not use. A saved chat reaches only a node of your tailnet by its mesh name or address (this PC too).`;
  return null;
}

export type ChatRefResult = { ok: true; chatRef: string } | { ok: false; error: string };

/** Whether `value` is a chat reference this kind allows (see the header). Never throws. */
export function parseChatRef(kind: ChatKind, value: string): ChatRefResult {
  if (typeof value !== "string" || !value) return { ok: false, error: "Type the chat reference." };
  if (value.length > MAX_CHAT_REF) return { ok: false, error: `The chat reference is longer than ${MAX_CHAT_REF} characters.` };
  if (kind === "claude-code") {
    return CLAUDE_URL.test(value) ? { ok: true, chatRef: value } : { ok: false, error: "The chat reference of a Claude Code chat is its session link, exactly https://claude.ai/code/<id> or https://claude.ai/chat/<id>." };
  }
  if (kind === "agent-chat") {
    return AGENT_ID.test(value) ? { ok: true, chatRef: value } : { ok: false, error: "The chat reference of an Agent Chat chat is its chat id: letters, digits, _ and - only (up to 128)." };
  }
  return { ok: false, error: "The chat reference has no known chat type." };
}

export const SavedChatSchema = z
  .object({
    id: z
      .string()
      .min(1)
      .max(64)
      .refine((s) => !/[/\\]/.test(s), "the id holds / or \\"),
    label: z.string().trim().min(1, "the name is empty").max(MAX_CHAT_LABEL, `the name is longer than ${MAX_CHAT_LABEL} characters`),
    kind: z.enum(CHAT_KINDS),
    node: z
      .string()
      .regex(NODE, "the node may hold letters, digits, '.' and '-' only")
      .refine((n) => !isLoopbackNode(n), "the node is a loopback address: use the node's mesh name or address"),
    port: z.number().int().min(1).max(65535),
    chatRef: z.string().min(1).max(MAX_CHAT_REF),
    pinned: z.boolean(),
    createdAt: z.iso.datetime(),
  })
  .strict()
  .superRefine((c, ctx) => {
    const r = parseChatRef(c.kind, c.chatRef);
    if (!r.ok) ctx.addIssue({ code: "custom", path: ["chatRef"], message: r.error });
  });
export type SavedChat = z.infer<typeof SavedChatSchema>;

export const SavedChatsSchema = z.array(SavedChatSchema);

/** The list order of the left panel: pinned first, then newest createdAt first. */
export function sortChats<T extends Pick<SavedChat, "pinned" | "createdAt">>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => Number(b.pinned) - Number(a.pinned) || Date.parse(b.createdAt) - Date.parse(a.createdAt));
}
