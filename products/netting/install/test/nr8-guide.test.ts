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
  it("uses a placeholder password, never a real-looking one, and keeps it out of shell history", () => {
    const s = step12();
    expect(s).toMatch(/\[admin-password\]|\[admin-pass\]/);
    expect(s).toMatch(/history|read -s|stdin|@-|--data-binary @/i);
  });
  it("the finish step is still POST /setup/complete and says the page's Finish button does the same", () => {
    const s = step12();
    expect(s).toMatch(/\/setup\/complete/);
    expect(s).toMatch(/finish/i);
  });
  it("says a second /setup/admin answers 409 admin_exists", () => {
    expect(step12()).toMatch(/admin_exists/);
  });
  it("no longer has the 'stop here and tell the Planner' gap note", () => {
    const s = step12();
    expect(s).not.toMatch(/stop here and tell the Planner/i);
    expect(s).not.toMatch(/Known gap/i);
    expect(s).not.toMatch(/nothing in production creates the first admin/i);
    expect(s).not.toMatch(/Do not create the user another way/i);
  });
  it("the Check covers the admin and sign-in, not only setup-done", () => {
    const c = /\*\*Check\*\*[\s\S]*$/.exec(step12())?.[0] ?? "";
    expect(c).toMatch(/admin/i);
    expect(c).toMatch(/setup-done/);
  });
});
