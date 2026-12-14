// Strict validators for the chat contract (no schema library): every operation Claude or a
// recorded reply returns, every request the browser sends and every result the server answers is
// checked here before it is used. Unknown fields are refused, numbers must be finite and in range,
// strings trimmed and bounded. Safe in the browser.
import { MAX_PROMPT_LENGTH } from "../mesh/errors";
import {
  CHAT_LIMITS,
  ChatClientError,
  type ChatDesignContext,
  type ChatErrorCode,
  type ChatHistoryMessage,
  type ChatOperation,
  type ChatOperationType,
  type ChatPartContext,
  type ChatRequest,
  type ChatResult,
  type Vec3,
} from "./types";

export const OPERATION_TYPES: readonly ChatOperationType[] = [
  "generate_mesh",
  "refine_mesh",
  "transform",
  "set_material",
  "set_visibility",
  "ask_user",
];

/** Smallest size of a transform, in mm (a part or model at least 1 mm on each axis). */
export const MIN_SIZE_MM = 1;

/** Longest ask_user question (A). */
const MAX_QUESTION = 1000;

class Invalid extends Error {}

type Obj = Record<string, unknown>;

function object(value: unknown, what: string, allowed: readonly string[]): Obj {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Invalid(`${what} must be an object`);
  const extra = Object.keys(value).filter((k) => !allowed.includes(k));
  if (extra.length) throw new Invalid(`${what} has unknown field ${JSON.stringify(extra[0].slice(0, 60))}`);
  return value as Obj;
}

function text(value: unknown, what: string, max: number, { allowEmpty = false } = {}): string {
  if (typeof value !== "string") throw new Invalid(`${what} must be a string`);
  const s = value.trim();
  if (!allowEmpty && s === "") throw new Invalid(`${what} must not be empty`);
  if (s.length > max) throw new Invalid(`${what} is longer than ${max} characters`);
  return s;
}

function bool(value: unknown, what: string): boolean {
  if (typeof value !== "boolean") throw new Invalid(`${what} must be true or false`);
  return value;
}

function number(value: unknown, what: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw new Invalid(`${what} must be a number from ${min} to ${max}`);
  }
  return value;
}

function vec3(value: unknown, what: string, min: number, max: number): Vec3 {
  if (!Array.isArray(value) || value.length !== 3) throw new Invalid(`${what} must be three numbers [x, y, z]`);
  const v = value.map((n, i) => number(n, `${what}[${i}]`, min, max));
  return [v[0], v[1], v[2]];
}

function optionalPart(o: Obj): { part?: string } {
  return o.part === undefined || o.part === null ? {} : { part: text(o.part, "part", CHAT_LIMITS.name) };
}

/** Builds one operation from a tool name and its input; throws an Invalid with the reason. */
function operation(type: unknown, input: unknown): ChatOperation {
  switch (type) {
    case "generate_mesh": {
      const o = object(input, "generate_mesh", ["prompt"]);
      return { type, prompt: text(o.prompt, "prompt", MAX_PROMPT_LENGTH) };
    }
    case "refine_mesh": {
      const o = object(input, "refine_mesh", ["version", "prompt"]);
      return { type, version: text(o.version, "version", CHAT_LIMITS.name), prompt: text(o.prompt, "prompt", MAX_PROMPT_LENGTH) };
    }
    case "transform": {
      const o = object(input, "transform", ["part", "scale_xyz_mm", "translate_mm", "rotate_deg"]);
      const op: Extract<ChatOperation, { type: "transform" }> = { type: "transform", ...optionalPart(o) };
      if (o.scale_xyz_mm !== undefined) op.scale_xyz_mm = vec3(o.scale_xyz_mm, "scale_xyz_mm", MIN_SIZE_MM, CHAT_LIMITS.mm);
      if (o.translate_mm !== undefined) op.translate_mm = vec3(o.translate_mm, "translate_mm", -CHAT_LIMITS.mm, CHAT_LIMITS.mm);
      if (o.rotate_deg !== undefined) op.rotate_deg = vec3(o.rotate_deg, "rotate_deg", -CHAT_LIMITS.deg, CHAT_LIMITS.deg);
      if (!op.scale_xyz_mm && !op.translate_mm && !op.rotate_deg) throw new Invalid("transform needs scale_xyz_mm, translate_mm or rotate_deg");
      if (op.part === undefined && (op.translate_mm || op.rotate_deg)) throw new Invalid("transform of the whole model can only scale");
      return op;
    }
    case "set_material": {
      const o = object(input, "set_material", ["part", "material"]);
      return { type, ...optionalPart(o), material: text(o.material, "material", CHAT_LIMITS.name) };
    }
    case "set_visibility": {
      const o = object(input, "set_visibility", ["part", "shown"]);
      return { type, part: text(o.part, "part", CHAT_LIMITS.name), shown: bool(o.shown, "shown") };
    }
    case "ask_user": {
      const o = object(input, "ask_user", ["question"]);
      return { type, question: text(o.question, "question", MAX_QUESTION) };
    }
    default:
      throw new Invalid(`unknown operation ${JSON.stringify(String(type)).slice(0, 60)}`);
  }
}

function fail(code: ChatErrorCode, prefix: string, caught: unknown): never {
  if (caught instanceof Invalid) throw new ChatClientError(`${prefix}: ${caught.message}`, code);
  throw caught;
}

/** One operation from a tool call (`name`, `input`); a ChatClientError `invalid_reply` if it is not valid. */
export function parseToolOperation(name: string, input: unknown): ChatOperation {
  try {
    return operation(name, input);
  } catch (caught) {
    fail("invalid_reply", "Invalid edit", caught);
  }
}

/** An operation in the wire form `{type, ...fields}`. */
export function validateOperation(value: unknown): ChatOperation {
  try {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Invalid("operation must be an object");
    const { type, ...input } = value as Obj;
    return operation(type, input);
  } catch (caught) {
    fail("invalid_reply", "Invalid edit", caught);
  }
}

/** A result as a host's route answers it; a ChatClientError `invalid_reply` if it is not valid. */
export function validateChatResult(value: unknown): ChatResult {
  try {
    const o = object(value, "result", ["reply", "operations"]);
    if (!Array.isArray(o.operations)) throw new Invalid("operations must be a list");
    if (o.operations.length > CHAT_LIMITS.operations) throw new Invalid(`more than ${CHAT_LIMITS.operations} operations`);
    const operations = o.operations.map((op) => validateOperation(op));
    const reply = text(o.reply, "reply", CHAT_LIMITS.reply, { allowEmpty: true });
    if (reply === "" && operations.length === 0) throw new Invalid("empty reply");
    return { reply, operations };
  } catch (caught) {
    fail("invalid_reply", "Invalid chat result", caught);
  }
}

const SIZE_MAX = CHAT_LIMITS.mm;

function part(value: unknown, i: number): ChatPartContext {
  const o = object(value, `parts[${i}]`, ["name", "bodies", "size", "material", "shown"]);
  return {
    name: text(o.name, "part name", CHAT_LIMITS.name),
    bodies: number(o.bodies, "bodies", 0, 100_000),
    size: vec3(o.size, "part size", 0, SIZE_MAX),
    material: text(o.material, "material", CHAT_LIMITS.name, { allowEmpty: true }),
    shown: bool(o.shown, "shown"),
  };
}

function design(value: unknown): ChatDesignContext {
  const o = object(value, "design", ["name", "version", "versions", "parts", "size", "selected"]);
  if (!Array.isArray(o.versions) || o.versions.length > CHAT_LIMITS.versions) throw new Invalid(`versions must be a list of at most ${CHAT_LIMITS.versions}`);
  if (!Array.isArray(o.parts) || o.parts.length > CHAT_LIMITS.parts) throw new Invalid(`parts must be a list of at most ${CHAT_LIMITS.parts}`);
  return {
    name: text(o.name, "design name", CHAT_LIMITS.name),
    version: text(o.version, "version", CHAT_LIMITS.name),
    versions: o.versions.map((v, i) => {
      const ov = object(v, `versions[${i}]`, ["name", "note"]);
      return { name: text(ov.name, "version name", CHAT_LIMITS.name), note: text(ov.note, "version note", CHAT_LIMITS.note, { allowEmpty: true }) };
    }),
    parts: o.parts.map(part),
    size: vec3(o.size, "size", 0, SIZE_MAX),
    selected: o.selected === null ? null : text(o.selected, "selected", CHAT_LIMITS.name),
  };
}

function history(value: unknown): ChatHistoryMessage[] {
  if (!Array.isArray(value) || value.length > CHAT_LIMITS.history) throw new Invalid(`history must be a list of at most ${CHAT_LIMITS.history}`);
  return value.map((m, i) => {
    const o = object(m, `history[${i}]`, ["role", "text"]);
    if (o.role !== "user" && o.role !== "assistant") throw new Invalid("role must be user or assistant");
    return { role: o.role, text: text(o.text, "history text", CHAT_LIMITS.historyText) };
  });
}

/** A request as the browser sends it; a ChatClientError `invalid_input` if it is not valid. */
export function validateChatRequest(value: unknown): ChatRequest {
  try {
    const o = object(value, "request", ["design", "history", "text"]);
    return { design: design(o.design), history: history(o.history), text: text(o.text, "message", CHAT_LIMITS.text) };
  } catch (caught) {
    fail("invalid_input", "Invalid chat request", caught);
  }
}
