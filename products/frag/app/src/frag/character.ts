// T10: the character picker's data (SPEC "Packs", D10, D24, D25). The choices are the bundled packs in PACK_ORDER (Frag first);
// only enabled ones can be chosen. The last choice is remembered on this PC (Local): localStorage "frag.character" = the pack id.
// localStorage may be missing or blocked, so a read or write never throws (the choice still applies this session).
import { bundledPacks } from "./bundledPacks";
import type { Pack } from "./packs";

export const CHARACTER_KEY = "frag.character";
/** The standard pack: first run, and the fallback for a missing, unknown or disabled id. */
export const STANDARD_CHARACTER_ID = "frag";

/** Every bundled pack, in PACK_ORDER (bundledPacks is sorted by loadPacks). */
export const characterChoices: readonly Pack[] = bundledPacks;

/** The pack with this id, enabled or not (for a message's tag and its icon). */
export function packById(id: string | undefined): Pack | undefined {
  return id === undefined ? undefined : characterChoices.find((p) => p.id === id);
}

/** An id that can answer: a bundled, enabled pack; anything else is the standard Frag. */
export function choosableId(id: unknown): string {
  const p = typeof id === "string" ? packById(id) : undefined;
  return p && p.enabled ? p.id : STANDARD_CHARACTER_ID;
}

type Store = Pick<Storage, "getItem" | "setItem">;
const storage = (): Store | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

/** The remembered character (Frag when nothing, or nothing valid, is stored). */
export function loadCharacterId(store: Store | null = storage()): string {
  try {
    return choosableId(store?.getItem(CHARACTER_KEY));
  } catch {
    return STANDARD_CHARACTER_ID;
  }
}

/** Remember a choice. Returns false when it could not be stored. */
export function saveCharacterId(id: string, store: Store | null = storage()): boolean {
  try {
    if (!store) return false;
    store.setItem(CHARACTER_KEY, choosableId(id));
    return true;
  } catch {
    return false;
  }
}
