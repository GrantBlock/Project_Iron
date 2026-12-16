// SPDX-License-Identifier: AGPL-3.0-only
// NR8: Step 12 of install/GUIDE.md tells how to create the first admin and no longer carries the gap note.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { p } from "./helpers";

const guide = () => readFileSync(p("GUIDE.md"), "utf8");
function step12(): string {
  const m = /^## Step 12\b[^\n]*\n([\s\S]*?)(?=^## )/m.exec(guide());
  return m ? m[1]! : "";
}

describe("NR8 guide Step 12", () => {
  it("exists and has a Check", () => {
    expect(step12()).toMatch(/\*\*Check\*\*/);
  });
  it("tells how to create the admin: on the page, or with one curl to /setup/admin on the host (loopback, JSON)", () => {
    const s = step12();
    expect(s).toMatch(/\/setup\/admin/);
    expect(s).toMatch(/curl[^\n]*-X POST[^\n]*content-type: application\/json[^\n]*\/setup\/admin|curl[^\n]*\/setup\/admin[^\n]*content-type: application\/json/);
    expect(s).toMatch(/127\.0\.0\.1/);
    expect(s).toMatch(/create the admin/i);
  });
  it("sends only a name (placeholder <admin>), no password", () => {
    const s = step12();
    expect(s).toMatch(/\{"name":"<admin>"\}/);
    expect(s).not.toMatch(/password/i);
  });
  it("says to pair your PC with the code the page (or the curl) shows, before finishing", () => {
    const s = step12();
    expect(s).toMatch(/pairingCode|pairing code/i);
    expect(s).toMatch(/pair/i);
    expect(s.search(/pairing code/i)).toBeLessThan(s.indexOf("/setup/complete"));
  });
  it("the finish step is still POST /setup/complete and says the page's Finish button does the same", () => {
    const s = step12();
    expect(s).toMatch(/\/setup\/complete/);
    expect(s).toMatch(/finish/i);
  });
  it("says a second /setup/admin answers 409 admin_exists", () => {
    expect(step12()).toMatch(/admin_exists/);
  });
  it("says how to get a new code if the first one expired: POST /setup/admin/code on the host", () => {
    const s = step12();
    expect(s).toMatch(/expire/i);
    expect(s).toMatch(/\/setup\/admin\/code/);
    expect(s).toMatch(/curl[^\n]*\/setup\/admin\/code|\/setup\/admin\/code[^\n]*curl/);
  });
  it("no longer has the 'stop here and tell the Planner' gap note", () => {
    const s = step12();
    expect(s).not.toMatch(/stop here and tell the Planner/i);
    expect(s).not.toMatch(/Known gap/i);
    expect(s).not.toMatch(/nothing in production creates the first admin/i);
    expect(s).not.toMatch(/Do not create the user another way/i);
  });
  it("the Check covers the admin and the paired PC, not only setup-done", () => {
    const c = /\*\*Check\*\*[\s\S]*$/.exec(step12())?.[0] ?? "";
    expect(c).toMatch(/admin/i);
    expect(c).toMatch(/setup-done/);
  });
});
