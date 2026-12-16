// S1 acceptance (Lydia, written before the code): Settings -> Headscale server field. Contract: tickets/S1-CONTRACT.md.
//   The field sits in the Settings card where the mesh VPN settings are ("This computer"): a text input with accessible name
//   "Headscale server", placeholder "[headscale-url]", empty by default, the hint "Leave empty to use the Tailscale client's current server.".
//   Typing is checked with checkHeadscaleUrl (src/native/headscale.ts): an invalid value shows a plain error (role="alert" inside the
//   Settings card, text from the check) and disables the Settings bar's Save. A valid change enables Save and onSave gets
//   { ...saved, headscaleUrl: <trimmed> }. Shown in the browser build too (desktop=false). checkDraft takes and returns headscaleUrl.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkHeadscaleUrl, HEADSCALE_HINT } from "../native/headscale";
import { DEFAULT_SETTINGS } from "../native/settings";
import { checkDraft, SettingsTab } from "./parts";

afterEach(cleanup);

function setup(saved = { ...DEFAULT_SETTINGS }, over: Record<string, unknown> = {}) {
  const onSave = vi.fn();
  render(<SettingsTab saved={saved} onSave={onSave} theme="aura" aura="lichen" onTheme={() => undefined} onAura={() => undefined} onClose={() => undefined} {...over} />);
  return { onSave };
}
const field = () => screen.getByRole("textbox", { name: "Headscale server" }) as HTMLInputElement;
const save = () => screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
const type = (v: string) => fireEvent.change(field(), { target: { value: v } });

describe("S1 Settings -> Headscale server", () => {
  it("is a text field named Headscale server, empty, with the placeholder and the hint; Save starts disabled", () => {
    setup();
    expect(field().value).toBe("");
    expect(field().placeholder).toBe("[headscale-url]");
    expect(screen.getByText(HEADSCALE_HINT)).toBeTruthy();
    expect(HEADSCALE_HINT).toBe("Leave empty to use the Tailscale client's current server.");
    expect(save().disabled).toBe(true);
  });

  it("shows the saved value", () => {
    setup({ ...DEFAULT_SETTINGS, headscaleUrl: "https://headscale.example.test" });
    expect(field().value).toBe("https://headscale.example.test");
    expect(save().disabled).toBe(true);
  });

  it("is shown in the browser build too (desktop is false)", () => {
    setup(undefined, { desktop: false });
    expect(field()).toBeTruthy();
  });

  it("a valid value enables Save; Save passes it trimmed in the settings", () => {
    const { onSave } = setup();
    type("  https://headscale.example.test  ");
    expect(screen.queryAllByRole("alert").filter((a) => /headscale|https/i.test(a.textContent ?? ""))).toHaveLength(0);
    expect(save().disabled).toBe(false);
    fireEvent.click(save());
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith({ ...DEFAULT_SETTINGS, headscaleUrl: "https://headscale.example.test" });
  });

  it("http://localhost:8080 is accepted", () => {
    setup();
    type("http://localhost:8080");
    expect(save().disabled).toBe(false);
  });

  it.each(["https://user:pw@headscale.example.test", "http://headscale.example.test", "ftp://headscale.example.test", "headscale.example.test", "https://headscale.example.test/?a=b", "https://headscale.example.test/#x", "https://headscale example.test"])(
    "an invalid value %s shows the error from the check and disables Save",
    (bad) => {
      const { onSave } = setup();
      type(bad);
      const r = checkHeadscaleUrl(bad);
      expect(r.ok).toBe(false);
      const alert = screen.getByRole("alert");
      expect(alert.textContent).toContain((r as { ok: false; error: string }).error);
      expect(save().disabled).toBe(true);
      fireEvent.click(save());
      expect(onSave).not.toHaveBeenCalled();
    },
  );

  it("fixing the value removes the error and enables Save again", () => {
    setup();
    type("ftp://headscale.example.test");
    expect(save().disabled).toBe(true);
    type("https://headscale.example.test");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(save().disabled).toBe(false);
  });

  it("clearing a saved value is a change: Save enabled, onSave gets headscaleUrl \"\"", () => {
    const { onSave } = setup({ ...DEFAULT_SETTINGS, headscaleUrl: "https://headscale.example.test" });
    type("");
    expect(save().disabled).toBe(false);
    fireEvent.click(save());
    expect(onSave).toHaveBeenCalledWith({ ...DEFAULT_SETTINGS, headscaleUrl: "" });
  });

  it("typing a bad value and then emptying the field leaves nothing changed: Save is disabled", () => {
    setup();
    type("junk");
    type("");
    expect(save().disabled).toBe(true);
  });

  it("checkDraft carries headscaleUrl (trimmed) and refuses a bad one with the check's error", () => {
    const base = { mode: "host" as const, port: "3600", host: "", saveLocation: "" };
    expect(checkDraft({ ...base, headscaleUrl: " https://headscale.example.test " })).toEqual({ settings: { ...DEFAULT_SETTINGS, headscaleUrl: "https://headscale.example.test" } });
    const bad = checkDraft({ ...base, headscaleUrl: "ftp://x.example.test" });
    expect(bad).toHaveProperty("error");
    expect((bad as { error: string }).error).toBe((checkHeadscaleUrl("ftp://x.example.test") as { error: string }).error);
  });
});
