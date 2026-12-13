// T10 (Lydia): the character picker in the chat header. Acceptance tests, written before the code.
//
// CONTRACT (for Hrongar). All of it is in the Frag app's chat header (ChatPanel); every selector is by role / name:
//  1. A button in the chat header, accessible name "Character: <active name>" (aria-label), aria-haspopup="listbox",
//     aria-expanded true/false. It shows the active pack's icon (the pack's icon.svg, rendered INLINE as <svg>, never redrawn)
//     and its name. data-testid="character-picker".
//  2. It opens a role="listbox" named "Character" with four role="option"s in this order: Frag (standard, the Frag mark,
//     i.e. packs/frag/icon.svg), Thud (packs/thud/icon.svg, the olive icon), Batter, Quiver. Each option holds the pack's inline
//     icon + name. Batter and Quiver (pack.enabled === false) have aria-disabled="true" and show the word "off". The active
//     option has aria-selected="true". Entries come from bundledPacks (order = PACK_ORDER), so Frag is first and enabled ones choose.
//  3. Choosing an enabled option (click, or Enter/Space on it) closes the listbox, sets the active character for THIS chat and
//     remembers it. Choosing a disabled option (click or Enter) does nothing: the listbox stays open, the character is unchanged.
//  4. Each new Frag message is tagged with the character that wrote it: <span data-testid="msg-character"> shows that
//     character's name (from the message's characterId, not from the active character). Earlier messages keep their tags
//     (also the pending one, while it is "Thinking…"). Switching never resets the thread: every earlier message stays.
//  5. First run (nothing stored) = Frag. Remembered per PC (Local): localStorage key "frag.character" holds the pack id
//     ("frag" | "thud"), written when a character is chosen, read at start. A missing / unknown / disabled id ("batter",
//     "nope", "") falls back to Frag. A localStorage that throws never breaks the app (Frag, no crash).
//  6. The chosen pack goes to buildPrompt (Shell's bridgeEngine uses options.characterId): Thud -> its character layer
//     (characterLayer(thud)), after the shared rules and before the subject notes; Frag -> "no character voice" (R11) and none
//     of Thud's layer, also after Thud -> Frag in the same thread, where the earlier Thud answers stay in the history.
//  7. Keyboard: Enter / Space (a click) on the button opens the listbox and moves focus into it, on the active option; ArrowDown /
//     ArrowUp move between options (they stop at the ends); Enter or Space chooses; Escape closes without choosing and returns
//     focus to the button; choosing returns focus to the button too. Tests send keys to document.activeElement.
//  8. The picker works with AI off (no desktop bridge): no Send, but the picker opens and the choice is remembered.
// Not covered here (can wait): FragPanel in packages/frag (Collide / Shatter pickers) and the Settings page.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { bundledPacks } from "../frag/bundledPacks";
import { NO_CHARACTER_VOICE, SHARED_RULES, characterLayer } from "../frag/prompt";
import { getSubject } from "../frag/subjects";

const KEY = "frag.character";
const pack = (id: string) => bundledPacks.find((p) => p.id === id)!;
/** A piece of the icon's drawing that identifies it. */
const fingerprint = (id: string) => {
  const m = pack(id).icon.match(/\sd="([^"]{20,60})/);
  if (!m) throw new Error(`no path in ${id} icon`);
  return m[1];
};

function desktop() {
  let n = 0;
  const ask = vi.fn(async (...args: unknown[]) => (void args, { answer: `Answer ${++n}.`, seen: [], assumed: [] as string[] }));
  (window as unknown as { frag: unknown }).frag = {
    settings: { get: async () => ({ mode: "host", port: 3700, host: "", nettingHost: "", claudePath: "" }), save: async (s: unknown) => s },
    snap: { take: vi.fn(), onTaken: () => () => undefined },
    engine: { status: async () => ({ route: "claude", detail: "d" }), ask },
  };
  return { ask };
}
const chat = () => within(screen.getByRole("complementary", { name: "Chat" }));
const button = () => chat().getByRole("button", { name: /^Character:/ });
const open = () => {
  fireEvent.click(button());
  return chat().getByRole("listbox", { name: "Character" });
};
const options = () => within(chat().getByRole("listbox", { name: "Character" })).getAllByRole("option");
const choose = (name: RegExp) => {
  open();
  fireEvent.click(options().find((o) => name.test(o.textContent ?? ""))!);
};
const key = (k: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key: k });
const ready = () => waitFor(() => expect(screen.getByTestId("status-engine").textContent).toBe("Engine: Claude (this PC)"));
const send = (q: string) => {
  fireEvent.change(screen.getByRole("textbox", { name: "Message" }), { target: { value: q } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
};
const prompts = (ask: ReturnType<typeof desktop>["ask"]) => ask.mock.calls.map((c) => (c[0] as { prompt: string }).prompt);
const tags = () => chat().getAllByTestId("msg-character").map((e) => e.textContent?.trim());

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  delete (window as unknown as { frag?: unknown }).frag;
});

describe("the picker: order, icons, disabled entries", () => {
  it("shows the active character (Frag on first run) on a button with its inline icon and name", () => {
    render(<App />);
    const b = button();
    expect(b.getAttribute("aria-label")).toBe("Character: Frag");
    expect(b.getAttribute("aria-haspopup")).toBe("listbox");
    expect(b.getAttribute("aria-expanded")).toBe("false");
    expect(b.textContent).toContain("Frag");
    expect(b.querySelector("svg")).not.toBeNull();
    expect(chat().queryByRole("listbox")).toBeNull();
  });

  it("opens a listbox named Character: Frag, Thud, Batter, Quiver in that order", () => {
    render(<App />);
    const list = open();
    expect(button().getAttribute("aria-expanded")).toBe("true");
    const o = within(list).getAllByRole("option");
    expect(o).toHaveLength(4);
    expect(o.map((x) => /Frag|Thud|Batter|Quiver/.exec(x.textContent ?? "")?.[0])).toEqual(["Frag", "Thud", "Batter", "Quiver"]);
    expect(o[0].getAttribute("aria-selected")).toBe("true");
    for (const x of o.slice(1)) expect(x.getAttribute("aria-selected")).not.toBe("true");
  });

  it("Frag and Thud can be chosen; Batter and Quiver are shown disabled and say off", () => {
    render(<App />);
    open();
    const [frag, thud, batter, quiver] = options();
    for (const x of [frag, thud]) {
      expect(x.getAttribute("aria-disabled")).not.toBe("true");
      expect(x.textContent).not.toMatch(/\boff\b/i);
    }
    for (const x of [batter, quiver]) {
      expect(x.getAttribute("aria-disabled")).toBe("true");
      expect(x.textContent).toMatch(/\boff\b/i);
    }
  });

  it("every entry carries its pack's icon.svg inline (Thud's is the olive copy), never redrawn", () => {
    render(<App />);
    open();
    const o = options();
    ["frag", "thud", "batter", "quiver"].forEach((id, i) => {
      expect(o[i].querySelector("svg"), id).not.toBeNull();
      expect(o[i].innerHTML, id).toContain(fingerprint(id));
    });
    expect(pack("thud").icon).toContain("#6C7464");
    expect(options()[1].innerHTML).toContain("#6C7464");
    expect(options()[0].innerHTML).not.toContain("#6C7464");
  });

  it("choosing a disabled entry does nothing: the list stays open and the character is unchanged", () => {
    render(<App />);
    open();
    fireEvent.click(options()[2]);
    expect(chat().getByRole("listbox", { name: "Character" })).toBeTruthy();
    expect(button().getAttribute("aria-label")).toBe("Character: Frag");
    expect(localStorage.getItem(KEY)).not.toBe("batter");
  });

  it("choosing Thud closes the list, shows Thud with its icon on the button and marks it selected", () => {
    render(<App />);
    choose(/Thud/);
    expect(chat().queryByRole("listbox")).toBeNull();
    expect(button().getAttribute("aria-label")).toBe("Character: Thud");
    expect(button().innerHTML).toContain(fingerprint("thud"));
    open();
    expect(options()[1].getAttribute("aria-selected")).toBe("true");
    expect(options()[0].getAttribute("aria-selected")).not.toBe("true");
  });

  it("works with AI off (no desktop bridge): no Send, the picker still changes and remembers the character", () => {
    render(<App />);
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    choose(/Thud/);
    expect(button().getAttribute("aria-label")).toBe("Character: Thud");
    expect(localStorage.getItem(KEY)).toBe("thud");
  });
});

describe("keyboard", () => {
  it("opens on the active option; arrows move and stop at the ends; Enter chooses; focus returns to the button", () => {
    render(<App />);
    open();
    const o = options();
    expect(document.activeElement === o[0] || o[0].id === document.activeElement?.getAttribute("aria-activedescendant")).toBe(true);
    key("ArrowDown");
    key("ArrowDown");
    key("ArrowUp"); // Frag -> Thud -> Batter -> Thud
    key("Enter");
    expect(chat().queryByRole("listbox")).toBeNull();
    expect(button().getAttribute("aria-label")).toBe("Character: Thud");
    expect(document.activeElement).toBe(button());
  });

  it("ArrowUp at the first entry stays on Frag; Space chooses", () => {
    render(<App />);
    open();
    key("ArrowDown"); // Thud
    key(" ");
    expect(button().getAttribute("aria-label")).toBe("Character: Thud");
    open();
    key("ArrowUp"); // Frag
    key("ArrowUp"); // stays
    key("Enter");
    expect(button().getAttribute("aria-label")).toBe("Character: Frag");
  });

  it("Enter on a disabled entry chooses nothing and the list stays open", () => {
    render(<App />);
    open();
    for (let i = 0; i < 6; i++) key("ArrowDown"); // to the last entry, Quiver
    key("Enter");
    expect(chat().getByRole("listbox", { name: "Character" })).toBeTruthy();
    expect(button().getAttribute("aria-label")).toBe("Character: Frag");
  });

  it("Escape closes without choosing and returns focus to the button", () => {
    render(<App />);
    open();
    key("ArrowDown");
    key("Escape");
    expect(chat().queryByRole("listbox")).toBeNull();
    expect(button().getAttribute("aria-label")).toBe("Character: Frag");
    expect(button().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(button());
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});

describe("remembered per PC (Local): localStorage frag.character", () => {
  it("first run is Frag and nothing is stored until a choice is made", () => {
    render(<App />);
    expect(button().getAttribute("aria-label")).toBe("Character: Frag");
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("a choice is stored as the pack id and restored on the next start", () => {
    render(<App />);
    choose(/Thud/);
    expect(localStorage.getItem(KEY)).toBe("thud");
    cleanup();
    render(<App />);
    expect(button().getAttribute("aria-label")).toBe("Character: Thud");
    choose(/Frag/);
    expect(localStorage.getItem(KEY)).toBe("frag");
  });

  it.each([["batter"], ["quiver"], ["nope"], [""], ["THUD "]])("an unknown or disabled stored id (%j) falls back to Frag", (id) => {
    localStorage.setItem(KEY, id);
    render(<App />);
    expect(button().getAttribute("aria-label")).toBe("Character: Frag");
  });

  it("a localStorage that throws does not break the picker (Frag, and the choice still applies this session)", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    render(<App />);
    expect(button().getAttribute("aria-label")).toBe("Character: Frag");
    choose(/Thud/);
    expect(button().getAttribute("aria-label")).toBe("Character: Thud");
  });
});

describe("messages and thread", () => {
  it("each Frag message is tagged with the character that wrote it, earlier tags stay, and the thread is not reset", async () => {
    desktop();
    render(<App />);
    await ready();
    send("One?");
    await chat().findByText("Answer 1.");
    expect(tags()).toEqual(["Frag"]);
    choose(/Thud/);
    // the switch alone changes nothing in the thread, not even the earlier tag
    expect(chat().getByText("One?")).toBeTruthy();
    expect(chat().getByText("Answer 1.")).toBeTruthy();
    expect(tags()).toEqual(["Frag"]);
    send("Two?");
    expect(tags()).toEqual(["Frag", "Thud"]); // the pending answer is tagged already
    await chat().findByText("Answer 2.");
    choose(/Frag/);
    send("Three?");
    await chat().findByText("Answer 3.");
    expect(tags()).toEqual(["Frag", "Thud", "Frag"]);
    expect(chat().getAllByTestId("msg-grant").map((e) => e.textContent)).toEqual(["One?", "Two?", "Three?"]);
    expect(chat().getByText("Answer 1.")).toBeTruthy();
    expect(chat().getByText("Answer 2.")).toBeTruthy();
  });

  it("a restored Thud choice tags the first answer Thud", async () => {
    localStorage.setItem(KEY, "thud");
    desktop();
    render(<App />);
    await ready();
    send("Hi?");
    await chat().findByText("Answer 1.");
    expect(tags()).toEqual(["Thud"]);
  });
});

describe("the prompt the engine receives", () => {
  it("Frag on first run: no character voice and nothing of Thud", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    send("Q1?");
    await chat().findByText("Answer 1.");
    const p = prompts(d.ask)[0];
    expect(p).toContain(NO_CHARACTER_VOICE);
    expect(p).not.toContain(characterLayer(pack("thud")));
    expect(p).not.toMatch(/octopus/i);
  });

  it("Thud: shared rules, then Thud's character layer, then the subject notes, then the question last", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    choose(/Thud/);
    send("Q1?");
    await chat().findByText("Answer 1.");
    const p = prompts(d.ask)[0];
    const layer = characterLayer(pack("thud"));
    expect(layer).toMatch(/Thud/);
    expect(p.startsWith(SHARED_RULES)).toBe(true);
    expect(p).toContain(layer);
    expect(p).not.toContain(NO_CHARACTER_VOICE);
    const at = (s: string) => p.indexOf(s);
    expect(at(SHARED_RULES)).toBeLessThan(at(layer));
    expect(at(layer)).toBeLessThan(at(getSubject("general").promptNotes));
    expect(p.trimEnd().endsWith("Q1?")).toBe(true);
  });

  it("switching Thud -> Frag in the same thread sends 'no character voice', none of Thud's layer, and keeps the history (R11)", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    choose(/Thud/);
    send("Q1?");
    await chat().findByText("Answer 1.");
    choose(/Frag/);
    send("Q2?");
    await chat().findByText("Answer 2.");
    const [first, second] = prompts(d.ask);
    expect(first).toContain(characterLayer(pack("thud")));
    expect(second).toContain(NO_CHARACTER_VOICE);
    expect(second).not.toContain(characterLayer(pack("thud")));
    expect(second).toContain("Q1?");
    expect(second).toContain("Answer 1.");
    expect(second.trimEnd().endsWith("Q2?")).toBe(true);
  });

  it("switching Frag -> Thud mid-thread sends Thud's layer from the next question on", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    send("Q1?");
    await chat().findByText("Answer 1.");
    choose(/Thud/);
    await act(async () => undefined);
    send("Q2?");
    await chat().findByText("Answer 2.");
    const [first, second] = prompts(d.ask);
    expect(first).toContain(NO_CHARACTER_VOICE);
    expect(second).toContain(characterLayer(pack("thud")));
    expect(second).not.toContain(NO_CHARACTER_VOICE);
  });
});
