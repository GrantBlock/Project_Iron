// S6 acceptance (Lydia, written before the code): Settings -> Frag card in Shatter (desktop). Contract: S6-CONTRACT.md section 1.
//   SettingsTab gains props  fragSettings?: { nettingHost: string; claudePath: string } | null   and   onSaveFrag?: (s: FragSettings) => void.
//   The card shows only when desktop && fragSettings && onSaveFrag. Card = <section data-section="frag" aria-labelledby=...> whose heading is "Frag" (role region, name "Frag").
//   Fields: text input "Netting host" (placeholder "[netting-host]") and text input "Claude Code path". The one Save button of the Settings bar saves it
//   (as for Clipboard and Remote viewing); it is enabled only when a field changed and every field is valid.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../native/settings";
import { SettingsTab } from "./parts";

afterEach(cleanup);

function setup(frag: { nettingHost: string; claudePath: string } | null = { nettingHost: "", claudePath: "" }, over: Record<string, unknown> = {}) {
  const onSaveFrag = vi.fn();
  render(<SettingsTab saved={{ ...DEFAULT_SETTINGS }} onSave={() => undefined} theme="aura" aura="lichen" onTheme={() => undefined} onAura={() => undefined} onClose={() => undefined} desktop fragSettings={frag} onSaveFrag={onSaveFrag} {...over} />);
  return { onSaveFrag };
}
const card = () => screen.getByRole("region", { name: "Frag" });
const host = () => within(card()).getByRole("textbox", { name: "Netting host" }) as HTMLInputElement;
const path = () => within(card()).getByRole("textbox", { name: "Claude Code path" }) as HTMLInputElement;
const save = () => screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;

describe("S6 Settings -> Frag", () => {
  it("is a card named Frag with the two fields; Netting host is empty with the placeholder [netting-host]; Claude Code path is empty", () => {
    setup();
    expect(card().getAttribute("data-section")).toBe("frag");
    expect(host().value).toBe("");
    expect(host().placeholder).toBe("[netting-host]");
    expect(path().value).toBe("");
    expect(save().disabled).toBe(true);
  });

  it("shows the saved values", () => {
    setup({ nettingHost: "192.0.2.10:3700", claudePath: "/opt/claude" });
    expect(host().value).toBe("192.0.2.10:3700");
    expect(path().value).toBe("/opt/claude");
  });

  it("is not shown in the browser build (not desktop) or without the saved values", () => {
    setup({ nettingHost: "", claudePath: "" }, { desktop: false });
    expect(screen.queryByRole("region", { name: "Frag" })).toBeNull();
    cleanup();
    setup(null);
    expect(screen.queryByRole("region", { name: "Frag" })).toBeNull();
  });

  it("typing enables Save; Save hands over both values trimmed", () => {
    const { onSaveFrag } = setup();
    fireEvent.change(host(), { target: { value: "  192.0.2.10:3700 " } });
    fireEvent.change(path(), { target: { value: " /opt/tools/claude  " } });
    expect(save().disabled).toBe(false);
    fireEvent.click(save());
    expect(onSaveFrag).toHaveBeenCalledWith({ nettingHost: "192.0.2.10:3700", claudePath: "/opt/tools/claude" });
  });

  it("changing only the Claude Code path saves; clearing a field back to empty saves the empty value", () => {
    const { onSaveFrag } = setup({ nettingHost: "192.0.2.10", claudePath: "" });
    fireEvent.change(path(), { target: { value: "claude-x" } });
    fireEvent.click(save());
    expect(onSaveFrag).toHaveBeenLastCalledWith({ nettingHost: "192.0.2.10", claudePath: "claude-x" });
    cleanup();
    const second = setup({ nettingHost: "192.0.2.10", claudePath: "claude-x" });
    fireEvent.change(host(), { target: { value: "" } });
    fireEvent.click(save());
    expect(second.onSaveFrag).toHaveBeenCalledWith({ nettingHost: "", claudePath: "claude-x" });
  });

  it.each(["user:pw@192.0.2.10", "http://user:pw@192.0.2.10:3700", "ftp://x", "192.0.2.10:99999", "host/path"])("a Netting host of %j is marked invalid, says why in an alert, and cannot be saved", (bad) => {
    const { onSaveFrag } = setup();
    fireEvent.change(host(), { target: { value: bad } });
    expect(host().getAttribute("aria-invalid")).toBe("true");
    expect(within(card()).getByRole("alert").textContent).toMatch(/Netting host/);
    expect(within(card()).getByRole("alert").textContent).not.toContain("pw");
    expect(save().disabled).toBe(true);
    fireEvent.click(save());
    expect(onSaveFrag).not.toHaveBeenCalled();
  });

  it("a valid host is not marked invalid and has no alert", () => {
    setup();
    fireEvent.change(host(), { target: { value: "https://netting.example.test" } });
    expect(host().getAttribute("aria-invalid")).not.toBe("true");
    expect(within(card()).queryByRole("alert")).toBeNull();
  });

  it("never prints a value into the page text outside the two fields (no copy of the saved host in a hint) (A)", () => {
    setup({ nettingHost: "192.0.2.77:3700", claudePath: "" });
    expect(card().textContent).not.toContain("192.0.2.77");
  });
});
