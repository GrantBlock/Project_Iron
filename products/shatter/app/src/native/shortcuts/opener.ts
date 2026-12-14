// T7: the openers, one per shortcut type. web → the viewing area, vnc → T8's embedded viewer, folder / app /
// claude-code → outside the app through Electron's shell.openPath (deps.openPath), once, after the path checks
// (paths.ts) and a check that the folder or file exists. Never throws; never passes a URL, a shell or arguments on.
import type { Shortcut } from "../shortcut";
import { checkTarget, isNetworkPath, type TargetPlatform } from "./paths";

export type OpenResult = { ok: true; opensIn: "viewing-area"; url: string } | { ok: true; opensIn: "vnc-embedded"; target: string } | { ok: true; opensIn: "external"; path: string } | { ok: false; error: string };

export interface OpenerDeps {
  platform: TargetPlatform;
  /** null = does not exist. */
  stat(path: string): Promise<{ isDirectory: boolean; isFile: boolean } | null>;
  /** shell.openPath: "" = opened, else the error text. */
  openPath(path: string): Promise<string>;
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function openShortcut(shortcut: Shortcut, deps: OpenerDeps): Promise<OpenResult> {
  try {
    const checked = checkTarget(shortcut.type, shortcut.target, deps.platform);
    if (!checked.ok) return { ok: false, error: `Shatter did not open ${shortcut.label}: ${checked.reason}` };
    const target = checked.target;
    if (shortcut.type === "web") return { ok: true, opensIn: "viewing-area", url: target };
    if (shortcut.type === "vnc") return { ok: true, opensIn: "vnc-embedded", target };
    // checkTarget refuses these already; kept here so no future rule change can reach a network path with stat.
    if (isNetworkPath(target)) return { ok: false, error: "Network and device paths are not allowed: use a folder or file on this PC." };
    const st = await deps.stat(target);
    if (!st) return { ok: false, error: `${target} was not found. Check the shortcut's target.` };
    const bundle = shortcut.type === "app" && deps.platform === "darwin" && /\.app\/?$/i.test(target);
    if (shortcut.type === "app") {
      if (bundle ? !st.isDirectory : !st.isFile) return { ok: false, error: `${target} is not a file Shatter can start.` };
    } else if (!st.isDirectory) return { ok: false, error: `${target} is not a folder.` };
    const err = await deps.openPath(target);
    if (err) return { ok: false, error: `Shatter could not open ${target} (${err}).` };
    return { ok: true, opensIn: "external", path: target };
  } catch (e) {
    return { ok: false, error: `Shatter could not open ${shortcut.label} (${msg(e)}).` };
  }
}
