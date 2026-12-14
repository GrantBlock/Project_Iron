// SPDX-License-Identifier: AGPL-3.0-only
// Fake CalDAV (B10) in place of Radicale (A: no Radicale in the cloud box): `REPORT` on any path under /dav/ returns a
// 207 multistatus of the fixture's personal events (calendar `personal`, CONTRACT-B10.md), with the same Bearer token as
// /api. Read only: every other DAV method is 405. Discovery (PROPFIND) is not served; the app is configured with the href.
import type { IncomingMessage, ServerResponse } from "node:http";

export const DAV_CALENDAR = { id: "personal", name: "Personal", href: "/dav/calendars/test/personal/" };

const STAMP = "20261201T120000Z";
const vcal = (body: string[]) =>
  ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Burst//Fake CalDAV//EN", "CALSCALE:GREGORIAN", ...body, "END:VCALENDAR"].join("\r\n");

/** The fixture events (America/Chicago, the week of 2026-12-14). */
export const DAV_EVENTS: { uid: string; ics: string }[] = [
  {
    uid: "b10-dentist",
    ics: vcal(["BEGIN:VEVENT", "UID:b10-dentist", `DTSTAMP:${STAMP}`, "DTSTART:20261214T150000Z", "DTEND:20261214T160000Z", "SUMMARY:Dentist", "END:VEVENT"]),
  },
  {
    uid: "b10-party",
    ics: vcal(["BEGIN:VEVENT", "UID:b10-party", `DTSTAMP:${STAMP}`, "DTSTART;VALUE=DATE:20261216", "DTEND;VALUE=DATE:20261217", "SUMMARY:Holiday party", "END:VEVENT"]),
  },
  {
    uid: "b10-piano",
    ics: vcal([
      "BEGIN:VTIMEZONE", "TZID:America/Chicago",
      "BEGIN:STANDARD", "DTSTART:19701101T020000", "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU", "TZOFFSETFROM:-0500", "TZOFFSETTO:-0600", "TZNAME:CST", "END:STANDARD",
      "BEGIN:DAYLIGHT", "DTSTART:19700308T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU", "TZOFFSETFROM:-0600", "TZOFFSETTO:-0500", "TZNAME:CDT", "END:DAYLIGHT",
      "END:VTIMEZONE",
      "BEGIN:VEVENT", "UID:b10-piano", `DTSTAMP:${STAMP}`, "DTSTART;TZID=America/Chicago:20261203T183000", "DTEND;TZID=America/Chicago:20261203T193000",
      "RRULE:FREQ=WEEKLY;BYDAY=TH", "SUMMARY:Piano lesson", "END:VEVENT",
    ]),
  },
];

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function multistatus(base: string): string {
  const href = base.endsWith("/") ? base : `${base}/`;
  const rs = DAV_EVENTS.map(
    (e) => `  <d:response>
    <d:href>${esc(href + e.uid)}.ics</d:href>
    <d:propstat>
      <d:prop><d:getetag>"${e.uid}-1"</d:getetag><c:calendar-data>${esc(e.ics)}</c:calendar-data></d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>`,
  );
  return `<?xml version="1.0" encoding="utf-8"?>\n<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">\n${rs.join("\n")}\n</d:multistatus>\n`;
}

/** Handles /dav and /dav/*; returns false for other paths. The caller has drained nothing; the body is ignored. */
export function handleDav(req: IncomingMessage, res: ServerResponse, path: string, token: string): boolean {
  if (path !== "/dav" && !path.startsWith("/dav/")) return false;
  req.resume();
  if (req.headers.authorization !== `Bearer ${token}`) {
    res.writeHead(401, { "content-type": "text/plain; charset=utf-8", "www-authenticate": 'Bearer realm="burst"' });
    res.end("unauthorized");
    return true;
  }
  if (req.method !== "REPORT") {
    res.writeHead(405, { allow: "REPORT, OPTIONS", "content-type": "text/plain; charset=utf-8" });
    res.end("read only");
    return true;
  }
  res.writeHead(207, { "content-type": "application/xml; charset=utf-8" });
  res.end(multistatus(new URL(req.url ?? "/", "http://fake.local").pathname));
  return true;
}
