// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { fake4, installFakeBridge4 } from "../test/t4-fake-bridge";
import { t4Seed } from "../test/t4-fixtures";

// Self-check of the T4 fake bridge (Lydia): the shapes of test/T4-CONTRACT.md "The bridge" on the in-memory fake, so a red T4
// spec means the app, not the fake. Runs against the current app (which ignores the bridge's T4 members).
async function call<T>(page: Page, expr: string): Promise<T> {
  return (await page.evaluate(`(async () => { const d = window.distill; return (${expr}); })()`)) as T;
}

test("the T4 fake bridge: list, move, delete (numbered), restore, transfer, host modes", async ({ page }) => {
  await page.addInitScript(installFakeBridge4, t4Seed({ odd: true }));
  await page.goto("/");
  const f = fake4(page);
  const root = await call<{ name: string; kind: string; unsupported?: true }[]>(page, `d.store.list("lib-local", "")`);
  expect(root.map((e) => e.name)).toEqual(expect.arrayContaining(["Archive", "Index.md", "Spec: draft.md", "Trailing.md ", "Old stuff."]));
  expect(root.find((e) => e.name === "Spec: draft.md")!.unsupported).toBe(true);
  expect(root.find((e) => e.name === "Index.md")!.unsupported).toBeUndefined();
  await expect(call(page, `d.store.read("lib-local", "Spec: draft.md").then(() => "ok", (e) => e.message)`)).resolves.toBe("ok");
  await expect(call(page, `d.store.create("lib-local", "Bad: name.md", new Uint8Array([1])).then(() => "ok", (e) => e.message)`)).resolves.toMatch(/^bad-path: /);
  // delete twice the same day: numbered, both restorable
  await call(page, `d.store.delete("lib-local", "apple.md")`);
  await call(page, `d.store.create("lib-local", "apple.md", new TextEncoder().encode("v2"))`);
  const second = await call<{ trashPath: string }>(page, `d.store.delete("lib-local", "apple.md")`);
  expect((await f.trash("lib-local")).length).toBe(2);
  const tr = await call<{ originalPath: string }[]>(page, `d.store.listTrash("lib-local")`);
  expect(tr.map((t) => t.originalPath)).toEqual(["apple.md", "apple.md"]);
  expect(await call(page, `d.store.restore("lib-local", ${JSON.stringify(second.trashPath)})`)).toEqual({ path: "apple.md" });
  expect(await f.text("lib-local", "apple.md")).toBe("v2");
  // move with assets, transfer both ways
  await call(page, `d.store.move("lib-local", "Projects/Pump skid notes.md", "zeta/Pump skid notes.md")`);
  expect(await f.assets("lib-local", "zeta/Pump skid notes.md")).toHaveLength(1);
  await call(page, `d.store.transfer("lib-local", "zeta/Pump skid notes.md", "lib-shared", "Pump skid notes.md")`);
  expect(await f.assets("lib-shared", "Pump skid notes.md")).toHaveLength(1);
  expect(await f.assets("lib-local", "zeta/Pump skid notes.md")).toHaveLength(0);
  await expect(call(page, `d.store.transfer("lib-shared", "Handbook.md", "lib-local", "Index.md").then(() => "ok", (e) => e.message)`)).resolves.toMatch(/^exists: /);
  expect(await f.text("lib-shared", "Handbook.md")).toContain("Handbook");
  // host modes
  await f.setHost("offline");
  expect((await call<{ id: string; status: string; reachable: boolean }[]>(page, `d.libraries()`)).find((l) => l.id === "lib-shared")).toMatchObject({ status: "offline", reachable: false, notes: [] });
  await expect(call(page, `d.store.list("lib-shared", "").then(() => "ok", (e) => e.message)`)).resolves.toMatch(/^offline: /);
  await f.setHost("unauthorized");
  await expect(call(page, `d.store.list("lib-shared", "").then(() => "ok", (e) => e.message)`)).resolves.toMatch(/^unauthorized: /);
  await f.setHost("online");
  expect((await call<{ id: string; notes: string[] }[]>(page, `d.libraries()`)).find((l) => l.id === "lib-shared")!.notes).toContain("Pump skid notes.md");
});
