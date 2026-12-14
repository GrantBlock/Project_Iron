// SPDX-License-Identifier: AGPL-3.0-only
// Acceptance (Lydia, B10): the fake's minimal CalDAV fixture under /dav/. Contract: e2e/CONTRACT-B10.md.
// @vitest-environment node
import { afterAll, beforeAll, expect, it } from "vitest";
import { startFake } from "./server";

let fake: { url: string; close(): Promise<void> | void };
beforeAll(async () => { fake = await startFake(); });
afterAll(async () => { await fake.close(); });

const BODY = `<?xml version="1.0" encoding="utf-8"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop><d:getetag/><c:calendar-data/></d:prop>
  <c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"/></c:comp-filter></c:filter>
</c:calendar-query>`;
const report = (headers: Record<string, string>) =>
  fetch(`${fake.url}/dav/calendars/test/personal/`, { method: "REPORT", headers: { "content-type": "application/xml; charset=utf-8", Depth: "1", ...headers }, body: BODY });

const unescapeXml = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#13;/g, "\r").replace(/&amp;/g, "&");

it("REPORT without a token or with a wrong token is 401", async () => {
  expect((await report({})).status).toBe(401);
  expect((await report({ Authorization: "Bearer nope" })).status).toBe(401);
});

it("REPORT calendar-query with the Bearer token is a 207 multistatus with XML content type", async () => {
  const res = await report({ Authorization: "Bearer test-token" });
  expect(res.status).toBe(207);
  expect(res.headers.get("content-type") ?? "").toMatch(/xml/);
  const xml = await res.text();
  expect(xml).toMatch(/multistatus/);
  expect((xml.match(/<[a-z]*:?response[ >]/gi) ?? []).length).toBeGreaterThanOrEqual(3);
  expect(xml).toMatch(/calendar-data/);
});

it("each calendar-data is a valid iCalendar object; fixture has timed, all-day and weekly-recurring events", async () => {
  const xml = await (await report({ Authorization: "Bearer test-token" })).text();
  const datas = [...xml.matchAll(/<(?:[\w-]+:)?calendar-data[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?calendar-data>/g)].map((m) =>
    unescapeXml(m[1].replace(/^<!\[CDATA\[|\]\]>$/g, "")).replace(/\r?\n/g, "\r\n").trim(),
  );
  expect(datas.length).toBeGreaterThanOrEqual(3);
  const uids = new Set<string>();
  for (const d of datas) {
    expect(d.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(d.endsWith("END:VCALENDAR")).toBe(true);
    expect(d).toMatch(/\r\nVERSION:2\.0\r\n/);
    expect(d).toMatch(/\r\nPRODID:[^\r\n]+\r\n/);
    expect(d).toMatch(/\r\nBEGIN:VEVENT\r\n[\s\S]*\r\nEND:VEVENT\r\n/);
    expect(d.split("BEGIN:VEVENT").length - 1).toBe(d.split("END:VEVENT").length - 1);
    const uid = /\r\nUID:([^\r\n]+)/.exec(d)?.[1];
    expect(uid, "UID").toBeTruthy();
    uids.add(uid!);
    expect(d).toMatch(/\r\nDTSTAMP[:;]/);
    expect(d).toMatch(/\r\nDTSTART[:;]/);
    expect(d).toMatch(/\r\nSUMMARY:[^\r\n]+/);
  }
  expect(uids.size).toBe(datas.length); // unique UIDs
  for (const u of ["b10-dentist", "b10-party", "b10-piano"]) expect(uids.has(u), `UID ${u}`).toBe(true);
  const all = datas.join("\n");
  expect(all).toMatch(/DTSTART;VALUE=DATE:20261216/); // all-day
  expect(all).toMatch(/RRULE:[^\r\n]*FREQ=WEEKLY/); // weekly recurring
  expect(all).toMatch(/SUMMARY:Dentist/);
});

it("non-DAV paths are unaffected: /api still needs the token", async () => {
  expect((await fetch(`${fake.url}/api/runs`)).status).toBe(401);
});
