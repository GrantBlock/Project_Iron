// SPDX-License-Identifier: AGPL-3.0-only
// Shared-store paths (SPEC 6, TEST-CONTRACT NT06 "Paths"): relative, "/"-separated, never escaping the user root.

/** Returns the path if it is safe, else undefined. `allowRoot` accepts "" (the user's root, for listing). */
export function checkPath(p: unknown, allowRoot = false): string | undefined {
  if (typeof p !== "string") return undefined;
  if (p === "") return allowRoot ? "" : undefined;
  if (p.length > 4096) return undefined;
  if (p.startsWith("/") || p.includes("\\") || p.includes("\u0000") || /^[A-Za-z]:/.test(p)) return undefined;
  // Percent-encoded forms that survived one decode are refused, not decoded again.
  if (/%(2e|2f|5c|00)/i.test(p)) return undefined;
  for (const seg of p.split("/")) {
    if (seg === "" || seg === "." || seg === "..") return undefined;
    if (/[\u0000-\u001f]/.test(seg)) return undefined;
  }
  return p;
}

export const parentOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
export const nameOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);
/** Every ancestor folder of `p`, outermost first ("a/b/c.txt" -> ["a", "a/b"]). */
export function ancestors(p: string): string[] {
  const segs = p.split("/");
  const out: string[] = [];
  for (let i = 1; i < segs.length; i++) out.push(segs.slice(0, i).join("/"));
  return out;
}

const MIME: Record<string, string> = {
  txt: "text/plain", md: "text/markdown", json: "application/json", jolt: "application/vnd.netting.jolt+json",
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", svg: "image/svg+xml",
  csv: "text/csv", html: "text/html", stl: "model/stl", step: "model/step",
};
export function mimeOf(name: string, kind: "file" | "folder"): string {
  if (kind === "folder") return "inode/directory";
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";
  return MIME[ext] ?? "application/octet-stream";
}
