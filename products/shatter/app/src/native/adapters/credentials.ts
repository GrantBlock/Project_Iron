// T8: secrets only in Windows Credential Manager (D18: "Shatter stores VNC passwords only in Windows Credential
// Manager"), never in Shatter's files.
//   - Windows: PowerShell (no shell, no profile) calls advapi32's CredReadW / CredWriteW / CredDeleteW (generic
//     credentials, persisted for this user on this PC). The target name is an argument; the secret goes in on stdin
//     and comes out on stdout, never as an argument. Checked by hand on Windows (TESTER-NOTES).
//   - Other platforms: no store; get is null, set is refused, delete does nothing. Nothing is written to disk.
//   - fakeFile (tests only; the wiring honours env SHATTER_FAKE_CREDENTIALS only under SHATTER_E2E=1): a JSON object
//     { [target]: secret } standing in for Credential Manager.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export interface CredentialStore {
  get(target: string): Promise<string | null>;
  set(target: string, secret: string): Promise<void>;
  delete(target: string): Promise<void>;
}

export type ExecWithInput = (cmd: string, args: string[], input?: string) => Promise<{ stdout: string; code: number }>;

export interface CredentialStoreDeps {
  platform: NodeJS.Platform;
  exec: ExecWithInput;
  fakeFile?: string;
}

export const NO_STORE = "This computer has no Windows Credential Manager, so Shatter cannot keep the VNC password here.";

const CRED_TYPES = `
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class ShatterCred {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct CREDENTIAL {
    public int Flags; public int Type; public string TargetName; public string Comment; public long LastWritten;
    public int CredentialBlobSize; public IntPtr CredentialBlob; public int Persist; public int AttributeCount;
    public IntPtr Attributes; public string TargetAlias; public string UserName;
  }
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CredReadW(string target, int type, int flags, out IntPtr cred);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CredWriteW(ref CREDENTIAL cred, int flags);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CredDeleteW(string target, int type, int flags);
  [DllImport("advapi32.dll")] static extern void CredFree(IntPtr cred);
  public static string Read(string target) {
    IntPtr p;
    if (!CredReadW(target, 1, 0, out p)) return null;
    try {
      CREDENTIAL c = (CREDENTIAL)Marshal.PtrToStructure(p, typeof(CREDENTIAL));
      byte[] b = new byte[c.CredentialBlobSize];
      Marshal.Copy(c.CredentialBlob, b, 0, c.CredentialBlobSize);
      return Encoding.Unicode.GetString(b);
    } finally { CredFree(p); }
  }
  public static bool Write(string target, string secret) {
    byte[] b = Encoding.Unicode.GetBytes(secret);
    CREDENTIAL c = new CREDENTIAL();
    c.Type = 1; c.TargetName = target; c.UserName = "Shatter"; c.Persist = 2;
    c.CredentialBlobSize = b.Length; c.CredentialBlob = Marshal.AllocHGlobal(b.Length);
    try { Marshal.Copy(b, 0, c.CredentialBlob, b.Length); return CredWriteW(ref c, 0); }
    finally { Marshal.FreeHGlobal(c.CredentialBlob); }
  }
  public static bool Delete(string target) { return CredDeleteW(target, 1, 0); }
}
'@
`;

const quote = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** The PowerShell script for one operation; the target is quoted into it, the secret never is. */
export function credentialScript(op: "get" | "set" | "delete", target: string): string {
  const t = quote(target);
  const body =
    op === "get"
      ? `$s = [ShatterCred]::Read(${t}); if ($null -eq $s) { exit 1 }; [Console]::Out.Write($s)`
      : op === "set"
        ? `$s = [Console]::In.ReadToEnd(); if (-not [ShatterCred]::Write(${t}, $s)) { exit 2 }`
        : `[void][ShatterCred]::Delete(${t})`;
  return `$ErrorActionPreference = 'Stop'\n${CRED_TYPES}\n${body}\n`;
}

const POWERSHELL = "powershell.exe";
const psArgs = (script: string) => ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script];

export function createCredentialStore(deps: CredentialStoreDeps): CredentialStore {
  if (deps.fakeFile) {
    const file = deps.fakeFile;
    const read = (): Record<string, string> => {
      try {
        return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, string>) : {};
      } catch {
        return {};
      }
    };
    const write = (o: Record<string, string>) => {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(o), { mode: 0o600 });
    };
    return {
      get: async (target) => {
        const v = read()[target];
        return typeof v === "string" ? v : null;
      },
      set: async (target, secret) => write({ ...read(), [target]: secret }),
      delete: async (target) => {
        const o = read();
        if (!(target in o)) return;
        delete o[target];
        write(o);
      },
    };
  }
  if (deps.platform !== "win32") {
    return {
      get: async () => null,
      set: async () => {
        throw new Error(NO_STORE);
      },
      delete: async () => undefined,
    };
  }
  return {
    async get(target) {
      const r = await deps.exec(POWERSHELL, psArgs(credentialScript("get", target)));
      if (r.code !== 0) return null;
      const v = r.stdout.replace(/\r?\n$/, "");
      return v || null;
    },
    async set(target, secret) {
      const r = await deps.exec(POWERSHELL, psArgs(credentialScript("set", target)), secret);
      if (r.code !== 0) throw new Error("Windows Credential Manager did not store the VNC password. Check that you are signed in to Windows, then try again.");
    },
    async delete(target) {
      await deps.exec(POWERSHELL, psArgs(credentialScript("delete", target)));
    },
  };
}
