// T5: the clipboard adapters for capture (src/native/clipboard/capture.ts). Electron's clipboard and the OS pieces are
// passed in; the unit tests use fakes. Windows-only parts (TESTER-NOTES lists the checks for Grant's PCs):
//   - copied files: Explorer's "FileNameW" format (UTF-16LE path, NUL-terminated; A: the first file of a multi-file
//     copy, Electron exposes no CF_HDROP list);
//   - private clips: the "ExcludeClipboardContentFromMonitorProcessing" format password managers set;
//   - the foreground app: a hidden PowerShell loop that prints the foreground window's process name and title.
import type { ForegroundApp } from "../clipboard/markdown";
import type { ClipboardSnapshot } from "../clipboard/types";

export interface ElectronClipboardLike {
  readText(): string;
  readHTML(): string;
  readImage(): { isEmpty(): boolean; toPNG(): Uint8Array; getSize?(): { width: number; height: number }; toBitmap?(): Uint8Array };
  availableFormats(): string[];
  has?(format: string): boolean;
  readBuffer(format: string): Uint8Array;
}

export const PRIVATE_FORMAT = "ExcludeClipboardContentFromMonitorProcessing";

/** A UTF-16LE, NUL-terminated path (Windows' FileNameW format), or null. */
export function decodeFileNameW(buf: Uint8Array | null | undefined): string | null {
  if (!buf || buf.length < 2) return null;
  let s = "";
  for (let i = 0; i + 1 < buf.length; i += 2) {
    const code = buf[i] | (buf[i + 1] << 8);
    if (code === 0) break;
    s += String.fromCharCode(code);
  }
  return s.trim() || null;
}

/** A cheap sample of raw pixels (64 points), so two images of one size are told apart without a PNG encode. */
function sampleKey(bitmap: Uint8Array | undefined): string {
  if (!bitmap?.length) return "";
  let h = 0x811c9dc5;
  const step = Math.max(1, Math.floor(bitmap.length / 64));
  for (let i = 0; i < bitmap.length; i += step) h = Math.imul(h ^ bitmap[i], 0x01000193) >>> 0;
  return `${bitmap.length}:${h.toString(16)}`;
}

export function createClipboardReader(deps: { clipboard: ElectronClipboardLike; platform: string; statSize: (p: string) => number | null }): { read(): ClipboardSnapshot } {
  const cb = deps.clipboard;
  // Review round 1: the PNG is encoded only when the cheap key (formats, image size, a pixel sample, text length)
  // changed; otherwise the same buffer is handed back, which capture compares by reference.
  let lastKey = "";
  let lastPng: Uint8Array | null = null;
  return {
    read() {
      const formats = cb.availableFormats();
      const files: ClipboardSnapshot["files"] = [];
      if (deps.platform === "win32") {
        let p: string | null;
        try {
          p = decodeFileNameW(cb.readBuffer("FileNameW"));
        } catch {
          p = null;
        }
        const size = p ? deps.statSize(p) : null;
        if (p && size !== null) files.push({ path: p, size });
      }
      const hasImage = formats.some((f) => f.startsWith("image/"));
      let image: Uint8Array | null = null;
      const text = cb.readText() ?? "";
      if (hasImage && !files.length) {
        const img = cb.readImage();
        if (!img.isEmpty()) {
          const size = img.getSize?.();
          const key = [formats.join(","), size ? `${size.width}x${size.height}` : "?", sampleKey(img.toBitmap?.()), text.length].join("|");
          if (key !== lastKey || !lastPng || !size) {
            lastPng = new Uint8Array(img.toPNG());
            lastKey = size ? key : "";
          }
          image = lastPng;
        }
      }
      return { text, html: formats.includes("text/html") ? (cb.readHTML() ?? "") : "", image, files };
    },
  };
}

/** Windows marks password-manager copies private; elsewhere nothing is (A). */
export function createPrivacyCheck(deps: { clipboard: ElectronClipboardLike; platform: string }): { isPrivate(): boolean } {
  return {
    isPrivate() {
      if (deps.platform !== "win32") return false;
      const cb = deps.clipboard;
      return cb.availableFormats().includes(PRIVATE_FORMAT) || cb.has?.(PRIVATE_FORMAT) === true;
    },
  };
}

/** The PowerShell loop: one JSON line { name, title } for the foreground window every 250 ms. */
export const FOREGROUND_SCRIPT = [
  'Add-Type -TypeDefinition @"',
  "using System; using System.Runtime.InteropServices; using System.Text;",
  "public static class ShatterFg {",
  '  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();',
  '  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);',
  '  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);',
  "}",
  '"@',
  "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
  "while ($true) {",
  "  $h = [ShatterFg]::GetForegroundWindow()",
  "  $sb = New-Object System.Text.StringBuilder 512",
  "  [void][ShatterFg]::GetWindowText($h, $sb, 512)",
  "  $procId = [uint32]0",
  "  [void][ShatterFg]::GetWindowThreadProcessId($h, [ref]$procId)",
  '  $name = ""',
  "  try { $name = (Get-Process -Id $procId -ErrorAction Stop).ProcessName } catch {}",
  "  [Console]::Out.WriteLine((@{ name = $name; title = $sb.ToString() } | ConvertTo-Json -Compress))",
  "  [Console]::Out.Flush()",
  "  Start-Sleep -Milliseconds 250",
  "}",
].join("\n");

export interface ChildLike {
  stdout: { on(event: "data", fn: (chunk: Uint8Array | string) => void): unknown } | null;
  on(event: "exit", fn: () => void): unknown;
  kill(): unknown;
}
export type SpawnLike = (cmd: string, args: string[], opts: { windowsHide: boolean; stdio: ["ignore", "pipe", "ignore"] }) => ChildLike;

/** The foreground app (Windows); null elsewhere or until the loop answered (the copy is tagged other-app). */
export function createForegroundWatcher(deps: { spawn: SpawnLike; platform: string }): { current(): ForegroundApp | null; stop(): void } {
  let latest: ForegroundApp | null = null;
  let child: ChildLike | null = null;
  let stopped = false;
  if (deps.platform === "win32") {
    const encoded = Buffer.from(FOREGROUND_SCRIPT, "utf16le").toString("base64");
    try {
      child = deps.spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    } catch {
      child = null;
    }
    let buf = "";
    child?.stdout?.on("data", (chunk) => {
      buf += typeof chunk === "string" ? chunk : new TextDecoder().decode(chunk);
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? "";
      for (const line of lines) {
        const app = parseForegroundLine(line);
        if (app) latest = app;
      }
    });
    child?.on("exit", () => {
      if (!stopped) latest = null;
    });
  }
  return {
    current: () => latest,
    stop() {
      stopped = true;
      child?.kill();
      child = null;
    },
  };
}

export function parseForegroundLine(line: string): ForegroundApp | null {
  try {
    const v = JSON.parse(line.trim()) as { name?: unknown; title?: unknown };
    if (typeof v?.name !== "string") return null;
    return { name: v.name, title: typeof v.title === "string" ? v.title : "" };
  } catch {
    return null;
  }
}
