// Recorded replies (Demo mode): what the chat answers while ANTHROPIC_API_KEY is missing or the
// placeholder. No network and no model: the message is matched to an intent ("wider", "hide",
// "steel", "alternative", ...) and the intent gives the reply and its edit operations, the same
// operations Claude returns as tool calls. Safe in the browser and on the server.
import { formatMm } from "../design";
import { MAX_PROMPT_LENGTH } from "../mesh/errors";
import { type ChatClient } from "../host";
import { validateChatRequest } from "./validate";
import { ChatClientError, type ChatDesignContext, type ChatOperation, type ChatRequest, type ChatResult, type ChatSendOptions } from "./types";

/** How long a recorded reply takes (the prototype's 700 ms), so the busy state shows. */
export const RECORDED_REPLY_MS = 700;

/** Change used when a size request has no number (A: 10 %). */
const DEFAULT_STEP = 0.1;

const MATERIALS: ReadonlyArray<{ test: RegExp; name: string }> = [
  { test: /\bstainless\b/i, name: "Stainless steel" },
  { test: /\bcast iron\b/i, name: "Cast iron" },
  { test: /\balumin(?:um|ium)\b/i, name: "Aluminum" },
  { test: /\bsteel\b/i, name: "Steel" },
  { test: /\bbrass\b/i, name: "Brass" },
  { test: /\bcopper\b/i, name: "Copper" },
  { test: /\btitanium\b/i, name: "Titanium" },
  { test: /\b(?:plastic|abs|nylon|hdpe)\b/i, name: "Plastic" },
  { test: /\b(?:wood|wooden|oak|timber|plywood)\b/i, name: "Wood" },
];

type Axis = 0 | 1 | 2 | "all";
const SIZE_WORDS: ReadonlyArray<{ test: RegExp; axis: Axis; sign: 1 | -1; word: string }> = [
  { test: /\bwider\b/i, axis: 1, sign: 1, word: "wider" },
  { test: /\bnarrower\b/i, axis: 1, sign: -1, word: "narrower" },
  { test: /\blonger\b/i, axis: 0, sign: 1, word: "longer" },
  { test: /\bshorter\b/i, axis: 0, sign: -1, word: "shorter" },
  { test: /\b(?:taller|higher)\b/i, axis: 2, sign: 1, word: "taller" },
  { test: /\blower\b/i, axis: 2, sign: -1, word: "lower" },
  { test: /\b(?:bigger|larger)\b/i, axis: "all", sign: 1, word: "bigger" },
  { test: /\bsmaller\b/i, axis: "all", sign: -1, word: "smaller" },
];

/** The part `text` names (whole words, plural or singular), else the selected one, else null. */
function partIn(text: string, design: ChatDesignContext): string | null {
  const lower = ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  const named = design.parts.find((p) => {
    const n = p.name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const singular = n.replace(/s$/, "");
    return lower.includes(` ${n} `) || lower.includes(` ${singular} `);
  });
  return named?.name ?? null;
}

/** "200 mm", "0.2 m", "20 cm" in mm, or "15 %" as a fraction; null when there is no amount. */
function amountIn(text: string): { mm: number } | { fraction: number } | null {
  const m = /(\d+(?:[.,]\d+)*)\s*(mm|millimet(?:er|re)s?|cm|m|met(?:er|re)s?|%|percent)(?![a-z])/i.exec(text);
  if (!m) return null;
  const n = Number(m[1].replace(/,(?=\d{3}\b)/g, "").replace(",", "."));
  if (!Number.isFinite(n) || n <= 0) return null;
  const unit = m[2].toLowerCase();
  if (unit === "%" || unit === "percent") return { fraction: n / 100 };
  if (unit === "cm") return { mm: n * 10 };
  if (unit === "m" || unit.startsWith("met")) return { mm: n * 1000 };
  return { mm: n };
}

const lc = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

function sizeEdit(text: string, design: ChatDesignContext, part: string | null): { op: ChatOperation; say: string } | null {
  const word = SIZE_WORDS.find((w) => w.test.test(text));
  if (!word) return null;
  const target = part ? design.parts.find((p) => p.name === part) : undefined;
  const from = target ? target.size : design.size;
  const amount = amountIn(text);
  const axes = word.axis === "all" ? [0, 1, 2] : [word.axis];
  const size = [...from] as [number, number, number];
  for (const i of axes) {
    const delta = amount && "mm" in amount ? amount.mm : from[i] * (amount && "fraction" in amount ? amount.fraction : DEFAULT_STEP);
    size[i] = Math.max(1, Math.round(from[i] + word.sign * delta));
  }
  const by = amount && "mm" in amount ? `${formatMm(amount.mm)} mm ` : amount ? `${Math.round(amount.fraction * 100)} % ` : "";
  const what = part ? `the ${lc(part)}` : "the model";
  return {
    op: part ? { type: "transform", part, scale_xyz_mm: size } : { type: "transform", scale_xyz_mm: size },
    say: `I made ${what} ${by}${word.word}.`,
  };
}

/** The recorded reply for `request` (pure; no delay). */
export function recordedReply(request: ChatRequest): ChatResult {
  const { text, design } = request;
  const named = partIn(text, design);
  const part = named ?? design.selected;
  const operations: ChatOperation[] = [];
  const said: string[] = [];

  // Visibility: "hide the guard rails", "show the gearbox".
  const vis = /\b(hide|remove|unhide|show)\b/i.exec(text);
  if (vis) {
    const shown = /^(unhide|show)$/i.test(vis[1]);
    if (!part) {
      return { reply: "", operations: [{ type: "ask_user", question: `Which part should I ${shown ? "show" : "hide"}? Pick one in the Parts tab or name it.` }] };
    }
    operations.push({ type: "set_visibility", part, shown });
    said.push(`I ${shown ? "showed" : "hid"} the ${lc(part)}.`);
  }

  // Material: "make an alternative in stainless steel".
  const material = MATERIALS.find((m) => m.test.test(text));
  if (material) {
    operations.push(part ? { type: "set_material", part, material: material.name } : { type: "set_material", material: material.name });
    said.push(`I set ${part ? `the ${lc(part)}` : "every part"} to ${lc(material.name)}.`);
  }

  // Size: "make it 200 mm wider", "make the gearbox 10% smaller".
  const size = sizeEdit(text, design, named ?? (vis ? null : design.selected));
  if (size) {
    operations.push(size.op);
    said.push(size.say);
  }

  if (operations.length) return { reply: said.join(" "), operations };

  const prompt = text.slice(0, MAX_PROMPT_LENGTH);
  // A new mesh from text: "generate a work table", "create a new model of ...".
  if (/\b(generate|create|new (?:mesh|model)|from scratch)\b/i.test(text)) {
    return { reply: "I am generating a new mesh from your description.", operations: [{ type: "generate_mesh", prompt }] };
  }
  // A new mesh from the current version: "make an alternative", "refine it".
  if (/\b(alternative|variant|refine|another version|new version)\b/i.test(text)) {
    return { reply: `I am making an alternative mesh from ${design.version}.`, operations: [{ type: "refine_mesh", version: design.version, prompt }] };
  }
  return {
    reply: "In Demo mode I answer with recorded replies.",
    operations: [
      {
        type: "ask_user",
        question: "What should I change? I can make the model or a part wider, longer, taller or smaller, change a material, hide or show a part, or make an alternative mesh.",
      },
    ],
  };
}

export interface RecordedChatClientOptions {
  /** Reply delay in ms (default 700, the prototype's). */
  delayMs?: number;
}

/** The chat client of Demo mode: recorded replies, no network, no key. */
export class RecordedChatClient implements ChatClient {
  readonly name = "recorded";
  readonly demo = true;
  readonly #delayMs: number;

  constructor({ delayMs = RECORDED_REPLY_MS }: RecordedChatClientOptions = {}) {
    this.#delayMs = Math.max(0, delayMs);
  }

  async send(request: ChatRequest, { signal }: ChatSendOptions = {}): Promise<ChatResult> {
    const checked = validateChatRequest(request);
    await wait(this.#delayMs, signal);
    return recordedReply(checked);
  }
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new ChatClientError("Chat request was canceled", "network"));
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new ChatClientError("Chat request was canceled", "network"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
