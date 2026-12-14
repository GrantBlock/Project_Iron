// SPDX-License-Identifier: AGPL-3.0-only
// GitHub links Burst may open (B07, ISSUES row 10): only this public repository's issues, pull requests and branch
// trees. One pure validator, shared by the page (src/data/detail.ts) and the Electron main process (electron/main.cjs,
// through dist-electron/native.cjs), so the page never shows a link the main process would refuse to open.

export const REPO_OWNER = "grantblock";
export const REPO_NAME = "project_iron";
export const REPO_URL = `https://github.com/${REPO_OWNER}/${REPO_NAME}`;

const BRANCH_CHARS = /^[A-Za-z0-9._/-]+$/;

/** A branch name safe to put in a tree URL: only [A-Za-z0-9._/-], no empty, "." or ".." segment. */
export function isSafeBranch(branch: string): boolean {
  if (!BRANCH_CHARS.test(branch)) return false;
  return branch.split("/").every((seg) => seg !== "" && seg !== "." && seg !== "..");
}

const ITEM_PATH = new RegExp(`^/${REPO_OWNER}/${REPO_NAME}/(issues|pull)/\\d+$`);
const TREE_PREFIX = `/${REPO_OWNER}/${REPO_NAME}/tree/`;

/**
 * True only for https://github.com/grantblock/project_iron/(issues|pull)/<digits> or .../tree/<safe branch>: https,
 * host exactly github.com (no port), no username or password, no query or fragment. The raw text must already be the
 * parsed URL's href, so nothing a browser would normalize (`..`, `%2e`, backslashes, case) slips through.
 */
export function isRepoGithubUrl(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.href !== raw) return false;
  if (u.protocol !== "https:" || u.host !== "github.com" || u.port !== "" || u.username !== "" || u.password !== "") return false;
  if (u.search !== "" || u.hash !== "") return false;
  if (ITEM_PATH.test(u.pathname)) return true;
  return u.pathname.startsWith(TREE_PREFIX) && isSafeBranch(u.pathname.slice(TREE_PREFIX.length));
}

/** The tree URL of a branch of this repository, or null when the branch name is not safe. */
export function branchUrl(branch: string): string | null {
  if (!isSafeBranch(branch)) return null;
  const href = `${REPO_URL}/tree/${branch}`;
  return isRepoGithubUrl(href) ? href : null;
}

export interface ShellLike {
  openExternal(url: string): Promise<void>;
}

/**
 * Electron's window-open and navigation guards for links (shell passed in, not imported). `openWindow` is the
 * setWindowOpenHandler body: it opens a valid repository link in the system browser and always denies the window.
 * `navigate` is for will-navigate on a URL outside the app: it opens a valid link externally; the caller always
 * prevents the in-app navigation.
 */
export function externalLinks(shell: ShellLike) {
  const open = (url: string): boolean => {
    if (!isRepoGithubUrl(url)) return false;
    shell.openExternal(url).catch(() => undefined);
    return true;
  };
  return {
    open,
    openWindow: ({ url }: { url: string }): { action: "deny" } => {
      open(url);
      return { action: "deny" };
    },
  };
}

export interface NavEvent {
  preventDefault(): void;
}

/**
 * B13: will-navigate and will-redirect guards (main.cjs wires both). Anything `isAppUrl` rejects (malformed and empty
 * URLs included) is prevented. will-navigate also opens a valid repository link in the system browser; will-redirect
 * never opens anything externally (a redirect is not a click).
 */
export function navigationGuards(shell: ShellLike, isAppUrl: (url: string) => boolean) {
  const links = externalLinks(shell);
  const own = (url: unknown): boolean => {
    if (typeof url !== "string" || url === "") return false;
    try {
      return isAppUrl(url);
    } catch {
      return false;
    }
  };
  return {
    openWindow: links.openWindow,
    willNavigate(event: NavEvent, url: string): void {
      if (own(url)) return;
      event.preventDefault();
      links.open(url);
    },
    willRedirect(event: NavEvent, url: string): void {
      if (own(url)) return;
      event.preventDefault();
    },
  };
}
