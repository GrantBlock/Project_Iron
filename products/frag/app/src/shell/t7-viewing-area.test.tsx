// T7 part A (Lydia, written before the code): the viewing area opens files and web pages. "Open file" (image, PDF, Markdown) and
// "Open web page" (URL dialog, http/https only) sit in the viewing area's bar beside Take shot and Add photo (D13). The opened item
// joins the session strip like a photo and is shown; Frag sees it with every question. Never captures other apps' windows.
//
// Contract for Hrongar (Coder): src/session/SessionView.tsx, session.ts, src/shell/Shell.tsx, src/native/bridge.ts, ipc.ts, electron/.
//   Bar (same `.vbar` as Take shot / Add photo): buttons "Open file" and "Open web page".
//   Open file: a hidden <input type="file" data-testid="file-input"> whose `accept` names image/*, .pdf and .md. A picked file becomes a
//     session item { kind: "file", name: `File · ${fileName}` }, put last in the strip and shown (status-view, strip button, "Frag sees:").
//     The stage shows it: an image as <img alt=name>; Markdown as text in data-testid="doc-markdown" (plain text is enough, A: no
//     renderer, no new dependency); a PDF in data-testid="doc-pdf" (desktop app only). Anything else (.zip, .exe, ...) is refused with
//     the error notice "Open file takes images, PDF and Markdown only." and no item. Browser build (no window.frag): images and
//     Markdown work; a PDF is refused with a notice that says PDF and "desktop app" (A).
//   Open web page: opens a dialog (role "dialog", name "Open web page", the textbox focused) with a textbox "Web address" and buttons
//     "Open" and "Cancel"; Escape cancels. Only http: and https: addresses are accepted. Anything else (javascript:, file:, ftp:, data:,
//     not a URL) leaves the dialog open with an element role="alert" whose text mentions http. An accepted address closes the dialog and
//     adds { kind: "page", name: `Page · ${hostname}` }; the stage shows data-testid="page-frame": an <iframe src=url> with a `sandbox`
//     attribute (A, browser build and fallback; the desktop app may show the page its own way, but keeps data-testid="page-frame").
//   Types: SessionItem.kind and chat Attachment.kind become "shot" | "photo" | "file" | "page".
//   Bridge (desktop only): window.frag.view.capture(req): Promise<{ path: string }> (bridge.ts VIEW channel "frag:view-capture", preload,
//     ipc.ts, main.cjs). req = { kind: "file" | "page"; name: string; dataUrl?: string (an image file's bytes); url?: string (a page);
//     rect?: { x, y, width, height } (the stage's rect in CSS px) }: no other key, and in particular no screen, display or window source.
//     `path` is a PNG inside <user data>/Local/captures: an image file is written there, a PDF / Markdown file / web page is captured with
//     webContents.capturePage(rect) of Frag's own window (or a hidden page for a URL; Hrongar decides, A). The renderer calls capture
//     when the item is shown and keeps `path` on the item. Never desktopCapturer, never another app's window.
//   A question about the shown item goes to engine.ask with { prompt, imagePath: item.path }; the prompt's viewing-area line names the
//     item (File · … / Page · …) and no longer says the image does not come with the question. If capture rejects, the error shows as an
//     error notice, the item stays shown, and the question goes without imagePath.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";

const SETTINGS = { mode: "host", port: 3700, host: "", nettingHost: "", claudePath: "" };
const ANSWER = { answer: "It is a pump manual.", seen: ["a page"], assumed: [] };
// A made-up sample (no customer data): 1x1 PNG.
const PNG_BYTES = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
const png = (name = "sample-screen.png") => new File([PNG_BYTES], name, { type: "image/png" });
const markdown = (name = "notes.md") => new File(["# Pump check\n\nTorque is 40 Nm on the sample bracket.\n"], name, { type: "text/markdown" });
const pdf = (name = "manual.pdf") => new File(["%PDF-1.4 sample"], name, { type: "application/pdf" });

function desktop(opts: { captureFails?: boolean } = {}) {
  const ask = vi.fn(async (...args: unknown[]) => (void args, ANSWER));
  let n = 0;
  const capture = vi.fn(async (req: unknown) => {
    void req;
    if (opts.captureFails) throw new Error("Could not capture the viewing area. Try again.");
    return { path: `/ud/Local/captures/view-${++n}.png` };
  });
  const take = vi.fn();
  (window as unknown as { frag: unknown }).frag = {
    settings: { get: async () => SETTINGS, save: async (s: unknown) => s },
    snap: { take, onTaken: () => () => undefined },
    engine: { status: async () => ({ route: "claude", detail: "d" }), ask },
    threads: { save: async (t: unknown) => t, list: async () => [] },
    view: { capture },
  };
  return { ask, capture, take };
}
const chat = () => within(screen.getByRole("complementary", { name: "Chat" }));
const ready = () => waitFor(() => expect(screen.getByTestId("status-engine").textContent).toBe("Engine: Claude (this PC)"));
const pick = (testId: string, file: File) => fireEvent.change(screen.getByTestId(testId), { target: { files: [file] } });
const openFile = (file: File) => pick("file-input", file);
const openPage = (url: string) => {
  fireEvent.click(screen.getByRole("button", { name: "Open web page" }));
  const dlg = screen.getByRole("dialog", { name: "Open web page" });
  fireEvent.change(within(dlg).getByRole("textbox", { name: "Web address" }), { target: { value: url } });
  fireEvent.click(within(dlg).getByRole("button", { name: "Open" }));
};
const sends = async (q: string) => {
  fireEvent.change(chat().getByRole("textbox", { name: "Message" }), { target: { value: q } });
  fireEvent.click(chat().getByRole("button", { name: "Send" }));
  await waitFor(() => expect(chat().getByText(ANSWER.answer)).toBeTruthy());
};

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete (window as unknown as { frag?: unknown }).frag;
});

describe("the bar", () => {
  it("Open file and Open web page sit beside Take shot and Add photo", () => {
    render(<App />);
    const bar = screen.getByRole("button", { name: "Take shot" }).closest(".vbar")!;
    for (const name of ["Add photo", "Open file", "Open web page"]) expect(within(bar as HTMLElement).getByRole("button", { name })).toBeTruthy();
    const accept = screen.getByTestId("file-input").getAttribute("accept") ?? "";
    expect(accept).toMatch(/image\//);
    expect(accept).toMatch(/\.pdf/);
    expect(accept).toMatch(/\.md/);
  });
});

describe("Open file (browser build)", () => {
  it("an image joins the strip as a file, is shown, and Frag sees it", async () => {
    render(<App />);
    openFile(png());
    await waitFor(() => expect(screen.getByTestId("status-view").textContent).toBe("Session 1 · File · sample-screen.png"));
    expect(within(screen.getByTestId("stage")).getByRole("img", { name: "File · sample-screen.png" })).toBeTruthy();
    expect(within(screen.getByRole("list", { name: /in this session/i })).getByRole("listitem", { name: /File · sample-screen\.png/ })).toBeTruthy();
    expect(screen.getByTestId("sees").textContent).toBe("Frag sees: File · sample-screen.png");
  });

  it("Markdown shows its text in the viewing area", async () => {
    render(<App />);
    openFile(markdown());
    await waitFor(() => expect(screen.getByTestId("doc-markdown").textContent).toContain("Pump check"));
    expect(screen.getByTestId("doc-markdown").textContent).toContain("Torque is 40 Nm");
    expect(screen.getByTestId("status-view").textContent).toBe("Session 1 · File · notes.md");
  });

  it("a PDF needs the desktop app: refused with a notice, no item", async () => {
    render(<App />);
    openFile(pdf());
    const note = await screen.findByTestId("notice");
    expect(note.textContent).toMatch(/PDF[^]*desktop app/i);
    expect(screen.getByTestId("status-view").textContent).toBe("Session 1 · No shots");
    expect(screen.queryByTestId("doc-pdf")).toBeNull();
  });

  it("anything else is refused: no item", async () => {
    render(<App />);
    openFile(new File(["PK"], "archive.zip", { type: "application/zip" }));
    expect((await screen.findByTestId("notice")).textContent).toMatch(/^Open file takes images, PDF and Markdown only\./);
    expect(screen.getByTestId("status-view").textContent).toBe("Session 1 · No shots");
  });

  it("each opened item is added to the end and shown; earlier items stay in the strip", async () => {
    render(<App />);
    openFile(png("a.png"));
    await waitFor(() => expect(screen.getByTestId("status-view").textContent).toBe("Session 1 · File · a.png"));
    openFile(markdown("b.md"));
    await waitFor(() => expect(screen.getByTestId("status-view").textContent).toBe("Session 1 · File · b.md"));
    const names = within(screen.getByRole("list", { name: /in this session/i }))
      .getAllByRole("listitem")
      .map((x) => x.textContent);
    expect(names).toEqual([expect.stringContaining("b.md"), expect.stringContaining("a.png")]); // newest first, as the strip is
  });
});

describe("Open web page", () => {
  it("opens a dialog with the address box focused; Cancel and Escape close it", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Open web page" }));
    const dlg = screen.getByRole("dialog", { name: "Open web page" });
    expect(document.activeElement).toBe(within(dlg).getByRole("textbox", { name: "Web address" }));
    fireEvent.click(within(dlg).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open web page" }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByTestId("status-view").textContent).toBe("Session 1 · No shots");
  });

  it.each(["javascript:alert(1)", "file:///etc/passwd", "ftp://example.com/x", "data:text/html,<b>x</b>", "not a url", ""])("refuses %j: the dialog stays open with a reason, no item", (bad) => {
    render(<App />);
    openPage(bad);
    const dlg = screen.getByRole("dialog", { name: "Open web page" });
    expect(within(dlg).getByRole("alert").textContent).toMatch(/http/i);
    expect(screen.getByTestId("status-view").textContent).toBe("Session 1 · No shots");
    expect(screen.queryByTestId("page-frame")).toBeNull();
  });

  it.each(["https://example.com/docs/pump.html", "http://example.com/docs/pump.html"])("%s opens in a sandboxed frame and joins the strip as a page", (url) => {
    render(<App />);
    openPage(url);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByTestId("status-view").textContent).toBe("Session 1 · Page · example.com");
    const frame = screen.getByTestId("page-frame");
    expect(frame.getAttribute("src")).toBe(url);
    expect(frame.hasAttribute("sandbox")).toBe(true);
    expect(screen.getByTestId("sees").textContent).toBe("Frag sees: Page · example.com");
  });
});

describe("Frag sees the opened item (desktop app)", () => {
  it("an image file: capture is asked for it, and the question carries an imagePath inside Local/captures", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    openFile(png());
    await waitFor(() => expect(d.capture).toHaveBeenCalledTimes(1));
    expect(d.capture.mock.calls[0][0]).toMatchObject({ kind: "file", name: "sample-screen.png" });
    await sends("What is this?");
    const req = d.ask.mock.calls[0][0] as { prompt: string; imagePath?: string };
    expect(req.imagePath).toBe("/ud/Local/captures/view-1.png");
    expect(req.prompt).toContain("File · sample-screen.png");
    expect(req.prompt).not.toMatch(/does not come with this question/);
    expect(chat().getByTestId("msg-grant").textContent).not.toMatch(/was not sent/);
  });

  it("a PDF is shown (doc-pdf) and captured with the stage's rect; the question carries the capture", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    openFile(pdf());
    await waitFor(() => expect(screen.getByTestId("doc-pdf")).toBeTruthy());
    await waitFor(() => expect(d.capture).toHaveBeenCalledTimes(1));
    const req = d.capture.mock.calls[0][0] as { kind: string; name: string; rect: Record<string, unknown> };
    expect(req).toMatchObject({ kind: "file", name: "manual.pdf" });
    for (const k of ["x", "y", "width", "height"]) expect(typeof req.rect[k]).toBe("number");
    await sends("Which page has the torque table?");
    expect(d.ask).toHaveBeenCalledWith(expect.objectContaining({ imagePath: "/ud/Local/captures/view-1.png" }));
  });

  it("Markdown is captured too", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    openFile(markdown());
    await waitFor(() => expect(screen.getByTestId("doc-markdown")).toBeTruthy());
    await waitFor(() => expect(d.capture).toHaveBeenCalledTimes(1));
    await sends("Summarise");
    expect(d.ask).toHaveBeenCalledWith(expect.objectContaining({ imagePath: "/ud/Local/captures/view-1.png" }));
  });

  it("a web page is captured by its address, and the question carries the capture", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    openPage("https://example.com/docs/pump.html");
    await waitFor(() => expect(screen.getByTestId("page-frame")).toBeTruthy());
    await waitFor(() => expect(d.capture).toHaveBeenCalledTimes(1));
    expect(d.capture.mock.calls[0][0]).toMatchObject({ kind: "page", name: "example.com", url: "https://example.com/docs/pump.html" });
    await sends("What does this page say?");
    const req = d.ask.mock.calls[0][0] as { prompt: string; imagePath?: string };
    expect(req.imagePath).toBe("/ud/Local/captures/view-1.png");
    expect(req.prompt).toContain("Page · example.com");
  });

  it("the capture request names no screen, display or window source, and Take shot is never used", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    openFile(png());
    openPage("https://example.com/");
    await waitFor(() => expect(d.capture).toHaveBeenCalledTimes(2));
    for (const [req] of d.capture.mock.calls) {
      expect(Object.keys(req as object).every((k) => ["kind", "name", "dataUrl", "url", "rect"].includes(k))).toBe(true);
    }
    expect(d.take).not.toHaveBeenCalled();
  });

  it("a capture that fails shows its message, keeps the item, and the question goes without a picture", async () => {
    const d = desktop({ captureFails: true });
    render(<App />);
    await ready();
    openFile(markdown());
    expect((await screen.findByTestId("notice")).textContent).toBe("Could not capture the viewing area. Try again.");
    expect(screen.getByTestId("status-view").textContent).toBe("Session 1 · File · notes.md");
    await sends("Summarise");
    expect((d.ask.mock.calls[0][0] as { imagePath?: string }).imagePath).toBeUndefined();
  });
});
