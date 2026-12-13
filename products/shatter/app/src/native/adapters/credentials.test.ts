// @vitest-environment node
// T8 acceptance (Lydia, written before the code): VNC passwords only in Windows Credential Manager, never in Shatter files.
//
// What the app must provide, module `src/native/adapters/credentials.ts`:
//   createCredentialStore(deps: {
//     platform: NodeJS.Platform;
//     exec(cmd: string, args: string[], input?: string): Promise<{ stdout: string; code: number }>;
//     fakeFile?: string;      // tests only (env SHATTER_FAKE_CREDENTIALS in the wiring, honoured only under SHATTER_E2E=1 (A))
//   }): CredentialStore       // { get(target): Promise<string | null>; set(target, secret): Promise<void>; delete(target): Promise<void> }
//   - win32 without fakeFile: Credential Manager through PowerShell (A: `powershell.exe`, no shell, the secret goes in on
//     stdin (`input`) and is never an argument; the target name is an argument). get: the secret = stdout (no trailing
//     newline) when code is 0, else null. Checked on Windows by hand (TESTER-NOTES).
//   - other platforms without fakeFile: get → null, set → rejects with a message that says Credential Manager / Windows,
//     delete → resolves. Nothing is ever written to disk (the cloud box and macOS have no store; a file would break the rule).
//   - with fakeFile: a JSON object { [target]: secret } in that file (created on first set); get of an unknown target → null.
//     This is the test double the Electron e2e uses; the e2e checks that the secret appears in no other file.
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCredentialStore } from "./credentials";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "shatter-t8-cred-"));
  dirs.push(d);
  return d;
};

describe("credential store", () => {
  it("fakeFile: set, get, delete", async () => {
    const dir = tmp();
    const file = join(dir, "creds.json");
    const store = createCredentialStore({ platform: "linux", exec: vi.fn(), fakeFile: file });
    expect(await store.get("Shatter VNC")).toBeNull();
    await store.set("Shatter VNC", "pw-123456789012");
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ "Shatter VNC": "pw-123456789012" });
    expect(await store.get("Shatter VNC")).toBe("pw-123456789012");
    await store.delete("Shatter VNC");
    expect(await store.get("Shatter VNC")).toBeNull();
  });

  it("without a store (not Windows, no fakeFile): get is null, set is refused, nothing is written", async () => {
    const dir = tmp();
    const store = createCredentialStore({ platform: "linux", exec: vi.fn() });
    expect(await store.get("Shatter VNC")).toBeNull();
    await expect(store.set("Shatter VNC", "pw-123456789012")).rejects.toThrow(/credential manager|windows/i);
    await expect(store.delete("Shatter VNC")).resolves.toBeUndefined();
    expect(readdirSync(dir)).toEqual([]);
  });

  it("Windows: PowerShell, the secret on stdin and never in the arguments", async () => {
    const exec = vi.fn(async (...call: [string, string[], string?]) => ({ stdout: String(call.length && ""), code: 0 }));
    const store = createCredentialStore({ platform: "win32", exec });
    await store.set("Shatter VNC", "pw-123456789012");
    const [cmd, args, input] = exec.mock.calls[0];
    expect(cmd).toMatch(/powershell/i);
    expect(JSON.stringify(args)).not.toContain("pw-123456789012");
    expect(input).toContain("pw-123456789012");
    expect(JSON.stringify(args)).toContain("Shatter VNC");

    exec.mockResolvedValueOnce({ stdout: "pw-123456789012\r\n", code: 0 });
    expect(await store.get("Shatter VNC")).toBe("pw-123456789012");
    exec.mockResolvedValueOnce({ stdout: "", code: 1 });
    expect(await store.get("Shatter VNC")).toBeNull();
  });
});
