// Server-only: the shell's chat client. It comes from the package's selectChatClient: recorded
// replies while ANTHROPIC_API_KEY is missing or the placeholder (Demo mode, no network), Claude
// with a real key. The key stays in this process; only the demo flag reaches the browser.
import "server-only";
import { selectChatClient, type ChatClient } from "@iron/designer/server";

// One client per server process, kept on globalThis so dev reloads share it.
const CLIENT = Symbol.for("iron.designer.app.chatClient");
type Holder = { [CLIENT]?: ChatClient };

/** DESIGNER_FAKE_CHAT_DELAY_MS (a whole number of ms), else the recorded replies' 700 ms. */
function recordedDelay(env: Record<string, string | undefined>): number | undefined {
  const raw = env.DESIGNER_FAKE_CHAT_DELAY_MS?.trim();
  return raw && /^\d{1,6}$/.test(raw) ? Number(raw) : undefined;
}

export function chatClient(): ChatClient {
  const holder = globalThis as Holder;
  holder[CLIENT] ??= selectChatClient(process.env, { recorded: { delayMs: recordedDelay(process.env) } });
  return holder[CLIENT];
}

/** Drops the client so the next call reads the environment again (tests). */
export function resetChatClient(): void {
  delete (globalThis as Holder)[CLIENT];
}
