// T7: the checks every shortcut target passes before it is saved or opened ("path checks (A)"). Pure and synchronous:
// whether a path exists is the opener's check (opener.ts). Rules (A, Grant may change them):
//   web     http: or https: with a host, no user name or password.
//   vnc     host or host:port (letters, digits, ".", "-", "_"; port 1-65535).
//   folder, claude-code, app   an absolute path of the platform, without "..", "~", %VAR% / $VAR, NUL or control
//           characters (never expanded). Never a network or device path: UNC (\\server\share or //server/share), \\?\
//           and \\.\ are refused outright (review round 1: touching one, even a stat, can send this PC's Windows
//           credentials (NTLM) to that server).
//   app     Windows .exe or .lnk; macOS a .app; Linux any absolute path. Never arguments.
import type { ShortcutType } from "../shortcut";

export type TargetPlatform = "win32" | "linux" | "darwin";
export type TargetCheck = { ok: true; target: string } | { ok: false; reason: string };

const no = (reason: string): TargetCheck => ({ ok: false, reason });

function checkWeb(t: string): TargetCheck {
  if (!/^https?:\/\//i.test(t)) return no("Only http:// and https:// addresses can be opened in the viewing area.");
  let u: URL;
  try {
    u = new URL(t);
  } catch {
    return no("This is not a complete http:// or https:// address.");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return no("Only http:// and https:// addresses can be opened in the viewing area.");
  if (!u.hostname) return no("The http:// address has no host.");
  if (u.username || u.password) return no("The http:// address may not hold a user name or password.");
  return { ok: true, target: t };
}

function checkVnc(t: string): TargetCheck {
  const m = /^([A-Za-z0-9._-]+)(?::(\d{1,5}))?$/.exec(t);
  if (!m) return no("A VNC target is a host or host:port, without a scheme, path or spaces.");
  if (m[2] !== undefined) {
    const port = Number(m[2]);
    if (!(port >= 1 && port <= 65535)) return no("The VNC port must be between 1 and 65535.");
  }
  return { ok: true, target: t };
}

/** A UNC, \\?\ or \\.\ path (either slash), on any platform: never opened or even looked at. */
export function isNetworkPath(t: string): boolean {
  return /^[\\/]{2}/.test(t);
}

function checkPath(type: ShortcutType, t: string, platform: TargetPlatform): TargetCheck {
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(t)) return no("The path holds a control character.");
  const win = platform === "win32";
  if (isNetworkPath(t)) return no("Network and device paths (\\\\server\\share, \\\\?\\, \\\\.\\) are not allowed: use a folder or file on this PC.");
  const absolute = win ? /^[A-Za-z]:[\\/]/.test(t) : t.startsWith("/");
  if (!absolute) return no(win ? "Use an absolute path, such as C:\\Users\\you\\Project." : "Use an absolute path, starting with /.");
  const parts = t.split(win ? /[\\/]/ : /\//);
  if (parts.some((p) => p === "..")) return no('The path may not hold a ".." part.');
  if (parts.some((p) => p.startsWith("~"))) return no('The path may not use "~": write the full path.');
  if (/%[^%\\/]+%/.test(t) || /\$[A-Za-z_{(]/.test(t)) return no("The path may not use environment variables such as %USERPROFILE% or $HOME: write the full path.");
  if (type === "app") {
    if (win) {
      if (!/\.(exe|lnk)$/i.test(t)) return no("An app on Windows is an .exe or .lnk file, without arguments.");
    } else if (platform === "darwin" && !/\.app\/?$/i.test(t)) return no("An app on macOS is a .app.");
  }
  return { ok: true, target: t };
}

export function checkTarget(type: ShortcutType, target: string, platform: TargetPlatform): TargetCheck {
  const t = typeof target === "string" ? target.trim() : "";
  if (!t) return no("The target is empty: use an absolute path or an http:// address.");
  switch (type) {
    case "web":
      return checkWeb(t);
    case "vnc":
      return checkVnc(t);
    case "folder":
    case "claude-code":
    case "app":
      return checkPath(type, t, platform);
    default:
      return no("The shortcut type is not one Shatter knows.");
  }
}

/** A URL the web view (and the will-attach-webview check in main) accepts: http or https, no credentials. */
export const isWebUrl = (url: unknown): boolean => typeof url === "string" && checkWeb(url.trim()).ok;
