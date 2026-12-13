// T4 review round 1 (Hrongar): Settings → Collide folders starts filled in with Collide's own folder when Shatter
// found it in Collide's settings (Grant 2026-12-11), and empty with the default as placeholder when not.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FoldersCard, folderFieldText } from "./parts";

afterEach(cleanup);

const field = () => screen.getByRole("textbox", { name: "Collide folders" }) as HTMLTextAreaElement;

describe("T4 Settings: Collide folders field", () => {
  it("is filled in with the folder read from Collide's settings; nothing to save until it changes", () => {
    const onSave = vi.fn();
    render(<FoldersCard folders={{ folders: ["/c/Markups"], custom: [], defaultFolder: "/c/Markups", defaultFound: true }} onSave={onSave} />);
    expect(field().value).toBe("/c/Markups");
    expect(field().placeholder).toBe("");
    const save = screen.getByRole("button", { name: /Save folders/ }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(field(), { target: { value: "/c/Markups\n/d/More" } });
    fireEvent.click(save);
    expect(onSave).toHaveBeenCalledWith(["/c/Markups", "/d/More"]);
  });

  it("is empty with the default folder as placeholder when Collide's settings name none", () => {
    render(<FoldersCard folders={{ folders: ["/docs/Collide/Markups"], custom: [], defaultFolder: "/docs/Collide/Markups", defaultFound: false }} onSave={() => undefined} />);
    expect(field().value).toBe("");
    expect(field().placeholder).toBe("/docs/Collide/Markups");
  });

  it("shows the folders set, whatever Collide's settings say", () => {
    expect(folderFieldText({ folders: ["/a", "/b"], custom: ["/a", "/b"], defaultFolder: "/c", defaultFound: true })).toBe("/a\n/b");
  });
});
