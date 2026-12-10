// The repository is public: no committed file may hold anything that looks like a real Meshy or
// Anthropic key. Scans every file git tracks (the whole repository), plus the Designer's files
// not yet committed, so a key is caught before the commit. Obvious test fakes are allowed.
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const appDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

/** Meshy keys start "msy_", Anthropic keys "sk-ant-"; 20+ key characters after that. */
const KEY_PATTERNS = [/msy_[A-Za-z0-9_-]{20,}/g, /sk-ant-[A-Za-z0-9_-]{20,}/g];
/** A match containing one of these words is an obvious fake for tests or docs. */
const FAKE_WORDS = /test|fake|dummy|example|placeholder|not[_-]?real/i;

/** Matches in `text` that look like real keys. */
function realLookingKeys(text: string): string[] {
  return KEY_PATTERNS.flatMap((pattern) => [...text.matchAll(pattern)].map((m) => m[0])).filter((key) => !FAKE_WORDS.test(key));
}

function trackedFiles(): { root: string; files: string[] } {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: appDir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const root = git("rev-parse", "--show-toplevel").trim();
  // Tracked files, and untracked ones that are not ignored (about to be committed).
  const listed = git("ls-files", "-z", "--cached", "--others", "--exclude-standard", "--full-name", ":/").split("\0").filter(Boolean);
  return { root, files: [...new Set(listed)] };
}

describe("committed files", () => {
  it("the detector finds a real-looking key and allows obvious fakes", () => {
    // Built at run time so this file holds no real-looking key itself.
    const looksReal = ["msy", "_", "A1b2C3d4E5f6G7h8I9j0K1l2"].join("");
    const looksRealAnthropic = ["sk-ant", "-api03-", "Zx9Yw8Vu7Ts6Rq5Po4Nm3Lk2"].join("");
    expect(realLookingKeys(`MESHY_API_KEY=${looksReal}`)).toEqual([looksReal]);
    expect(realLookingKeys(`key: "${looksRealAnthropic}"`)).toEqual([looksRealAnthropic]);
    expect(realLookingKeys("msy_test_fake_key_0123456789abcdefghij sk-ant-test-not-real-0123456789abcdef")).toEqual([]);
    expect(realLookingKeys("MESHY_API_KEY=[Meshy API key] msy_abc123")).toEqual([]);
  });

  it("hold no real-looking Meshy or Anthropic key", () => {
    const { root, files } = trackedFiles();
    expect(files.length).toBeGreaterThan(100);
    const found: string[] = [];
    for (const file of files) {
      const full = path.join(root, file);
      let size: number;
      try {
        size = statSync(full).size;
      } catch {
        continue; // deleted in the working tree
      }
      if (size > 20 * 1024 * 1024) continue;
      const keys = realLookingKeys(readFileSync(full).toString("latin1"));
      // Report the file and a short prefix only, never the whole match.
      found.push(...keys.map((key) => `${file}: ${key.slice(0, 8)}…`));
    }
    expect(found).toEqual([]);
  });

  it("include no .env file other than .env.example", () => {
    const { files } = trackedFiles();
    expect(files.filter((f) => /(^|\/)\.env(\.|$)/.test(f) && !f.endsWith(".env.example"))).toEqual([]);
  });
});
