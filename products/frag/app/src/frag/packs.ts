// T5: packs (SPEC "Packs"): products/frag/packs/<id>/pack.json + icon.svg. Loaded from the folder, so a pack can be edited
// without a rebuild (improvement 7); a broken pack is skipped with a warning. Pure: the file reads are passed in.

export interface Pack {
  id: string;
  name: string;
  animal?: string;
  motto?: string;
  personality?: string;
  /** Subject ids (subjects.ts). */
  subjects: string[];
  tools: string[];
  enabled: boolean;
  scope: "local" | "shared";
  /** The text of icon.svg. */
  icon: string;
}

/** Frag (standard) first, then the characters; other packs after these, by id. */
export const PACK_ORDER = ["frag", "thud", "batter", "quiver"] as const;

export interface PackFs {
  readDir(dir: string): string[];
  /** Throws when the file is missing or unreadable. */
  readFile(path: string): string;
}

const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
const optText = (v: unknown) => v === undefined || typeof v === "string";
const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A pack from the text of its two files, or the reason it is broken. */
export function parsePack(folder: string, packJson: string | null, iconSvg: string | null): Pack | string {
  if (packJson === null) return "pack.json is missing or unreadable";
  if (iconSvg === null) return "icon.svg is missing or unreadable";
  let raw: unknown;
  try {
    raw = JSON.parse(packJson);
  } catch (e) {
    return `pack.json is not JSON (${why(e)})`;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "pack.json is not an object";
  const r = raw as Record<string, unknown>;
  if (r.id !== folder) return `its id ${JSON.stringify(r.id)} is not the folder name`;
  if (typeof r.name !== "string" || !r.name.trim()) return "name is missing";
  if (!isStrings(r.subjects)) return "subjects is not a list of text";
  if (!isStrings(r.tools)) return "tools is not a list of text";
  if (typeof r.enabled !== "boolean") return "enabled is not true or false";
  if (r.scope !== "local" && r.scope !== "shared") return 'scope is not "local" or "shared"';
  for (const k of ["animal", "motto", "personality"] as const) if (!optText(r[k])) return `${k} is not text`;
  const p: Pack = { id: folder, name: r.name, subjects: [...r.subjects], tools: [...r.tools], enabled: r.enabled, scope: r.scope, icon: iconSvg };
  for (const k of ["animal", "motto", "personality"] as const) if (typeof r[k] === "string") p[k] = r[k] as string;
  return p;
}

/** PACK_ORDER first, then by id. */
export function sortPacks(packs: Pack[]): Pack[] {
  const rank = (id: string) => {
    const i = (PACK_ORDER as readonly string[]).indexOf(id);
    return i < 0 ? PACK_ORDER.length : i;
  };
  return packs.sort((a, b) => rank(a.id) - rank(b.id) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Every valid pack in `dir`, in order; each broken one adds a warning naming its folder. Never throws. */
export function loadPacks(fs: PackFs, dir: string, join: (...p: string[]) => string = (...p) => p.join("/")): { packs: Pack[]; warnings: string[] } {
  const warnings: string[] = [];
  let entries: string[];
  try {
    entries = fs.readDir(dir);
  } catch (e) {
    return { packs: [], warnings: [`Frag could not list its packs folder ${dir} (${why(e)}).`] };
  }
  const read = (p: string): string | null => {
    try {
      return fs.readFile(p);
    } catch {
      return null;
    }
  };
  const packs: Pack[] = [];
  for (const folder of entries) {
    const got = parsePack(folder, read(join(dir, folder, "pack.json")), read(join(dir, folder, "icon.svg")));
    if (typeof got === "string") warnings.push(`Pack "${folder}" was skipped: ${got}.`);
    else packs.push(got);
  }
  return { packs: sortPacks(packs), warnings };
}

/** The packs Grant is offered: enabled only, in order. */
export function enabledPacks(packs: readonly Pack[]): Pack[] {
  return packs.filter((p) => p.enabled === true);
}
