// SPDX-License-Identifier: AGPL-3.0-only
// T13: the phone layout (test/T13-CONTRACT.md "The touch layout", A): one pane at a time: the libraries, a library's folders and notes, the
// editor. A top bar holds the way back, the sync pill, search and the AI notes sheet's button. Tap targets are 44 px (web.css).
import { useEffect, useState, type ReactNode } from "react";
import type { Platform, StoreEntry } from "../platform/types";
import type { Workspace } from "../editor/workspace";
import type { Sidebar } from "../sidebar/sidebar";

export type Pane = "libraries" | "notes" | "editor";

interface Props {
  platform: Platform;
  ws: Workspace;
  sb: Sidebar;
  pane: Pane;
  setPane(p: Pane): void;
  library: string | null;
  setLibrary(id: string | null): void;
  folder: string;
  setFolder(f: string): void;
  pill: ReactNode;
  onSearch(): void;
  onSheet?: () => void;
  exit?: () => void;
  editor: ReactNode;
}

const isNote = (e: StoreEntry) => e.kind === "file" && /\.md$/i.test(e.name) && !e.unsupported;
const isFolder = (e: StoreEntry) => e.kind === "dir" && !/\.assets$/i.test(e.name) && !e.name.startsWith(".") && !e.unsupported;

export function PhoneView(p: Props) {
  const [entries, setEntries] = useState<StoreEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const libs = p.ws.libraries;
  const lib = libs.find((l) => l.id === p.library) ?? null;

  useEffect(() => {
    if (p.pane !== "notes" || !p.library) return;
    let live = true;
    setEntries(null);
    setError(null);
    p.platform.store.list(p.library, p.folder).then(
      (list) => live && setEntries(list),
      (e: unknown) => {
        if (!live) return;
        // Offline: the notes this device has cached (T8), as the sidebar shows them.
        const cached = (lib?.notes ?? []).filter((n) => (p.folder ? n.startsWith(p.folder + "/") : true) && !n.slice(p.folder ? p.folder.length + 1 : 0).includes("/"));
        if (cached.length) setEntries(cached.map((path) => ({ name: path.slice(path.lastIndexOf("/") + 1), path, kind: "file" as const })));
        else setError(e instanceof Error ? e.message : String(e));
      },
    );
    return () => {
      live = false;
    };
  }, [p.pane, p.library, p.folder, p.platform, lib]);

  const back = () => {
    if (p.pane === "editor") p.setPane("notes");
    else if (p.pane === "notes") {
      if (p.folder) p.setFolder(p.folder.includes("/") ? p.folder.slice(0, p.folder.lastIndexOf("/")) : "");
      else p.setPane("libraries");
    }
  };
  const title = p.pane === "libraries" ? "Libraries" : p.pane === "notes" ? (p.folder ? p.folder.slice(p.folder.lastIndexOf("/") + 1) : (lib?.name ?? "")) : (p.ws.active?.path?.split("/").pop()?.replace(/\.md$/i, "") ?? "");
  const sorted = (entries ?? []).filter((e) => isFolder(e) || isNote(e)).sort((a, b) => (a.kind !== b.kind ? (a.kind === "dir" ? -1 : 1) : a.name.localeCompare(b.name)));

  return (
    <div className="phone">
      <div className="phone-bar">
        {p.pane !== "libraries" && (
          <button type="button" className="tap" data-testid="pane-back" aria-label="Back" onClick={back}>
            ‹
          </button>
        )}
        <span className="phone-title">{title}</span>
        {p.pill}
        {p.pane === "editor" && p.onSheet && (
          <button type="button" className="tap" data-testid="ai-sheet-open" aria-label="AI notes" onClick={p.onSheet}>
            AI
          </button>
        )}
        <button type="button" className="tap" data-testid="search-open" aria-label="Search" onClick={p.onSearch}>
          ⌕
        </button>
      </div>
      <div className="pane" data-testid="pane-libraries" hidden={p.pane !== "libraries"}>
        {libs.map((l) => (
          <button
            key={l.id}
            type="button"
            className="row tap"
            data-testid="library-item"
            data-library={l.id}
            onClick={() => {
              p.setLibrary(l.id);
              p.setFolder("");
              p.setPane("notes");
            }}
          >
            <span>{l.name}</span>
            <span className="hint">{l.reachable ? `${l.notes.length} notes` : l.status}</span>
          </button>
        ))}
        {p.exit && (
          <button type="button" className="row tap exit" data-testid="exit-to-hoard" onClick={p.exit}>
            ‹ Hoard
          </button>
        )}
      </div>
      <div className="pane" data-testid="pane-notes" hidden={p.pane !== "notes"}>
        {error && (
          <p className="hint" role="status">
            {error}
          </p>
        )}
        {sorted.map((e) =>
          e.kind === "dir" ? (
            <button key={e.path} type="button" className="row tap" data-testid="folder-item" data-path={e.path} onClick={() => p.setFolder(e.path)}>
              <span>📁 {e.name}</span>
            </button>
          ) : (
            <button
              key={e.path}
              type="button"
              className="row tap"
              data-testid="note-item"
              data-path={e.path}
              onClick={() => {
                if (!p.library) return;
                p.sb.openNote(p.library, e.path);
                p.setPane("editor");
              }}
            >
              <span>{e.name.replace(/\.md$/i, "")}</span>
            </button>
          ),
        )}
      </div>
      <div className="pane pane-editor" data-testid="pane-editor" hidden={p.pane !== "editor"}>
        {p.editor}
      </div>
    </div>
  );
}
