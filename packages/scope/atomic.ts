// T7 review round 1 (Farengar 5): a file is written whole or not at all: first to `<file>.<random>.tmp` in the same folder,
// then renamed over the file (rename replaces it on Windows and POSIX). Listings skip `*.tmp`. `fs` is passed in.

export interface AtomicFs {
  writeFileSync(p: string, data: string | Uint8Array, encoding?: "utf8"): void;
  renameSync(from: string, to: string): void;
  rmSync?(p: string, options: { force: true }): void;
}

let seq = 0;

export function writeFileAtomic(fs: AtomicFs, file: string, data: string | Uint8Array): void {
  const tmp = `${file}.${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 8)}.tmp`;
  if (typeof data === "string") fs.writeFileSync(tmp, data, "utf8");
  else fs.writeFileSync(tmp, data);
  try {
    fs.renameSync(tmp, file);
  } catch (e) {
    try {
      fs.rmSync?.(tmp, { force: true });
    } catch {
      /* the temp file stays; listings skip it */
    }
    throw e;
  }
}

export const isTmpFile = (name: string) => name.endsWith(".tmp");
