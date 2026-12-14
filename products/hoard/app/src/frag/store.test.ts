import { describe, expect, it } from "vitest";
import type { FragItem, FragSession } from "@hoard/netting-api";
import { fragStore, mergeItems, targetSession, upsertSession, type FragData } from "./store";

const s = (id: string, updatedAt: string): FragSession => ({ id, title: id, updatedAt });
const it_ = (id: string, createdAt: string, body = id): FragItem => ({ id, sessionId: "a", kind: "note", body, attachments: [], fromDevice: "[pc-1]", createdAt });

describe("H6 frag store helpers", () => {
  it("upsertSession replaces by id and keeps latest activity first", () => {
    const list = [s("a", "2026-12-13T10:00:00Z"), s("b", "2026-12-12T10:00:00Z")];
    expect(upsertSession(list, s("b", "2026-12-14T10:00:00Z")).map((x) => x.id)).toEqual(["b", "a"]);
    expect(upsertSession(list, s("c", "2026-12-01T10:00:00Z")).map((x) => x.id)).toEqual(["a", "b", "c"]);
  });

  it("mergeItems adds each id once, oldest first, newer copy wins", () => {
    const a = [it_("1", "2026-12-13T10:00:00Z"), it_("3", "2026-12-13T12:00:00Z")];
    const out = mergeItems(a, [it_("2", "2026-12-13T11:00:00Z"), it_("3", "2026-12-13T12:00:00Z", "edited")]);
    expect(out.map((x) => x.id)).toEqual(["1", "2", "3"]);
    expect(out[2].body).toBe("edited");
  });

  it("targetSession: last used when known, else the latest activity, null before load", () => {
    const base = fragStore.get();
    const d = (p: Partial<FragData>): FragData => ({ ...base, ...p });
    expect(targetSession(d({ sessions: null, lastUsed: null }))).toBeNull();
    expect(targetSession(d({ sessions: null, lastUsed: "x" }))).toBe("x");
    const sessions = [s("a", "2026-12-13T10:00:00Z"), s("b", "2026-12-12T10:00:00Z")];
    expect(targetSession(d({ sessions, lastUsed: null }))).toBe("a");
    expect(targetSession(d({ sessions, lastUsed: "b" }))).toBe("b");
    expect(targetSession(d({ sessions, lastUsed: "gone" }))).toBe("a");
  });
});
