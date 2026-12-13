// SPDX-License-Identifier: AGPL-3.0-only
// T9: the parse and clamp rules of the Settings fields (test/T9-CONTRACT.md section 2). Pure: used by the page (the Save
// checks), by settings.json's readSettings in the main process and by the browser build's localStorage copy.

/** Clips kept per PC: 5 to 15, default 10 (SPEC J5 / Shatter D21). */
export const HISTORY = Object.freeze({ min: 5, max: 15, default: 10 });
/** Clip size limit per PC in MB: 50 to 250, default 250 (A: editable below the D21 ceiling). */
export const SIZE_MB = Object.freeze({ min: 50, max: 250, default: 250 });
/** The Agent on this PC (A, ISSUES 2: port 3800, Draft). */
export const DEFAULT_AGENT_ADDRESS = "127.0.0.1:3800";
/** The longest process name the denylist editor takes. */
export const PROCESS_NAME_MAX = 128;

/** 1 MB = 1 048 576 bytes (A). */
export const mbToBytes = (mb: number): number => mb * 1024 * 1024;

const NUMBER = /^[+-]?\d+(\.\d+)?$/;

const clampTo = (range: { min: number; max: number; default: number }, n: number): number => {
  if (!Number.isFinite(n)) return range.default;
  return Math.min(range.max, Math.max(range.min, Math.round(n)));
};

/** A number of clips: rounded to the nearest whole clip, then 5 to 15; NaN and infinities are the default. */
export const clampHistory = (n: number): number => clampTo(HISTORY, n);
/** A size limit in MB: rounded, then 50 to 250; NaN and infinities are the default. */
export const clampSizeMb = (n: number): number => clampTo(SIZE_MB, n);

/** Typed text as a plain decimal number (trimmed; `1e2`, `0x10`, `5.`, `NaN` are not numbers here), else null. */
function parseDecimal(text: string): number | null {
  const t = text.trim();
  return NUMBER.test(t) ? Number(t) : null;
}

/** The History size field: the clamped value, or null when the text is not a number (refused, not clamped). */
export function parseHistory(text: string): number | null {
  const n = parseDecimal(text);
  return n === null ? null : clampHistory(n);
}

/** The Size limit (MB) field: the clamped value, or null when the text is not a number. */
export function parseSizeMb(text: string): number | null {
  const n = parseDecimal(text);
  return n === null ? null : clampSizeMb(n);
}

export type AgentAddress = { ok: true; host: "127.0.0.1" | "localhost"; port: number; address: string; url: string } | { ok: false; message: string };

const LOOPBACK = "The Agent runs on this PC: loopback only, 127.0.0.1 or localhost.";
const PORT_RANGE = "The port is a number, 1 to 65535.";

/**
 * The Agent address field: `<host>:<port>`, host exactly 127.0.0.1 or localhost (any case, stored lower case), port 1 to
 * 65535. Anything else (another host, a scheme, a path, a user part, spaces, a missing part) is refused with what is wrong.
 */
export function parseAgentAddress(text: string): AgentAddress {
  const t = text.trim();
  if (t === "") return { ok: false, message: "Type the Agent's address, for example 127.0.0.1:3800." };
  if (/\s/.test(t)) return { ok: false, message: "The address has no spaces: host:port, for example 127.0.0.1:3800." };
  if (t.includes("://")) return { ok: false, message: "Type the address without http://, for example 127.0.0.1:3800." };
  if (/[/?#@\\[\]]/.test(t)) return { ok: false, message: `Only host and port, for example 127.0.0.1:3800. ${LOOPBACK}` };
  const i = t.lastIndexOf(":");
  if (i < 0) return { ok: false, message: `Add the port after a colon, for example 127.0.0.1:3800. ${PORT_RANGE}` };
  const host = t.slice(0, i).toLowerCase();
  const portText = t.slice(i + 1);
  if (host === "") return { ok: false, message: `Add the host before the port: 127.0.0.1 or localhost. ${LOOPBACK}` };
  if (host !== "127.0.0.1" && host !== "localhost") return { ok: false, message: LOOPBACK };
  if (!/^\d+$/.test(portText)) return { ok: false, message: portText === "" ? `Add the port. ${PORT_RANGE}` : PORT_RANGE };
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { ok: false, message: PORT_RANGE };
  const address = `${host}:${port}`;
  return { ok: true, host, port, address, url: `http://${address}` };
}

export type ProcessName = { ok: true; name: string } | { ok: false; message: string };

/**
 * A name for the app denylist (a process name such as `tool.exe`): trimmed, 1 to 128 characters, no `/`, `\` or control
 * character, not already in `list` (compared case-insensitively). Stored as typed.
 */
export function parseProcessName(text: string, list: readonly string[]): ProcessName {
  const name = text.trim();
  if (name === "") return { ok: false, message: "Type the app's process name, for example tool.exe." };
  if (name.length > PROCESS_NAME_MAX) return { ok: false, message: `A process name has at most ${PROCESS_NAME_MAX} characters.` };
  if (/[/\\]/.test(name)) return { ok: false, message: "Type the process name only (tool.exe), not a path." };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(name)) return { ok: false, message: "A process name has no control characters." };
  const key = name.toLowerCase();
  if (list.some((n) => n.trim().toLowerCase() === key)) return { ok: false, message: `${name} is already in the list.` };
  return { ok: true, name };
}
