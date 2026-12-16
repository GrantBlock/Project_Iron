// S1: the Headscale server address (D17). Settings → This computer → Headscale server; Connect passes it to the
// Tailscale client as `up --login-server <url>` (adapters/tailscale.ts). Shared by main (settings.ts, the adapter, which
// checks the value again before it is passed) and the renderer (the Settings field). No Node or Electron imports.
// The value is checked as typed and returned as typed (trimmed only): no rewriting, so what Grant sees is what is passed.

export const HEADSCALE_HINT = "Leave empty to use the Tailscale client's current server.";
/** (A) Longest address accepted. */
export const HEADSCALE_MAX_LENGTH = 2048;
/** (A) http:// only for these hosts (local tests); everything else must be https://. */
const HTTP_HOSTS = ["localhost", "127.0.0.1"];

export type HeadscaleCheck = { ok: true; value: string } | { ok: false; error: string };

const no = (error: string): HeadscaleCheck => ({ ok: false, error });

/** "" (or only whitespace) = not set. Otherwise an https:// URL with a host (http:// only for localhost / 127.0.0.1),
 *  no user name or password, no ? or #, no spaces or control characters, not a flag, at most 2048 characters. */
export function checkHeadscaleUrl(input: string): HeadscaleCheck {
  const value = typeof input === "string" ? input.trim() : "";
  if (typeof input !== "string") return no("The Headscale server must be a web address such as https://[headscale-url].");
  if (value === "") return { ok: true, value: "" };
  if (value.length > HEADSCALE_MAX_LENGTH) return no(`The Headscale server address is too long (more than ${HEADSCALE_MAX_LENGTH} characters).`);
  if (value.startsWith("-")) return no("The Headscale server must be a web address starting with https://, not an option.");
  // eslint-disable-next-line no-control-regex
  if (/[\s\u0000-\u001f\u007f-\u009f]/.test(value)) return no("The Headscale server address cannot contain spaces, tabs or line breaks.");
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(value)?.[1]?.toLowerCase();
  if (!scheme) return no("The Headscale server must start with https://, for example https://[headscale-url].");
  if (scheme !== "https" && scheme !== "http") return no("The Headscale server must be an https:// address.");
  if (!value.slice(scheme.length + 1).startsWith("//")) return no("The Headscale server must start with https://, for example https://[headscale-url].");
  if (value.includes("?") || value.includes("#")) return no("The Headscale server address cannot have a ? or # part. Use only the server's address.");
  const rest = value.slice(scheme.length + 3);
  const authority = rest.split("/", 1)[0] ?? "";
  if (authority.includes("@")) return no("The Headscale server address cannot contain a user name or password.");
  if (rest.includes("\\")) return no("The Headscale server address cannot contain a backslash.");
  const m = /^(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9.-]+)(?::(\d{1,5}))?$/.exec(authority);
  if (!m || !m[1]) return no("The Headscale server address needs a server name, for example https://[headscale-url].");
  if (m[2] !== undefined && (Number(m[2]) < 1 || Number(m[2]) > 65535)) return no("The Headscale server port must be a whole number from 1 to 65535.");
  if (scheme === "http" && !HTTP_HOSTS.includes(m[1].toLowerCase())) return no("The Headscale server must be an https:// address (http:// only for localhost).");
  try {
    new URL(value);
  } catch {
    return no("The Headscale server is not a valid web address.");
  }
  return { ok: true, value };
}
