// T6 (Lydia, written before the code): the Ask panel: structured answer, subject picker, Share / Make local.
//
// Contract for Hrongar (Coder), src/chat/chat.ts and ChatPanel.tsx (no new dependency; there is no Markdown renderer in the app, so the
// answer is shown as plain text (A); if you add a tiny one, plain sentences must still show exactly as given):
//   Message gains optional fields: seen?: string[]; assumed?: string[]; characterId?: string; subjectId?: string; imagePath?: string
//     (imagePath = the shot's capture path, the thumbnail's file; `image` stays the data: URL for display).
//   Engine = (question, history, attachment?, options?: { subjectId: string; characterId: string }) =>
//            Promise<string | { answer: string; seen: string[]; assumed: string[] }>     (a plain string = answer with no lists)
//   ChatPanelProps gains:
//     character?: { id: string; name: string }            default { id: "frag", name: "Frag" } (the pack; "Frag" for now)
//     initialMessages?: Message[]                         the thread's messages at mount (restore); read once
//     onMessages?: (messages: readonly Message[]) => void called after every change of the list (pending included)
//     scope?: "local" | "shared"                           default "local"
//     onShare?: (options: { includeShots: boolean }) => void
//     onMakeLocal?: () => void
//   A Frag message (answered) shows, inside <div data-testid="msg-frag">:
//     - the answer text in a <p>;
//     - <span data-testid="msg-character">{character.name}</span> (with the mark, as now);
//     - <section data-testid="msg-seen"> with the heading text "Seen" and one <li> per item; omitted when `seen` is empty or absent;
//     - <section data-testid="msg-assumed"> likewise with "Assumed"; omitted when empty or absent;
//     - <figure data-testid="msg-shot"> with an <img src={the shot's data URL}> and the shot's name as visible caption text
//       ("Shot 2 · 10:23:03 AM") when the question carried a shot or photo; none when nothing was in the viewing area.
//     Stored on the Frag message: seen, assumed, characterId, subjectId, image, imageName, imagePath. The Grant message keeps its
//     thumbnail (image, imageName) and also gets imagePath and subjectId.
//   Subject picker above the message box: <select aria-label="Subject"> (visible label text "Subject") with the options, in order,
//     General, CAD, PLC/automation, Windows/software, Documents (the names of src/frag/subjects.ts; values are the subject ids);
//     default General; stays enabled when AI is off (A). The value at Send time is passed to the engine in options.subjectId and
//     stored as subjectId on both messages of the pair.
//   Ctrl+Shift+F (any focus in the app window, key "F" or code "KeyF", with ctrl or meta) focuses the Message box of the chat in
//     front (not a hidden one) and prevents the browser default (A).
//   Chat header (the prototype's .chathead, between the word Frag and Collapse): scope "local": <button>Share</button>; click opens
//     <div role="dialog" aria-label="Include shots?"> with the visible question "Include shots?", the buttons "Text only"
//     (focused when it opens, the default) and "Include shots". "Text only" calls onShare({ includeShots: false }), "Include shots"
//     calls onShare({ includeShots: true }); either closes the dialog. Escape closes it and calls nothing. scope "shared": the
//     Share button is replaced by <button>Make local</button> that calls onMakeLocal() (no dialog).
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { addMessage, type Message } from "./chat";
import { ChatPanel } from "./ChatPanel";

afterEach(cleanup);

const box = () => screen.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement;
const send = () => screen.getByRole("button", { name: "Send" }) as HTMLButtonElement;
const ask = (q: string) => {
  fireEvent.change(box(), { target: { value: q } });
  fireEvent.click(send());
};
const shot = { dataUrl: "data:image/png;base64,S2", name: "Shot 2 · 10:23:03 AM", kind: "shot" as const, path: "/ud/Local/captures/snap-2.png" };
const lastList = (f: ReturnType<typeof vi.fn>) => f.mock.calls[f.mock.calls.length - 1][0] as Message[];
const structured = { answer: "It is the Frag window.", seen: ["the Frag window", "an empty viewing area"], assumed: ["this is a test run"] };

describe("the answer (T6 item 1)", () => {
  it("shows the text, the Seen and Assumed lists, the shot thumbnail labelled with its name, and the character", async () => {
    render(<ChatPanel engine={vi.fn().mockResolvedValue(structured)} viewing={shot} />);
    ask("What is open?");
    const msg = await screen.findByTestId("msg-frag");
    await waitFor(() => expect(within(msg).getByText("It is the Frag window.")).toBeTruthy());
    const seen = within(msg).getByTestId("msg-seen");
    expect(within(seen).getByText("Seen")).toBeTruthy();
    expect(within(seen).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["the Frag window", "an empty viewing area"]);
    const assumed = within(msg).getByTestId("msg-assumed");
    expect(within(assumed).getByText("Assumed")).toBeTruthy();
    expect(within(assumed).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["this is a test run"]);
    const fig = within(msg).getByTestId("msg-shot");
    expect(fig.querySelector("img")?.getAttribute("src")).toBe(shot.dataUrl);
    expect(within(fig).getByText(shot.name)).toBeTruthy();
    expect(within(msg).getByTestId("msg-character").textContent).toBe("Frag");
  });

  it("omits an empty Assumed (or Seen) list; a plain string answer shows no lists", async () => {
    render(<ChatPanel engine={vi.fn().mockResolvedValueOnce({ answer: "Only seen.", seen: ["a window"], assumed: [] }).mockResolvedValueOnce("Just text.")} viewing={shot} />);
    ask("one");
    await screen.findByText("Only seen.");
    const first = screen.getAllByTestId("msg-frag")[0];
    expect(within(first).getByTestId("msg-seen")).toBeTruthy();
    expect(within(first).queryByTestId("msg-assumed")).toBeNull();
    ask("two");
    await screen.findByText("Just text.");
    const second = screen.getAllByTestId("msg-frag")[1];
    expect(within(second).queryByTestId("msg-seen")).toBeNull();
    expect(within(second).queryByTestId("msg-assumed")).toBeNull();
  });

  it("with nothing in the viewing area there is no thumbnail on the answer", async () => {
    render(<ChatPanel engine={vi.fn().mockResolvedValue(structured)} />);
    ask("hello");
    const msg = await screen.findByTestId("msg-frag");
    await waitFor(() => expect(within(msg).getByText("It is the Frag window.")).toBeTruthy());
    expect(within(msg).queryByTestId("msg-shot")).toBeNull();
  });

  it("the character is the pack's name, and its id is stored", async () => {
    const onMessages = vi.fn();
    render(<ChatPanel engine={vi.fn().mockResolvedValue(structured)} character={{ id: "thud", name: "Thud" }} onMessages={onMessages} />);
    ask("hi");
    await waitFor(() => expect(within(screen.getByTestId("msg-frag")).getByTestId("msg-character").textContent).toBe("Thud"));
    const last = lastList(onMessages);
    expect(last[1]).toMatchObject({ role: "frag", characterId: "thud" });
  });

  it("stores seen, assumed, characterId, subjectId and the shot (image, imageName, imagePath) on Frag's message, and the question's shot on Grant's", async () => {
    const onMessages = vi.fn();
    render(<ChatPanel engine={vi.fn().mockResolvedValue(structured)} viewing={shot} onMessages={onMessages} />);
    ask("What is open?");
    await screen.findByText("It is the Frag window.");
    const list = lastList(onMessages);
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ role: "grant", text: "What is open?", image: shot.dataUrl, imageName: shot.name, imagePath: shot.path, subjectId: "general" });
    expect(list[1]).toMatchObject({
      role: "frag",
      text: "It is the Frag window.",
      pending: false,
      seen: structured.seen,
      assumed: structured.assumed,
      characterId: "frag",
      subjectId: "general",
      image: shot.dataUrl,
      imageName: shot.name,
      imagePath: shot.path,
    });
  });

  it("an engine error is still shown as the error, with no lists", async () => {
    render(<ChatPanel engine={vi.fn().mockRejectedValue(new Error("Claude is over the limit for now."))} viewing={shot} />);
    ask("q");
    await screen.findByText("Claude is over the limit for now.");
    const msg = screen.getByTestId("msg-frag");
    expect(msg.className).toContain("err");
    expect(within(msg).queryByTestId("msg-seen")).toBeNull();
  });

  it("restores initialMessages (with their lists) and the next question carries them as history", async () => {
    const restored: Message[] = [
      { id: "m1", role: "grant", text: "Earlier?", at: 1, subjectId: "cad" },
      { id: "m2", role: "frag", text: "Earlier answer.", at: 2, seen: ["a drawing"], assumed: [], characterId: "frag", subjectId: "cad", image: shot.dataUrl, imageName: shot.name },
    ];
    const engine = vi.fn().mockResolvedValue("Next.");
    render(<ChatPanel engine={engine} initialMessages={restored} />);
    expect(screen.getByText("Earlier answer.")).toBeTruthy();
    expect(within(screen.getByTestId("msg-seen")).getByText("a drawing")).toBeTruthy();
    ask("And now?");
    await screen.findByText("Next.");
    expect((engine.mock.calls[0][1] as Message[]).map((m) => m.text)).toEqual(["Earlier?", "Earlier answer."]);
  });

  it("chat.ts: addMessage accepts the new fields", () => {
    const m = addMessage([], "frag", "x", { seen: ["a"], assumed: ["b"], characterId: "frag", subjectId: "cad", imagePath: "/p.png" });
    expect(m[0]).toMatchObject({ seen: ["a"], assumed: ["b"], characterId: "frag", subjectId: "cad", imagePath: "/p.png" });
  });
});

describe("the subject picker (T6 item 2)", () => {
  it("is labelled Subject, defaults to General and lists the five subjects in order", () => {
    render(<ChatPanel engine={vi.fn()} />);
    const sel = screen.getByLabelText("Subject") as HTMLSelectElement;
    expect(sel.tagName).toBe("SELECT");
    expect([...sel.options].map((o) => o.textContent)).toEqual(["General", "CAD", "PLC/automation", "Windows/software", "Documents"]);
    expect(sel.selectedOptions[0].textContent).toBe("General");
    // it sits above the message box
    expect(sel.compareDocumentPosition(box()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("the chosen subject goes to the engine and onto both messages; it stays chosen for the next question", async () => {
    const engine = vi.fn().mockResolvedValue("ok");
    const onMessages = vi.fn();
    render(<ChatPanel engine={engine} onMessages={onMessages} />);
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "plc" } });
    ask("What rung is this?");
    await screen.findByText("ok");
    expect(engine.mock.calls[0][3]).toEqual({ subjectId: "plc", characterId: "frag" });
    expect((screen.getByLabelText("Subject") as HTMLSelectElement).selectedOptions[0].textContent).toBe("PLC/automation");
    const list = lastList(onMessages);
    expect(list.map((m) => m.subjectId)).toEqual(["plc", "plc"]);
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "documents" } });
    ask("Second");
    await waitFor(() => expect(engine).toHaveBeenCalledTimes(2));
    expect(engine.mock.calls[1][3]).toMatchObject({ subjectId: "documents" });
  });

  it("the default question goes out as General", async () => {
    const engine = vi.fn().mockResolvedValue("ok");
    render(<ChatPanel engine={engine} />);
    ask("q");
    await screen.findByText("ok");
    expect(engine.mock.calls[0][3]).toMatchObject({ subjectId: "general" });
  });

  it("is still there when AI is off", () => {
    render(<ChatPanel aiOff />);
    expect((screen.getByLabelText("Subject") as HTMLSelectElement).disabled).toBe(false);
  });
});

describe("Ctrl+Shift+F (T6 item 2)", () => {
  it("focuses the message box and prevents the default", () => {
    render(<ChatPanel engine={vi.fn()} />);
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).not.toBe(box());
    const notCancelled = fireEvent.keyDown(document.body, { key: "F", code: "KeyF", ctrlKey: true, shiftKey: true });
    expect(document.activeElement).toBe(box());
    expect(notCancelled).toBe(false);
  });

  it("works from another control, and plain Ctrl+F or Shift+F do nothing", () => {
    render(<ChatPanel engine={vi.fn()} />);
    const sel = screen.getByLabelText("Subject");
    sel.focus();
    fireEvent.keyDown(sel, { key: "F", code: "KeyF", ctrlKey: true, shiftKey: true });
    expect(document.activeElement).toBe(box());
    sel.focus();
    fireEvent.keyDown(sel, { key: "f", code: "KeyF", ctrlKey: true });
    fireEvent.keyDown(sel, { key: "F", code: "KeyF", shiftKey: true });
    expect(document.activeElement).toBe(sel);
  });

  it("a hidden chat does not take the focus", () => {
    render(<ChatPanel engine={vi.fn()} hidden />);
    fireEvent.keyDown(document.body, { key: "F", code: "KeyF", ctrlKey: true, shiftKey: true });
    expect(document.activeElement).not.toBe(screen.getByRole("textbox", { name: "Message", hidden: true }));
  });
});

describe("Share and Make local in the chat header (T6 item 5)", () => {
  it("Share asks Include shots? with Text only focused first; Text only shares without shots", () => {
    const onShare = vi.fn();
    render(<ChatPanel engine={vi.fn()} onShare={onShare} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    const dlg = screen.getByRole("dialog", { name: "Include shots?" });
    expect(within(dlg).getByText("Include shots?")).toBeTruthy();
    expect(document.activeElement).toBe(within(dlg).getByRole("button", { name: "Text only" }));
    expect(onShare).not.toHaveBeenCalled();
    fireEvent.click(within(dlg).getByRole("button", { name: "Text only" }));
    expect(onShare).toHaveBeenCalledOnce();
    expect(onShare).toHaveBeenCalledWith({ includeShots: false });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Include shots shares with them", () => {
    const onShare = vi.fn();
    render(<ChatPanel engine={vi.fn()} onShare={onShare} />);
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Include shots" }));
    expect(onShare).toHaveBeenCalledWith({ includeShots: true });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Escape closes the question and shares nothing", () => {
    const onShare = vi.fn();
    render(<ChatPanel engine={vi.fn()} onShare={onShare} />);
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onShare).not.toHaveBeenCalled();
  });

  it("a shared thread shows Make local instead of Share, and Make local calls onMakeLocal without asking", () => {
    const onMakeLocal = vi.fn();
    render(<ChatPanel engine={vi.fn()} scope="shared" onShare={vi.fn()} onMakeLocal={onMakeLocal} />);
    expect(screen.queryByRole("button", { name: "Share" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Make local" }));
    expect(onMakeLocal).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a local thread has Share and no Make local", () => {
    render(<ChatPanel engine={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Share" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Make local" })).toBeNull();
  });
});
