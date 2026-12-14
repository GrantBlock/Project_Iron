import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { designFile } from "./helpers";
import { openApp } from "./helpers";

// H1 acceptance: installable PWA bits as served by the fake under /hoard/.

type Icon = { src: string; sizes: string; type?: string; purpose?: string };

test("manifest is linked, valid, and its 192 and 512 icons are PNGs of that size, byte-identical to white-on-gold", async ({ page, request }) => {
  await openApp(page);
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(href).toBeTruthy();
  const manifestUrl = new URL(href!, page.url()).toString();
  const res = await request.get(manifestUrl);
  expect(res.status()).toBe(200);
  const m = JSON.parse(await res.text());
  expect(m.name).toBe("Hoard");
  expect(m.start_url).toBe("/hoard/");
  expect(m.display).toBe("standalone");
  const icons: Icon[] = m.icons;
  for (const n of [192, 512]) {
    const icon = icons.find((i) => i.sizes === `${n}x${n}`);
    expect(icon, `no ${n}x${n} icon`).toBeTruthy();
    const r = await request.get(new URL(icon!.src, manifestUrl).toString());
    expect(r.status()).toBe(200);
    const b = await r.body();
    expect(b.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect([b.readUInt32BE(16), b.readUInt32BE(20)]).toEqual([n, n]);
    expect(b.equals(readFileSync(designFile("white-on-gold", `favicon-${n}.png`)))).toBe(true);
  }
  expect(icons.some((i) => i.sizes === "512x512" && /maskable/.test(i.purpose ?? ""))).toBe(true);
});

test("page declares a favicon and a theme-color", async ({ page }) => {
  await openApp(page);
  expect(await page.locator('link[rel~="icon"]').count()).toBeGreaterThan(0);
  expect(await page.locator('meta[name="theme-color"]').count()).toBeGreaterThan(0);
});
